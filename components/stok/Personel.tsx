"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/fetch-all";
import DashboardLayout from "@/components/DashboardLayout";
import { Alan, BosListe, HataKutusu, Modal, OnayModal, btnGhost, btnPrimary, btnSmall, inputStyle, kart, td, tdSag, th, thSag } from "@/components/muhasebe/ui";
import { ayBaslangici, aySonu, getTenantId, hataMesaji, paraFmt, parseTutar, r2, tarihFmt } from "@/lib/on-muhasebe";
import { personelPrimleri, satirPrimi } from "@/lib/prim";

type Personel = { id: string; name: string; title: string | null; phone: string | null; commission_rate: number; is_active: boolean };
type PrimSatir = { sale_group_id: string; staff_id: string | null; total: number; commission_rate: number | null; date: string; invoice_no: string | null; customer_id: string | null };
type Form = { name: string; title: string; phone: string; rate: string; is_active: boolean };
const BOS: Form = { name: "", title: "", phone: "", rate: "0", is_active: true };

// Personel kartları ve satış primi (hakediş). Prim tabanı sipariş matrahıdır (KDV hariç); oran sipariş anında kaydedilir.
export default function PersonelSayfasi() {
  const [sekme, setSekme] = useState<"kart" | "prim">("kart");
  const [liste, setListe] = useState<Personel[]>([]);
  const [hata, setHata] = useState<string | null>(null);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [form, setForm] = useState<Form | null>(null);
  const [duzenlenen, setDuzenlenen] = useState<string | null>(null);
  const [formHata, setFormHata] = useState<string | null>(null);
  const [kaydediyor, setKaydediyor] = useState(false);
  const [silinecek, setSilinecek] = useState<Personel | null>(null);
  const [siliniyor, setSiliniyor] = useState(false);

  const [bas, setBas] = useState(ayBaslangici());
  const [bit, setBit] = useState(aySonu());
  const [satirlar, setSatirlar] = useState<PrimSatir[]>([]);
  const [cariAd, setCariAd] = useState<Map<string, string>>(new Map());
  const [primYukleniyor, setPrimYukleniyor] = useState(false);
  const [secili, setSecili] = useState<string | null>(null);

  const yukle = useCallback(async () => {
    const { data, error } = await supabase.from("staff").select("*").order("name");
    if (error) setHata(hataMesaji(error)); else { setListe((data ?? []) as Personel[]); setHata(null); }
    setYukleniyor(false);
  }, []);
  useEffect(() => { yukle(); }, [yukle]);

  const primYukle = useCallback(async () => {
    setPrimYukleniyor(true);
    const [s, c] = await Promise.all([
      fetchAllRows<PrimSatir>((f, t) => {
        let q = supabase.from("sales").select("sale_group_id, staff_id, total, commission_rate, date, invoice_no, customer_id").not("staff_id", "is", null);
        if (bas) q = q.gte("date", bas);
        if (bit) q = q.lte("date", bit);
        return q.order("date", { ascending: false }).order("id").range(f, t);
      }),
      fetchAllRows<{ id: string; name: string }>((f, t) => supabase.from("customers").select("id, name").order("id").range(f, t)),
    ]);
    if (s.error) setHata(hataMesaji(s.error)); else { setSatirlar(s.data ?? []); setHata(null); }
    setCariAd(new Map((c.data ?? []).map((x) => [x.id, x.name])));
    setPrimYukleniyor(false);
  }, [bas, bit]);
  useEffect(() => { if (sekme === "prim") primYukle(); }, [sekme, primYukle]);

  const ad = useMemo(() => new Map(liste.map((p) => [p.id, p.name])), [liste]);
  const ozet = useMemo(() => personelPrimleri(satirlar).sort((a, b) => b.prim - a.prim), [satirlar]);
  const toplam = useMemo(() => ({
    siparis: ozet.reduce((a, o) => a + o.siparis, 0), matrah: r2(ozet.reduce((a, o) => a + o.matrah, 0)), prim: r2(ozet.reduce((a, o) => a + o.prim, 0)),
  }), [ozet]);

  // Seçili personelin siparişleri (sale_group_id bazında)
  const siparisler = useMemo(() => {
    if (!secili) return [];
    const m = new Map<string, { grup: string; no: string; tarih: string; cari: string; matrah: number; oran: number; prim: number }>();
    for (const s of satirlar.filter((x) => x.staff_id === secili)) {
      const k = m.get(s.sale_group_id) ?? { grup: s.sale_group_id, no: s.invoice_no?.trim() || s.sale_group_id.slice(0, 8).toUpperCase(), tarih: s.date, cari: s.customer_id ? (cariAd.get(s.customer_id) ?? "—") : "Carisiz", matrah: 0, oran: Number(s.commission_rate ?? 0), prim: 0 };
      k.matrah = r2(k.matrah + Number(s.total)); k.prim = r2(k.prim + satirPrimi(s));
      m.set(s.sale_group_id, k);
    }
    return [...m.values()];
  }, [satirlar, secili, cariAd]);

  const yeni = () => { setDuzenlenen(null); setForm({ ...BOS }); setFormHata(null); };
  const duzenle = (p: Personel) => { setDuzenlenen(p.id); setForm({ name: p.name, title: p.title ?? "", phone: p.phone ?? "", rate: String(p.commission_rate).replace(".", ","), is_active: p.is_active }); setFormHata(null); };

  const kaydet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    if (!form.name.trim()) return setFormHata("Personel adı zorunludur.");
    const oran = parseTutar(form.rate || "0");
    if (!(oran >= 0 && oran <= 100)) return setFormHata("Prim oranı 0 ile 100 arasında olmalıdır (örn. 2,5).");
    setKaydediyor(true);
    try {
      const tenantId = await getTenantId();
      if (!tenantId) return setFormHata("Oturum bulunamadı. Lütfen yeniden giriş yapın.");
      const kayit = { name: form.name.trim(), title: form.title.trim() || null, phone: form.phone.trim() || null, commission_rate: oran, is_active: form.is_active };
      const { error } = duzenlenen
        ? await supabase.from("staff").update(kayit).eq("id", duzenlenen)
        : await supabase.from("staff").insert({ ...kayit, tenant_id: tenantId });
      if (error) return setFormHata(hataMesaji(error));
      setForm(null); yukle();
    } finally { setKaydediyor(false); }
  };

  const sil = async () => {
    if (!silinecek) return;
    setSiliniyor(true);
    const { error } = await supabase.from("staff").delete().eq("id", silinecek.id);
    setSiliniyor(false); setSilinecek(null);
    if (error) setHata(hataMesaji(error)); else yukle();
  };

  const sekmeBtn = (id: "kart" | "prim", l: string) => (
    <button type="button" onClick={() => setSekme(id)} aria-pressed={sekme === id}
      style={{ padding: "9px 18px", border: "none", borderBottom: `3px solid ${sekme === id ? "#6366f1" : "transparent"}`, background: "none", color: sekme === id ? "#4f46e5" : "#6b7280", fontWeight: 700, cursor: "pointer", fontSize: 14 }}>{l}</button>
  );

  return (
    <DashboardLayout>
      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, flexWrap: "wrap", gap: 12 }}>
          <h1 style={{ fontSize: 28, fontWeight: "bold", margin: 0 }}>Personel ve Prim</h1>
          {sekme === "kart" && <button onClick={yeni} style={btnPrimary}>+ Personel Ekle</button>}
        </div>
        <div style={{ display: "flex", gap: 4, borderBottom: "1px solid #e5e7eb", marginBottom: 16 }}>
          {sekmeBtn("kart", "Personel Kartları")}{sekmeBtn("prim", "Prim / Hakediş")}
        </div>
        <HataKutusu mesaj={hata} />

        {sekme === "kart" && (
          <>
            <div className="table-scroll" style={kart}>
              <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 640 }}>
                <thead><tr><th style={th}>Ad Soyad</th><th style={th}>Görev</th><th style={th}>Telefon</th><th style={thSag}>Prim oranı</th><th style={th}>Durum</th><th style={th}>İşlem</th></tr></thead>
                <tbody>
                  {yukleniyor && <BosListe mesaj="Yükleniyor…" colSpan={6} />}
                  {!yukleniyor && liste.length === 0 && <BosListe mesaj="Henüz personel yok. “+ Personel Ekle” ile başlayın; satış siparişinde personel seçerek prim hesaplatabilirsiniz." colSpan={6} />}
                  {liste.map((p) => (
                    <tr key={p.id} style={{ opacity: p.is_active ? 1 : 0.55 }}>
                      <td style={{ ...td, fontWeight: 600 }}>{p.name}</td>
                      <td style={td}>{p.title || "—"}</td>
                      <td style={td}>{p.phone || "—"}</td>
                      <td style={tdSag}>%{Number(p.commission_rate)}</td>
                      <td style={td}>{p.is_active ? "Aktif" : "Pasif"}</td>
                      <td style={{ ...td, whiteSpace: "nowrap" }}>
                        <button onClick={() => duzenle(p)} style={{ ...btnSmall("#2563eb"), marginRight: 6 }}>Düzenle</button>
                        <button onClick={() => setSilinecek(p)} style={btnSmall("#dc2626")}>Sil</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p style={{ fontSize: 12, color: "#9ca3af", marginTop: 10 }}>Prim oranı sipariş oluşturulurken siparişe yazılır; sonradan değiştirilen oran geçmiş siparişlerin primini etkilemez. Ayrılan personeli silmek yerine pasif yapın; silinirse geçmiş siparişlerdeki personel bilgisi kalkar.</p>
          </>
        )}

        {sekme === "prim" && (
          <>
            <div style={{ ...kart, padding: 16, marginBottom: 16, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
              <Alan etiket="Başlangıç"><input type="date" value={bas} onChange={(e) => setBas(e.target.value)} style={inputStyle} /></Alan>
              <Alan etiket="Bitiş"><input type="date" value={bit} onChange={(e) => setBit(e.target.value)} style={inputStyle} /></Alan>
            </div>
            <div className="table-scroll" style={kart}>
              <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 620 }}>
                <thead><tr><th style={th}>Personel</th><th style={thSag}>Sipariş</th><th style={thSag}>Satış (KDV hariç)</th><th style={thSag}>Hakediş (prim)</th><th style={th} /></tr></thead>
                <tbody>
                  {primYukleniyor && <BosListe mesaj="Yükleniyor…" colSpan={5} />}
                  {!primYukleniyor && ozet.length === 0 && <BosListe mesaj="Bu dönemde personele bağlı sipariş yok." colSpan={5} />}
                  {!primYukleniyor && ozet.map((o) => (
                    <tr key={o.staffId} style={{ background: secili === o.staffId ? "#eef2ff" : undefined }}>
                      <td style={{ ...td, fontWeight: 600 }}>{ad.get(o.staffId) ?? "Silinmiş personel"}</td>
                      <td style={tdSag}>{o.siparis}</td>
                      <td style={tdSag}>{paraFmt(o.matrah)}</td>
                      <td style={{ ...tdSag, fontWeight: 700, color: "#059669" }}>{paraFmt(o.prim)}</td>
                      <td style={td}><button onClick={() => setSecili(secili === o.staffId ? null : o.staffId)} style={btnSmall("#6366f1")}>{secili === o.staffId ? "Gizle" : "Siparişler"}</button></td>
                    </tr>
                  ))}
                </tbody>
                {!primYukleniyor && ozet.length > 0 && (
                  <tfoot><tr>
                    <td style={{ ...td, fontWeight: 700 }}>Toplam</td><td style={{ ...tdSag, fontWeight: 700 }}>{toplam.siparis}</td>
                    <td style={{ ...tdSag, fontWeight: 700 }}>{paraFmt(toplam.matrah)}</td><td style={{ ...tdSag, fontWeight: 700, color: "#059669" }}>{paraFmt(toplam.prim)}</td><td style={td} />
                  </tr></tfoot>
                )}
              </table>
            </div>

            {secili && (
              <div className="table-scroll" style={{ ...kart, marginTop: 16 }}>
                <div style={{ padding: "12px 12px 0", fontWeight: 700 }}>{ad.get(secili) ?? "Personel"} — siparişler</div>
                <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 620 }}>
                  <thead><tr><th style={th}>Tarih</th><th style={th}>Sipariş no</th><th style={th}>Müşteri</th><th style={thSag}>Matrah</th><th style={thSag}>Oran</th><th style={thSag}>Prim</th></tr></thead>
                  <tbody>
                    {siparisler.map((s) => (
                      <tr key={s.grup}><td style={td}>{tarihFmt(s.tarih)}</td><td style={td}>{s.no}</td><td style={td}>{s.cari}</td>
                        <td style={tdSag}>{paraFmt(s.matrah)}</td><td style={tdSag}>%{s.oran}</td><td style={{ ...tdSag, fontWeight: 600, color: "#059669" }}>{paraFmt(s.prim)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p style={{ fontSize: 12, color: "#9ca3af", marginTop: 10 }}>Hakediş = siparişin KDV hariç tutarı × siparişteki prim oranı. İptal edilen (silinen) siparişler hesaba girmez.</p>
          </>
        )}
      </div>

      {form && (
        <Modal baslik={duzenlenen ? "Personeli Düzenle" : "Personel Ekle"} onClose={() => setForm(null)} genislik={520}>
          <form onSubmit={kaydet}>
            <HataKutusu mesaj={formHata} />
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 12 }}>
              <Alan etiket="Ad soyad *"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} style={inputStyle} autoFocus required /></Alan>
              <Alan etiket="Görev"><input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} style={inputStyle} placeholder="örn. Satış temsilcisi" /></Alan>
              <Alan etiket="Telefon"><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} style={inputStyle} inputMode="tel" /></Alan>
              <Alan etiket="Prim oranı (%)"><input value={form.rate} onChange={(e) => setForm({ ...form, rate: e.target.value })} style={inputStyle} inputMode="decimal" placeholder="örn. 2,5" /></Alan>
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, marginTop: 14, cursor: "pointer" }}>
              <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} /> Aktif (pasif personel yeni siparişte seçilemez)
            </label>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 18 }}>
              <button type="button" onClick={() => setForm(null)} style={btnGhost}>Vazgeç</button>
              <button type="submit" disabled={kaydediyor} style={{ ...btnPrimary, opacity: kaydediyor ? 0.6 : 1 }}>{kaydediyor ? "Kaydediliyor…" : "Kaydet"}</button>
            </div>
          </form>
        </Modal>
      )}
      {silinecek && <OnayModal mesaj={`"${silinecek.name}" silinecek. Geçmiş siparişlerdeki personel bilgisi ve prim kaydı kalkar; bunun yerine personeli pasif yapmanız önerilir. Emin misiniz?`} onEvet={sil} onHayir={() => setSilinecek(null)} mesgul={siliniyor} />}
    </DashboardLayout>
  );
}
