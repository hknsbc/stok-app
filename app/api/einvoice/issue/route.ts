import { supabaseAdmin } from "@/lib/supabase-admin";
import { requireTenantUser } from "@/lib/backup/auth";
import { decryptSecret } from "@/lib/backup/crypto";
import { siparisiGonder, toplamlariHesapla, type SiparisPayload, type SiparisSatiri } from "@/lib/einvoice";

export const maxDuration = 60;

type SatisSatiri = {
  id: string; product_id: string | null; customer_id: string | null; quantity: number; price: number; total: number;
  date: string; notes: string | null; invoice_no: string | null; vat_rate: number | null; vat_amount: number | null;
  einvoice_status: string;
};

// Satış siparişinden (sale_group_id) e-fatura keser: sipariş entegrasyon uç noktasına gönderilir.
export async function POST(request: Request) {
  const user = await requireTenantUser(request);
  if (!user) return Response.json({ error: "Yetkisiz erişim" }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { saleGroupId?: string } | null;
  const grup = body?.saleGroupId;
  if (!grup || !/^[0-9a-f-]{36}$/i.test(grup)) return Response.json({ error: "Geçersiz sipariş." }, { status: 400 });

  const { data: entegrasyon } = await supabaseAdmin
    .from("einvoice_integrations").select("endpoint_url, api_key_enc, enabled").eq("tenant_id", user.tenantId).maybeSingle();
  if (!entegrasyon || !entegrasyon.enabled) {
    return Response.json({ error: "E-fatura entegrasyonu kurulu değil. Ayarlar → E-Fatura Entegrasyonu bölümünden tanımlayın." }, { status: 412 });
  }

  const { data: satirlar } = await supabaseAdmin
    .from("sales").select("id, product_id, customer_id, quantity, price, total, date, notes, invoice_no, vat_rate, vat_amount, einvoice_status")
    .eq("tenant_id", user.tenantId).eq("sale_group_id", grup).order("created_at").order("id");
  const rows = (satirlar ?? []) as SatisSatiri[];
  if (rows.length === 0) return Response.json({ error: "Sipariş bulunamadı." }, { status: 404 });

  // Aynı siparişe iki kez fatura kesilmesin: durumu tek atomik güncellemeyle "gonderildi"ye çek (kilit).
  const { data: kilit } = await supabaseAdmin
    .from("sales").update({ einvoice_status: "gonderildi", einvoice_error: null })
    .eq("tenant_id", user.tenantId).eq("sale_group_id", grup).in("einvoice_status", ["yok", "hata"]).select("id");
  if (!kilit || kilit.length === 0) return Response.json({ error: "Bu sipariş için e-fatura zaten kesilmiş." }, { status: 409 });

  const geriAl = async (hata: string) => {
    await supabaseAdmin.from("sales").update({ einvoice_status: "hata", einvoice_error: hata.slice(0, 500) })
      .eq("tenant_id", user.tenantId).eq("sale_group_id", grup);
    return Response.json({ error: hata }, { status: 502 });
  };

  try {
    const ilk = rows[0];
    const urunIdleri = [...new Set(rows.map((r) => r.product_id).filter((x): x is string => !!x))];
    const [{ data: urunler }, { data: cari }, { data: profil }, { data: sube }] = await Promise.all([
      supabaseAdmin.from("products").select("id, name, stock_no, unit").eq("tenant_id", user.tenantId).in("id", urunIdleri),
      ilk.customer_id
        ? supabaseAdmin.from("customers").select("name, company_name, tax_office, tax_number, billing_address, email, phone").eq("tenant_id", user.tenantId).eq("id", ilk.customer_id).maybeSingle()
        : Promise.resolve({ data: null }),
      supabaseAdmin.from("profiles").select("company_name").eq("id", user.userId).maybeSingle(),
      supabaseAdmin.from("branches").select("name, address, district, city, phone").eq("tenant_id", user.tenantId).eq("is_active", true)
        .order("is_main", { ascending: false }).order("created_at").limit(1).maybeSingle(),
    ]);
    const urunMap = new Map((urunler ?? []).map((u) => [u.id as string, u]));

    if (!cari) return await geriAl("E-fatura için siparişe bir müşteri (cari) bağlı olmalıdır.");
    if (!cari.tax_number) return await geriAl("Müşteri carisinde vergi no / TC kimlik no yok. Cari kartından ekleyip tekrar deneyin.");

    const lines: SiparisSatiri[] = rows.map((r) => {
      const u = r.product_id ? urunMap.get(r.product_id) : undefined;
      const vat = Number(r.vat_amount ?? 0);
      return {
        name: (u?.name as string | undefined) ?? "Ürün", stockNo: (u?.stock_no as string | null | undefined) ?? null,
        unit: (u?.unit as string | undefined) ?? "adet", quantity: Number(r.quantity), unitPrice: Number(r.price),
        vatRate: Number(r.vat_rate ?? 0), vatAmount: vat, lineTotal: Math.round((Number(r.total) + vat) * 100) / 100,
      };
    });
    const adres = sube ? [sube.address, sube.district, sube.city].filter(Boolean).join(", ") : "";
    const payload: SiparisPayload = {
      orderId: grup, orderNo: ilk.invoice_no?.trim() || grup.slice(0, 8).toUpperCase(), date: ilk.date, currency: "TRY", note: ilk.notes,
      seller: { name: profil?.company_name ?? null, branchName: sube?.name ?? null, address: adres || null, phone: sube?.phone ?? null },
      buyer: {
        name: (cari.company_name as string | null) || (cari.name as string), taxOffice: cari.tax_office ?? null, taxNumber: cari.tax_number,
        address: cari.billing_address ?? null, email: cari.email ?? null, phone: cari.phone ?? null,
      },
      lines, totals: toplamlariHesapla(lines),
    };

    let apiKey: string;
    try { apiKey = decryptSecret(entegrasyon.api_key_enc); } catch { return await geriAl("Entegrasyon anahtarı çözülemedi. Ayarlardan anahtarı yeniden girin."); }

    const sonuc = await siparisiGonder(entegrasyon.endpoint_url, apiKey, payload);
    if (!sonuc.ok) return await geriAl(sonuc.hata);

    await supabaseAdmin.from("sales").update({
      einvoice_status: "gonderildi", einvoice_uuid: sonuc.uuid, einvoice_no: sonuc.no, einvoice_at: new Date().toISOString(), einvoice_error: null,
    }).eq("tenant_id", user.tenantId).eq("sale_group_id", grup);
    return Response.json({ ok: true, uuid: sonuc.uuid, no: sonuc.no });
  } catch (e) {
    return await geriAl(`E-fatura gönderilemedi: ${e instanceof Error ? e.message : "bilinmeyen hata"}`);
  }
}
