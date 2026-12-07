"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/fetch-all";
import DashboardLayout from "@/components/DashboardLayout";
import {
  Alan, BosListe, HataKutusu, Modal, MuhasebeTabs, OnayModal,
  btnGhost, btnPrimary, btnSmall, inputStyle, kart, td, tdSag, th, thSag,
} from "@/components/muhasebe/ui";
import {
  ayBaslangici, aySonu, bugun, getTenantId, hataMesaji, paraFmt, parseTutar, r2, tarihFmt,
  yontemLabel, YONTEMLER, type Cari, type KasaHesap, type OdemeYontemi,
} from "@/lib/on-muhasebe";

type Kategori = { id: string; ad: string };
type Gider = {
  id: string; tarih: string; kategori_id: string | null; tutar: number; kdv_orani: number; kdv_tutari: number;
  odeme_yontemi: OdemeYontemi | null; kasa_banka_id: string | null; cari_id: string | null;
  belge_no: string | null; aciklama: string | null;
  kategori: { ad: string } | null; cari: { name: string } | null; kasa: { ad: string } | null;
};
type Form = {
  tarih: string; kategori_id: string; tutar: string; kdv_orani: string; odeme_yontemi: string;
  kasa_banka_id: string; cari_id: string; belge_no: string; aciklama: string;
};

const KDV_ORANLARI = ["0", "1", "10", "20"];
const bosForm = (): Form => ({
  tarih: bugun(), kategori_id: "", tutar: "", kdv_orani: "20", odeme_yontemi: "nakit",
  kasa_banka_id: "", cari_id: "", belge_no: "", aciklama: "",
});

export default function Giderler() {
  const [satirlar, setSatirlar] = useState<Gider[]>([]);
  const [kategoriler, setKategoriler] = useState<Kategori[]>([]);
  const [cariler, setCariler] = useState<Cari[]>([]);
  const [kasalar, setKasalar] = useState<KasaHesap[]>([]);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState<string | null>(null);

  const [bas, setBas] = useState(ayBaslangici());
  const [bit, setBit] = useState(aySonu());
  const [fKategori, setFKategori] = useState("");

  const [formAcik, setFormAcik] = useState(false);
  const [duzenlenen, setDuzenlenen] = useState<Gider | null>(null);
  const [form, setForm] = useState<Form>(bosForm());
  const [formHata, setFormHata] = useState<string | null>(null);
  const [kaydediyor, setKaydediyor] = useState(false);
  const [silinecek, setSilinecek] = useState<Gider | null>(null);
  const [siliniyor, setSiliniyor] = useState(false);

  const [katAcik, setKatAcik] = useState(false);
  const [katYeni, setKatYeni] = useState("");
  const [katHata, setKatHata] = useState<string | null>(null);
  const [katDuzen, setKatDuzen] = useState<{ id: string; ad: string } | null>(null);
  const [katSilinecek, setKatSilinecek] = useState<Kategori | null>(null);

  const istekNo = useRef(0); // hızlı filtre değişiminde eski yanıt yenisini ezmesin
  const yukle = useCallback(async () => {
    const no = ++istekNo.current;
    setYukleniyor(true);
    setHata(null);
    const { data, error } = await fetchAllRows<Gider>((f, t) => {
      let q = supabase.from("giderler")
        .select("*, kategori:gider_kategorileri(ad), cari:customers(name), kasa:kasa_banka_hesaplari(ad)")
        .is("deleted_at", null);
      if (bas) q = q.gte("tarih", bas);
      if (bit) q = q.lte("tarih", bit);
      if (fKategori) q = q.eq("kategori_id", fKategori);
      return q.order("tarih", { ascending: false }).order("created_at", { ascending: false }).order("id").range(f, t);
    });
    if (no !== istekNo.current) return;
    if (error) setHata(hataMesaji(error)); else setSatirlar(data ?? []);
    setYukleniyor(false);
  }, [bas, bit, fKategori]);

  const kategoriYukle = useCallback(async () => {
    const { data } = await supabase.from("gider_kategorileri").select("id, ad").is("deleted_at", null).order("ad");
    if (data) setKategoriler(data as Kategori[]);
  }, []);

  useEffect(() => { yukle(); }, [yukle]);
  useEffect(() => {
    kategoriYukle();
    (async () => {
      const [c, k] = await Promise.all([
        fetchAllRows<Cari>((f, t) => supabase.from("customers").select("id, name, type").order("name").order("id").range(f, t)),
        supabase.from("kasa_banka_hesaplari").select("id, ad, tur").is("deleted_at", null).order("ad"),
      ]);
      if (c.data) setCariler(c.data);
      if (k.data) setKasalar(k.data as KasaHesap[]);
    })();
  }, [kategoriYukle]);

  const toplam = useMemo(() => r2(satirlar.reduce((a, s) => a + Number(s.tutar), 0)), [satirlar]);
  const kdvToplam = useMemo(() => r2(satirlar.reduce((a, s) => a + Number(s.kdv_tutari), 0)), [satirlar]);

  const tutarN = parseTutar(form.tutar);
  const kdvOnizleme = tutarN > 0 ? r2(tutarN - tutarN / (1 + Number(form.kdv_orani) / 100)) : 0;

  const yeniAc = () => { setDuzenlenen(null); setForm(bosForm()); setFormHata(null); setFormAcik(true); };
  const duzenleAc = (g: Gider) => {
    setDuzenlenen(g);
    setForm({
      tarih: g.tarih, kategori_id: g.kategori_id ?? "", tutar: String(g.tutar).replace(".", ","),
      kdv_orani: String(Number(g.kdv_orani)), odeme_yontemi: g.odeme_yontemi ?? "", kasa_banka_id: g.kasa_banka_id ?? "",
      cari_id: g.cari_id ?? "", belge_no: g.belge_no ?? "", aciklama: g.aciklama ?? "",
    });
    setFormHata(null);
    setFormAcik(true);
  };

  const kaydet = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormHata(null);
    if (!form.tarih) return setFormHata("Tarih zorunludur.");
    if (!form.kategori_id) return setFormHata("Kategori seçiniz.");
    if (!(tutarN > 0)) return setFormHata("Tutar sıfırdan büyük olmalıdır (örn. 1.234,56).");
    const cariBagli = !!form.cari_id;
    if (!cariBagli && !form.kasa_banka_id) return setFormHata("Kasa/banka hesabı seçiniz (cariye bağlı değilse).");

    const veri = {
      tarih: form.tarih, kategori_id: form.kategori_id, tutar: r2(tutarN), kdv_orani: Number(form.kdv_orani),
      odeme_yontemi: cariBagli ? null : (form.odeme_yontemi || null),
      kasa_banka_id: cariBagli ? null : form.kasa_banka_id || null,
      cari_id: form.cari_id || null,
      belge_no: form.belge_no.trim() || null, aciklama: form.aciklama.trim() || null,
    };

    setKaydediyor(true);
    let error: { code?: string; message?: string } | null;
    if (duzenlenen) {
      ({ error } = await supabase.from("giderler").update(veri).eq("id", duzenlenen.id));
    } else {
      const tenantId = await getTenantId();
      if (!tenantId) { setKaydediyor(false); return setFormHata("Oturum bulunamadı. Lütfen yeniden giriş yapın."); }
      ({ error } = await supabase.from("giderler").insert({ ...veri, tenant_id: tenantId }));
    }
    setKaydediyor(false);
    if (error) return setFormHata(hataMesaji(error));
    setFormAcik(false);
    yukle();
  };

  const sil = async () => {
    if (!silinecek) return;
    setSiliniyor(true);
    const { error } = await supabase.from("giderler").update({ deleted_at: new Date().toISOString() }).eq("id", silinecek.id);
    setSiliniyor(false);
    setSilinecek(null);
    if (error) setHata(hataMesaji(error)); else yukle();
  };

  // ── Kategori yönetimi ────────────────────────────────────────────────────
  const katEkle = async (e: React.FormEvent) => {
    e.preventDefault();
    setKatHata(null);
    const ad = katYeni.trim();
    if (!ad) return setKatHata("Kategori adı boş olamaz.");
    const tenantId = await getTenantId();
    if (!tenantId) return setKatHata("Oturum bulunamadı.");
    const { error } = await supabase.from("gider_kategorileri").insert({ tenant_id: tenantId, ad });
    if (error) return setKatHata(error.code === "23505" ? "Bu isimde bir kategori zaten var." : hataMesaji(error));
    setKatYeni("");
    kategoriYukle();
  };
  const katKaydet = async () => {
    if (!katDuzen) return;
    setKatHata(null);
    const ad = katDuzen.ad.trim();
    if (!ad) return setKatHata("Kategori adı boş olamaz.");
    const { error } = await supabase.from("gider_kategorileri").update({ ad }).eq("id", katDuzen.id);
    if (error) return setKatHata(error.code === "23505" ? "Bu isimde bir kategori zaten var." : hataMesaji(error));
    setKatDuzen(null);
    kategoriYukle();
    yukle();
  };
  const katSil = async () => {
    if (!katSilinecek) return;
    const { error } = await supabase.from("gider_kategorileri").update({ deleted_at: new Date().toISOString() }).eq("id", katSilinecek.id);
    setKatSilinecek(null);
    if (error) setKatHata(hataMesaji(error)); else { if (fKategori === katSilinecek.id) setFKategori(""); kategoriYukle(); }
  };

  return (
    <DashboardLayout>
      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 12 }}>
          <h1 style={{ fontSize: 28, fontWeight: "bold", margin: 0 }}>Ön Muhasebe</h1>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => { setKatHata(null); setKatAcik(true); }} style={btnGhost}>Kategoriler</button>
            <button onClick={yeniAc} style={btnPrimary}>+ Yeni Gider</button>
          </div>
        </div>
        <MuhasebeTabs />

        <div style={{ ...kart, padding: 16, marginBottom: 16, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
          <Alan etiket="Başlangıç"><input type="date" value={bas} onChange={(e) => setBas(e.target.value)} style={inputStyle} /></Alan>
          <Alan etiket="Bitiş"><input type="date" value={bit} onChange={(e) => setBit(e.target.value)} style={inputStyle} /></Alan>
          <Alan etiket="Kategori">
            <select value={fKategori} onChange={(e) => setFKategori(e.target.value)} style={inputStyle}>
              <option value="">Tümü</option>
              {kategoriler.map((k) => <option key={k.id} value={k.id}>{k.ad}</option>)}
            </select>
          </Alan>
        </div>

        <HataKutusu mesaj={hata} />

        <div className="table-scroll" style={kart}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 820 }}>
            <thead>
              <tr>
                <th style={th}>Tarih</th><th style={th}>Kategori</th><th style={th}>Açıklama</th><th style={th}>Cari</th>
                <th style={th}>Yöntem / Kasa</th><th style={thSag}>KDV</th><th style={thSag}>Tutar</th><th style={th}>İşlem</th>
              </tr>
            </thead>
            <tbody>
              {yukleniyor && <BosListe mesaj="Yükleniyor…" colSpan={8} />}
              {!yukleniyor && satirlar.length === 0 && <BosListe mesaj="Bu filtrede gider bulunamadı." colSpan={8} />}
              {!yukleniyor && satirlar.map((g) => (
                <tr key={g.id}>
                  <td style={td}>{tarihFmt(g.tarih)}</td>
                  <td style={td}>{g.kategori?.ad ?? "—"}</td>
                  <td style={td}>{g.aciklama ?? ""}{g.belge_no ? <span style={{ color: "#9ca3af" }}> · {g.belge_no}</span> : null}</td>
                  <td style={td}>{g.cari?.name ?? "—"}</td>
                  <td style={td}>
                    {g.cari_id ? <span style={{ color: "#6b7280" }}>Cari borcuna yazıldı</span> : `${yontemLabel(g.odeme_yontemi)}${g.kasa ? ` · ${g.kasa.ad}` : ""}`}
                  </td>
                  <td style={tdSag}>{Number(g.kdv_orani) > 0 ? `%${Number(g.kdv_orani)} · ${paraFmt(g.kdv_tutari)}` : "—"}</td>
                  <td style={{ ...tdSag, fontWeight: 600 }}>{paraFmt(g.tutar)}</td>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>
                    <button onClick={() => duzenleAc(g)} style={{ ...btnSmall("#2563eb"), marginRight: 6 }}>Düzenle</button>
                    <button onClick={() => setSilinecek(g)} style={btnSmall("#dc2626")}>Sil</button>
                  </td>
                </tr>
              ))}
            </tbody>
            {!yukleniyor && satirlar.length > 0 && (
              <tfoot>
                <tr>
                  <td colSpan={5} style={{ ...td, fontWeight: 700, textAlign: "right" }}>Toplam ({satirlar.length} kayıt)</td>
                  <td style={{ ...tdSag, fontWeight: 700 }}>{paraFmt(kdvToplam)}</td>
                  <td style={{ ...tdSag, fontWeight: 700, color: "#dc2626" }}>{paraFmt(toplam)}</td>
                  <td style={td} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {formAcik && (
        <Modal baslik={duzenlenen ? "Gideri Düzenle" : "Yeni Gider"} onClose={() => setFormAcik(false)}>
          <form onSubmit={kaydet}>
            <HataKutusu mesaj={formHata} />
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
              <Alan etiket="Tarih *"><input type="date" value={form.tarih} onChange={(e) => setForm({ ...form, tarih: e.target.value })} style={inputStyle} required /></Alan>
              <Alan etiket="Kategori *">
                <select value={form.kategori_id} onChange={(e) => setForm({ ...form, kategori_id: e.target.value })} style={inputStyle} required>
                  <option value="">Seçiniz</option>
                  {kategoriler.map((k) => <option key={k.id} value={k.id}>{k.ad}</option>)}
                </select>
              </Alan>
              <Alan etiket="Tutar (KDV dahil, ₺) *">
                <input inputMode="decimal" placeholder="0,00" value={form.tutar} onChange={(e) => setForm({ ...form, tutar: e.target.value })} style={inputStyle} required />
              </Alan>
              <Alan etiket={`KDV oranı${kdvOnizleme > 0 ? ` (KDV: ${paraFmt(kdvOnizleme)})` : ""}`}>
                <select value={form.kdv_orani} onChange={(e) => setForm({ ...form, kdv_orani: e.target.value })} style={inputStyle}>
                  {(KDV_ORANLARI.includes(form.kdv_orani) ? KDV_ORANLARI : [...KDV_ORANLARI, form.kdv_orani]).map((o) => <option key={o} value={o}>%{o}</option>)}
                </select>
              </Alan>
              <Alan etiket="Cari (opsiyonel)" genis>
                <select value={form.cari_id} onChange={(e) => setForm({ ...form, cari_id: e.target.value })} style={inputStyle}>
                  <option value="">Cariye bağlı değil</option>
                  {cariler.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </Alan>
              {form.cari_id ? (
                <p style={{ gridColumn: "1 / -1", fontSize: 12, color: "#6b7280", margin: 0 }}>
                  Cariye bağlı gider, o carinin borcuna yazılır. Kasa/banka çıkışı, ödemeyi Ödemeler sekmesinden kaydedince oluşur.
                </p>
              ) : (
                <>
                  <Alan etiket="Ödeme yöntemi">
                    <select value={form.odeme_yontemi} onChange={(e) => setForm({ ...form, odeme_yontemi: e.target.value })} style={inputStyle}>
                      {YONTEMLER.map((y) => <option key={y.v} value={y.v}>{y.l}</option>)}
                    </select>
                  </Alan>
                  <Alan etiket="Kasa/Banka *">
                    <select value={form.kasa_banka_id} onChange={(e) => setForm({ ...form, kasa_banka_id: e.target.value })} style={inputStyle}>
                      <option value="">Seçiniz</option>
                      {kasalar.map((k) => <option key={k.id} value={k.id}>{k.ad}</option>)}
                    </select>
                  </Alan>
                </>
              )}
              <Alan etiket="Belge no"><input value={form.belge_no} onChange={(e) => setForm({ ...form, belge_no: e.target.value })} style={inputStyle} /></Alan>
              <Alan etiket="Açıklama" genis>
                <textarea value={form.aciklama} onChange={(e) => setForm({ ...form, aciklama: e.target.value })} rows={2} style={{ ...inputStyle, resize: "vertical" }} />
              </Alan>
            </div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 16 }}>
              <button type="button" onClick={() => setFormAcik(false)} style={btnGhost}>Vazgeç</button>
              <button type="submit" disabled={kaydediyor} style={{ ...btnPrimary, opacity: kaydediyor ? 0.6 : 1 }}>{kaydediyor ? "Kaydediliyor…" : "Kaydet"}</button>
            </div>
          </form>
        </Modal>
      )}

      {silinecek && (
        <OnayModal mesaj="Bu gider silinecek. Emin misiniz?" onEvet={sil} onHayir={() => setSilinecek(null)} mesgul={siliniyor} />
      )}

      {katAcik && (
        <Modal baslik="Gider Kategorileri" onClose={() => setKatAcik(false)} genislik={460}>
          <HataKutusu mesaj={katHata} />
          <form onSubmit={katEkle} style={{ display: "flex", gap: 8, marginBottom: 14 }}>
            <input value={katYeni} onChange={(e) => setKatYeni(e.target.value)} placeholder="Yeni kategori adı" style={inputStyle} />
            <button type="submit" style={{ ...btnPrimary, whiteSpace: "nowrap" }}>Ekle</button>
          </form>
          <div style={{ maxHeight: 360, overflowY: "auto" }}>
            {kategoriler.map((k) => (
              <div key={k.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 0", borderBottom: "1px solid #f3f4f6" }}>
                {katDuzen?.id === k.id ? (
                  <>
                    <input value={katDuzen.ad} onChange={(e) => setKatDuzen({ id: k.id, ad: e.target.value })} style={inputStyle} />
                    <button onClick={katKaydet} style={btnSmall("#10b981")}>Kaydet</button>
                    <button onClick={() => setKatDuzen(null)} style={btnSmall("#6b7280")}>İptal</button>
                  </>
                ) : (
                  <>
                    <span style={{ flex: 1, fontSize: 14 }}>{k.ad}</span>
                    <button onClick={() => setKatDuzen({ id: k.id, ad: k.ad })} style={btnSmall("#2563eb")}>Düzenle</button>
                    <button onClick={() => setKatSilinecek(k)} style={btnSmall("#dc2626")}>Sil</button>
                  </>
                )}
              </div>
            ))}
          </div>
        </Modal>
      )}

      {katSilinecek && (
        <OnayModal
          mesaj={`"${katSilinecek.ad}" kategorisi silinecek. Bu kategorideki mevcut giderler korunur, yalnızca yeni giderlerde seçilemez.`}
          onEvet={katSil} onHayir={() => setKatSilinecek(null)}
        />
      )}
    </DashboardLayout>
  );
}
