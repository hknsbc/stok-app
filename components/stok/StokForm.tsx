"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/fetch-all";
import DashboardLayout from "@/components/DashboardLayout";
import { Alan, HataKutusu, btnGhost, btnPrimary, inputStyle, kart } from "@/components/muhasebe/ui";
import { hataMesaji, paraFmt, parseTutar, r2, varsayilanDepoyuGaranti } from "@/lib/on-muhasebe";
import { stokProductLimit } from "@/lib/plan-limits";

type Depo = { id: string; name: string; is_default: boolean; address?: string | null; district?: string | null; city?: string | null };
type StokSatiri = { id: string; warehouse_id: string; quantity: number };

const KDV_ORANLARI = ["0", "1", "10", "20"];
const BIRIMLER = ["adet", "kg", "gr", "lt", "metre", "paket", "koli", "kutu", "çift", "set"];
const cakisma = (e: { code?: string; message?: string }) =>
  /barcode|products_barcode_uq/i.test(e.message ?? "") ? "Bu barkod başka bir üründe kullanılıyor." : "Bu stok numarası başka bir üründe kullanılıyor.";
const virgul = (n: number) => String(n).replace(".", ",");

// Sonraki stok numarası: mevcut numaraların sonundaki en büyük sayı + 1 (örn. 0007 → 0008)
function sonrakiNo(mevcut: (string | null)[]): string {
  let en = 0;
  for (const no of mevcut) {
    const m = (no ?? "").match(/(\d+)\s*$/);
    if (m) en = Math.max(en, Number(m[1]));
  }
  return String(en + 1).padStart(4, "0");
}

// Stok kartı: stok no, barkod, ad, kategori, marka, birim, adet, minimum stok, alış/satış fiyatı (KDV hariç), KDV, raf/konum, açıklama
export default function StokForm({ id }: { id?: string }) {
  const router = useRouter();
  const duzenle = !!id;

  const [stockNo, setStockNo] = useState("");
  const [name, setName] = useState("");
  const [adet, setAdet] = useState("0");
  const [fiyat, setFiyat] = useState("");
  const [alisFiyat, setAlisFiyat] = useState("");
  const [barkod, setBarkod] = useState("");
  const [kategori, setKategori] = useState("");
  const [marka, setMarka] = useState("");
  const [birim, setBirim] = useState("adet");
  const [minStok, setMinStok] = useState("5");
  const [konum, setKonum] = useState("");
  const [aciklama, setAciklama] = useState("");
  const [aktif, setAktif] = useState(true);
  const [kdv, setKdv] = useState("20");
  const [depolar, setDepolar] = useState<Depo[]>([]);
  const [depoId, setDepoId] = useState("");
  const [stokSatirlari, setStokSatirlari] = useState<StokSatiri[]>([]);
  const [baslangicAdet, setBaslangicAdet] = useState(0);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState<string | null>(null);
  const [kaydediyor, setKaydediyor] = useState(false);

  useEffect(() => {
    (async () => {
      const dep = await supabase.from("warehouses").select("*").order("name");
      const liste = (dep.data ?? []) as Depo[];
      setDepolar(liste);
      const varsayilan = liste.find((w) => w.is_default) ?? liste[0];
      if (varsayilan) setDepoId(varsayilan.id);

      if (id) {
        const [p, ps] = await Promise.all([
          supabase.from("products").select("*").eq("id", id).single(),
          supabase.from("product_stock").select("id, warehouse_id, quantity").eq("product_id", id),
        ]);
        if (p.error || !p.data) { setHata("Ürün bulunamadı."); setYukleniyor(false); return; }
        setStockNo(p.data.stock_no ?? "");
        setName(p.data.name ?? "");
        setAdet(String(p.data.stock ?? 0));
        setBaslangicAdet(Number(p.data.stock ?? 0));
        setFiyat(virgul(Number(p.data.selling_price) || Number(p.data.price) || 0));
        setAlisFiyat(virgul(Number(p.data.price) || 0));
        setBarkod(p.data.barcode ?? "");
        setKategori(p.data.category ?? "");
        setMarka(p.data.brand ?? "");
        setBirim(p.data.unit ?? "adet");
        setMinStok(String(p.data.min_stock ?? 5));
        setKonum(p.data.location ?? "");
        setAciklama(p.data.description ?? "");
        setAktif(p.data.is_active !== false);
        setKdv(String(Number(p.data.vat_rate ?? 20)));
        setStokSatirlari((ps.data ?? []) as StokSatiri[]);
      } else {
        const { data } = await fetchAllRows<{ stock_no: string | null }>((f, t) =>
          supabase.from("products").select("stock_no").order("id").range(f, t));
        setStockNo(sonrakiNo((data ?? []).map((r) => r.stock_no)));
      }
      setYukleniyor(false);
    })();
  }, [id]);

  const f = parseTutar(fiyat);
  const kdvDahil = Number.isFinite(f) ? r2(f * (1 + Number(kdv) / 100)) : null;

  const kaydet = async (e: React.FormEvent) => {
    e.preventDefault();
    setHata(null);
    const ad = name.trim();
    const adetN = Number(adet);
    if (!ad) return setHata("Stok adı zorunludur.");
    if (!Number.isInteger(adetN) || adetN < 0) return setHata("Adet sıfır veya pozitif tam sayı olmalıdır.");
    if (!(f >= 0)) return setHata("Satış fiyatı giriniz (örn. 1.234,56).");
    const alisN = alisFiyat.trim() ? parseTutar(alisFiyat) : f;
    if (!(alisN >= 0)) return setHata("Alış fiyatı geçersiz (örn. 1.234,56).");
    const minN = Number(minStok);
    if (!Number.isInteger(minN) || minN < 0) return setHata("Minimum stok sıfır veya pozitif tam sayı olmalıdır.");
    const no = stockNo.trim() || null;
    // Stok kartı alanları (düzenlemede ve eklemede aynı)
    const kart = {
      barcode: barkod.trim() || null, category: kategori.trim() || null, brand: marka.trim() || null, unit: birim,
      min_stock: minN, location: konum.trim() || null, description: aciklama.trim() || null, is_active: aktif,
    };

    setKaydediyor(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return setHata("Oturum bulunamadı. Lütfen yeniden giriş yapın.");

      if (duzenle && id) {
        // Adet değiştiyse stok hareketiyle (RPC) varsayılan depoya yansıt
        const fark = adetN - baslangicAdet;
        if (fark !== 0) {
          const hedef = stokSatirlari.find((r) => r.warehouse_id === depoId) ?? stokSatirlari[0];
          const hedefDepo = hedef?.warehouse_id ?? depoId;
          const yeni = (hedef?.quantity ?? 0) + fark;
          if (!hedefDepo) return setHata("Adet değiştirmek için önce bir depo oluşturun.");
          if (yeni < 0) return setHata("Bu depoda yeterli adet yok. Adedi Depolar sayfasından düzeltin.");
          const { error } = await supabase.rpc("set_stock_quantity", {
            p_product: id, p_warehouse: hedefDepo, p_quantity: yeni, p_note: "urun_duzenle",
          });
          if (error) return setHata(hataMesaji(error));
        }
        const { error } = await supabase.from("products").update({
          stock_no: no, name: ad, stock: adetN, price: r2(alisN), selling_price: r2(f), vat_rate: Number(kdv), ...kart,
        }).eq("id", id);
        if (error) return setHata(error.code === "23505" ? cakisma(error) : hataMesaji(error));
      } else {
        const { data: profile } = await supabase.from("profiles").select("tenant_id, plan").eq("id", user.id).single();
        if (!profile?.tenant_id) return setHata("Tenant bulunamadı.");
        // Depo yoksa "Merkez Depo" otomatik oluşturulur
        const hedefDepoId = depoId || (await varsayilanDepoyuGaranti());
        if (!hedefDepoId) return setHata("Depo oluşturulamadı. Lütfen Depolar sayfasından bir depo ekleyin.");

        const limit = stokProductLimit(profile.plan);
        if (limit !== null) {
          const { count } = await supabase.from("products").select("id", { count: "exact", head: true }).eq("tenant_id", profile.tenant_id);
          if ((count ?? 0) >= limit) return setHata(`Pro planda en fazla ${limit} ürün eklenebilir. Daha fazlası için Enterprise plana geçin.`);
        }

        // price = alış fiyatı (alış faturaları günceller), selling_price = satış fiyatı
        const { data: yeniUrun, error } = await supabase.from("products").insert({
          tenant_id: profile.tenant_id, stock_no: no, name: ad, stock: adetN,
          price: r2(alisN), selling_price: r2(f), vat_rate: Number(kdv), ...kart,
        }).select("id").single();
        if (error) return setHata(error.code === "23505" ? cakisma(error) : hataMesaji(error));

        if (yeniUrun) {
          await supabase.from("product_stock").insert({ tenant_id: profile.tenant_id, product_id: yeniUrun.id, warehouse_id: hedefDepoId, quantity: adetN });
          await supabase.from("stock_movements").insert({
            tenant_id: profile.tenant_id, product_id: yeniUrun.id, warehouse_id: hedefDepoId, change_type: "ilk_giris",
            quantity_delta: adetN, previous_quantity: 0, new_quantity: adetN, reference_type: "urun_ekle", created_by: user.id,
          });
        }
      }
      router.push("/stok");
    } finally {
      setKaydediyor(false);
    }
  };

  if (yukleniyor) return <DashboardLayout><p style={{ color: "#888" }}>Yükleniyor…</p></DashboardLayout>;

  return (
    <DashboardLayout>
      <div style={{ maxWidth: 760 }}>
        <h1 style={{ fontSize: 28, fontWeight: "bold", margin: "0 0 20px" }}>{duzenle ? "Stok Kartını Düzenle" : "Stok Kartı Tanımla"}</h1>
        <form onSubmit={kaydet} style={{ ...kart, padding: 24 }}>
          <HataKutusu mesaj={hata} />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 14 }}>
            <Alan etiket="Stok No">
              <input value={stockNo} onChange={(e) => setStockNo(e.target.value)} style={inputStyle} placeholder="örn. 0001" />
            </Alan>
            <Alan etiket="Barkod">
              <input value={barkod} onChange={(e) => setBarkod(e.target.value)} style={inputStyle} placeholder="Okutarak veya yazarak" />
            </Alan>
            <Alan etiket="Stok Adı *">
              <input value={name} onChange={(e) => setName(e.target.value)} style={inputStyle} required autoFocus />
            </Alan>
            <Alan etiket="Kategori">
              <input value={kategori} onChange={(e) => setKategori(e.target.value)} style={inputStyle} />
            </Alan>
            <Alan etiket="Marka">
              <input value={marka} onChange={(e) => setMarka(e.target.value)} style={inputStyle} />
            </Alan>
            <Alan etiket="Birim">
              <select value={birim} onChange={(e) => setBirim(e.target.value)} style={inputStyle}>
                {(BIRIMLER.includes(birim) ? BIRIMLER : [...BIRIMLER, birim]).map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </Alan>
            <Alan etiket="Adet">
              <input type="number" min={0} step={1} value={adet} onChange={(e) => setAdet(e.target.value)} style={inputStyle} />
            </Alan>
            <Alan etiket="Minimum stok (uyarı seviyesi)">
              <input type="number" min={0} step={1} value={minStok} onChange={(e) => setMinStok(e.target.value)} style={inputStyle} />
            </Alan>
            <Alan etiket="Alış fiyatı (KDV hariç, ₺)">
              <input inputMode="decimal" value={alisFiyat} onChange={(e) => setAlisFiyat(e.target.value)} style={inputStyle} placeholder="Boşsa satış fiyatı" />
            </Alan>
            <Alan etiket="Satış fiyatı (KDV hariç, ₺) *">
              <input inputMode="decimal" value={fiyat} onChange={(e) => setFiyat(e.target.value)} style={inputStyle} placeholder="0,00" required />
            </Alan>
            <Alan etiket="KDV (%)">
              <select value={kdv} onChange={(e) => setKdv(e.target.value)} style={inputStyle}>
                {(KDV_ORANLARI.includes(kdv) ? KDV_ORANLARI : [...KDV_ORANLARI, kdv]).map((o) => <option key={o} value={o}>%{o}</option>)}
              </select>
            </Alan>
            <Alan etiket="Raf / konum">
              <input value={konum} onChange={(e) => setKonum(e.target.value)} style={inputStyle} placeholder="örn. A-3-12" />
            </Alan>
            {!duzenle && depolar.length > 1 && (
              <Alan etiket="Depo">
                <select value={depoId} onChange={(e) => setDepoId(e.target.value)} style={inputStyle}>
                  {depolar.map((w) => <option key={w.id} value={w.id}>{w.name}{w.is_default ? " (varsayılan)" : ""}</option>)}
                </select>
                <span style={{ fontSize: 11, fontWeight: 400, color: "#6b7280" }}>
                  {(() => { const w = depolar.find((x) => x.id === depoId); return w ? ([w.address, [w.district, w.city].filter(Boolean).join(" / ")].filter(Boolean).join(", ") || "Adres girilmemiş") : ""; })()}
                </span>
              </Alan>
            )}
          </div>
          <div style={{ marginTop: 14 }}>
            <Alan etiket="Açıklama">
              <textarea value={aciklama} onChange={(e) => setAciklama(e.target.value)} rows={2} style={{ ...inputStyle, resize: "vertical" }} />
            </Alan>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, marginTop: 12, cursor: "pointer" }}>
            <input type="checkbox" checked={aktif} onChange={(e) => setAktif(e.target.checked)} /> Aktif (pasif kartlar fatura ve sipariş ürün listesinde çıkmaz)
          </label>
          {kdvDahil !== null && <p style={{ fontSize: 13, color: "#059669", margin: "12px 0 0" }}>KDV dahil fiyat: <strong>{paraFmt(kdvDahil)}</strong></p>}
          {depolar.length === 0 && (
            <p style={{ fontSize: 12, color: "#6b7280", margin: "12px 0 0" }}>Henüz depo yok; ilk üründe <strong>Merkez Depo</strong> otomatik oluşturulur. Dilerseniz <Link href="/stok/depolar" style={{ color: "#4f46e5" }}>Depolar</Link> sayfasından yönetebilirsiniz.</p>
          )}
          <div style={{ display: "flex", gap: 8, marginTop: 18 }}>
            <button type="submit" disabled={kaydediyor} style={{ ...btnPrimary, flex: 1, opacity: kaydediyor ? 0.6 : 1 }}>{kaydediyor ? "Kaydediliyor…" : "Kaydet"}</button>
            <button type="button" onClick={() => router.push("/stok")} style={{ ...btnGhost, flex: 1 }}>Vazgeç</button>
          </div>
        </form>
      </div>
    </DashboardLayout>
  );
}
