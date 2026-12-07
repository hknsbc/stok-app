"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/fetch-all";
import DashboardLayout from "@/components/DashboardLayout";
import {
  Alan, BosListe, HataKutusu, Modal, MuhasebeTabs, OnayModal,
  btnGhost, btnPrimary, btnSmall, inputStyle, kart, td, tdSag, th, thSag,
} from "@/components/muhasebe/ui";
import {
  ayBaslangici, aySonu, bugun, cekMi, getTenantId, hataMesaji, paraFmt, parseTutar, r2, tarihFmt,
  yontemLabel, YONTEMLER, type Cari, type KasaHesap, type OdemeYontemi,
} from "@/lib/on-muhasebe";

export type Tur = "tahsilat" | "odeme";

const CFG = {
  tahsilat: {
    tablo: "tahsilatlar", baslik: "Tahsilatlar", yeni: "Yeni Tahsilat", duzenle: "Tahsilatı Düzenle",
    silOnay: "Bu tahsilat silinecek ve cari bakiyesi yeniden hesaplanacak. Emin misiniz?",
    bos: "Bu filtrede tahsilat bulunamadı.", toplam: "Toplam tahsilat",
    baglantiKolon: "satis_group_id", baglantiKaynak: "satis", baglantiIslem: "Satış", baglantiEtiket: "İlişkili satış (opsiyonel)",
    cekDurumlar: [
      { v: "portfoyde", l: "Portföyde" }, { v: "tahsil_edildi", l: "Tahsil edildi" }, { v: "karsiliksiz", l: "Karşılıksız" },
    ],
    bekleyen: "portfoyde", tamam: "tahsil_edildi", renk: "#10b981",
  },
  odeme: {
    tablo: "odemeler", baslik: "Ödemeler", yeni: "Yeni Ödeme", duzenle: "Ödemeyi Düzenle",
    silOnay: "Bu ödeme silinecek ve cari bakiyesi yeniden hesaplanacak. Emin misiniz?",
    bos: "Bu filtrede ödeme bulunamadı.", toplam: "Toplam ödeme",
    baglantiKolon: "alis_id", baglantiKaynak: "alis", baglantiIslem: "Alış", baglantiEtiket: "İlişkili alış (opsiyonel)",
    cekDurumlar: [
      { v: "beklemede", l: "Beklemede" }, { v: "odendi", l: "Ödendi" }, { v: "karsiliksiz", l: "Karşılıksız" },
    ],
    bekleyen: "beklemede", tamam: "odendi", renk: "#f59e0b",
  },
} as const;

type Satir = {
  id: string; cari_id: string; tarih: string; tutar: number; odeme_yontemi: OdemeYontemi;
  kasa_banka_id: string | null; vade_tarihi: string | null; cek_durumu: string | null;
  belge_no: string | null; aciklama: string | null;
  satis_group_id?: string | null; alis_id?: string | null;
  cari: { name: string } | null; kasa: { ad: string } | null;
};

type Form = {
  cari_id: string; tarih: string; tutar: string; odeme_yontemi: OdemeYontemi; kasa_banka_id: string;
  vade_tarihi: string; cek_durumu: string; belge_no: string; aciklama: string; baglanti: string;
};

type BaglantiSecenek = { kaynak_id: string; belge_no: string; tarih: string; tutar: number };

function CariIslemIcerik({ tur }: { tur: Tur }) {
  const cfg = CFG[tur];
  const params = useSearchParams();

  const [satirlar, setSatirlar] = useState<Satir[]>([]);
  const [cariler, setCariler] = useState<Cari[]>([]);
  const [kasalar, setKasalar] = useState<KasaHesap[]>([]);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState<string | null>(null);

  const [bas, setBas] = useState(ayBaslangici());
  const [bit, setBit] = useState(aySonu());
  const [fCari, setFCari] = useState("");
  const [fYontem, setFYontem] = useState("");

  const bosForm = useCallback((cariId = "", baglanti = "", tutar = ""): Form => ({
    cari_id: cariId, tarih: bugun(), tutar, odeme_yontemi: "nakit", kasa_banka_id: "",
    vade_tarihi: "", cek_durumu: cfg.bekleyen, belge_no: "", aciklama: "", baglanti,
  }), [cfg.bekleyen]);

  // Cari detaydan gelen hızlı işlem: ?yeni=1&cari=<id> → form ilk açılışta hazır gelir
  const hizliYeni = params.get("yeni") === "1";
  const [formAcik, setFormAcik] = useState(hizliYeni);
  const [duzenlenen, setDuzenlenen] = useState<Satir | null>(null);
  // Faturadan gelen açılış: ?yeni=1&cari=<id>&baglanti=<fatura grubu>&tutar=<kalan> → cari, bağlı fatura ve kalan tutar hazır gelir
  const [form, setForm] = useState<Form>(() => {
    if (!hizliYeni) return bosForm();
    const t = Number(params.get("tutar"));
    return bosForm(params.get("cari") ?? "", params.get("baglanti") ?? "", t > 0 ? String(t).replace(".", ",") : "");
  });
  const [formHata, setFormHata] = useState<string | null>(null);
  const [kaydediyor, setKaydediyor] = useState(false);
  const [baglantilar, setBaglantilar] = useState<BaglantiSecenek[]>([]);
  const [silinecek, setSilinecek] = useState<Satir | null>(null);
  const [siliniyor, setSiliniyor] = useState(false);

  const istekNo = useRef(0); // hızlı filtre değişiminde eski yanıt yenisini ezmesin
  const yukle = useCallback(async () => {
    const no = ++istekNo.current;
    setYukleniyor(true);
    setHata(null);
    const { data, error } = await fetchAllRows<Satir>((f, t) => {
      let q = supabase.from(cfg.tablo)
        .select("*, cari:customers(name), kasa:kasa_banka_hesaplari(ad)")
        .is("deleted_at", null);
      if (bas) q = q.gte("tarih", bas);
      if (bit) q = q.lte("tarih", bit);
      if (fCari) q = q.eq("cari_id", fCari);
      if (fYontem) q = q.eq("odeme_yontemi", fYontem);
      return q.order("tarih", { ascending: false }).order("created_at", { ascending: false }).order("id").range(f, t);
    });
    if (no !== istekNo.current) return;
    if (error) setHata(hataMesaji(error)); else setSatirlar(data ?? []);
    setYukleniyor(false);
  }, [cfg.tablo, bas, bit, fCari, fYontem]);

  useEffect(() => { yukle(); }, [yukle]);

  useEffect(() => {
    (async () => {
      const [c, k] = await Promise.all([
        fetchAllRows<Cari>((f, t) => supabase.from("customers").select("id, name, type").order("name").order("id").range(f, t)),
        supabase.from("kasa_banka_hesaplari").select("id, ad, tur").is("deleted_at", null).order("ad"),
      ]);
      if (c.data) setCariler(c.data);
      if (k.data) setKasalar(k.data as KasaHesap[]);
    })();
  }, []);

  // Seçilen cariye ait satış/alış belgeleri (ilişkili belge seçimi için)
  useEffect(() => {
    if (!formAcik || !form.cari_id) return;
    let iptal = false;
    (async () => {
      const { data } = await supabase.from("cari_hareketler")
        .select("kaynak_id, belge_no, tarih, borc, alacak")
        .eq("cari_id", form.cari_id)
        .eq("kaynak_tablo", cfg.baglantiKaynak)
        .eq("islem_turu", cfg.baglantiIslem)
        .order("tarih", { ascending: false }).limit(50);
      if (iptal) return;
      setBaglantilar((data ?? []).map((r: { kaynak_id: string; belge_no: string; tarih: string; borc: number; alacak: number }) => ({
        kaynak_id: r.kaynak_id, belge_no: r.belge_no, tarih: r.tarih, tutar: Number(r.borc) + Number(r.alacak),
      })));
    })();
    return () => { iptal = true; };
  }, [formAcik, form.cari_id, cfg.baglantiKaynak, cfg.baglantiIslem]);

  const toplam = useMemo(
    () => r2(satirlar.filter((s) => s.cek_durumu !== "karsiliksiz").reduce((a, s) => a + Number(s.tutar), 0)),
    [satirlar],
  );

  const yeniAc = () => { setDuzenlenen(null); setForm(bosForm(fCari)); setFormHata(null); setFormAcik(true); };

  const duzenleAc = (s: Satir) => {
    setDuzenlenen(s);
    setForm({
      cari_id: s.cari_id, tarih: s.tarih, tutar: String(s.tutar).replace(".", ","), odeme_yontemi: s.odeme_yontemi,
      kasa_banka_id: s.kasa_banka_id ?? "", vade_tarihi: s.vade_tarihi ?? "", cek_durumu: s.cek_durumu ?? cfg.bekleyen,
      belge_no: s.belge_no ?? "", aciklama: s.aciklama ?? "",
      baglanti: (tur === "tahsilat" ? s.satis_group_id : s.alis_id) ?? "",
    });
    setFormHata(null);
    setFormAcik(true);
  };

  const kaydet = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormHata(null);
    const tutar = parseTutar(form.tutar);
    const cek = cekMi(form.odeme_yontemi);
    if (!form.cari_id) return setFormHata("Cari hesap seçiniz.");
    if (!form.tarih) return setFormHata("Tarih zorunludur.");
    if (!(tutar > 0)) return setFormHata("Tutar sıfırdan büyük olmalıdır (örn. 1.234,56).");
    if (cek && !form.vade_tarihi) return setFormHata("Çek/senet için vade tarihi zorunludur.");
    if (!cek && !form.kasa_banka_id) return setFormHata("Kasa/banka hesabı seçiniz.");
    if (cek && form.cek_durumu === cfg.tamam && !form.kasa_banka_id) return setFormHata("Tamamlanan çek/senet için kasa/banka hesabı seçiniz.");

    const veri: Record<string, unknown> = {
      cari_id: form.cari_id, tarih: form.tarih, tutar: r2(tutar), odeme_yontemi: form.odeme_yontemi,
      kasa_banka_id: form.kasa_banka_id || null,
      vade_tarihi: cek ? form.vade_tarihi : null,
      cek_durumu: cek ? form.cek_durumu : null,
      belge_no: form.belge_no.trim() || null, aciklama: form.aciklama.trim() || null,
      [cfg.baglantiKolon]: form.baglanti || null,
    };

    setKaydediyor(true);
    let error: { code?: string; message?: string } | null;
    if (duzenlenen) {
      ({ error } = await supabase.from(cfg.tablo).update(veri).eq("id", duzenlenen.id));
    } else {
      const tenantId = await getTenantId();
      if (!tenantId) { setKaydediyor(false); return setFormHata("Oturum bulunamadı. Lütfen yeniden giriş yapın."); }
      ({ error } = await supabase.from(cfg.tablo).insert({ ...veri, tenant_id: tenantId }));
    }
    setKaydediyor(false);
    if (error) return setFormHata(hataMesaji(error));
    setFormAcik(false);
    yukle();
  };

  const sil = async () => {
    if (!silinecek) return;
    setSiliniyor(true);
    const { error } = await supabase.from(cfg.tablo).update({ deleted_at: new Date().toISOString() }).eq("id", silinecek.id);
    setSiliniyor(false);
    setSilinecek(null);
    if (error) setHata(hataMesaji(error)); else yukle();
  };

  const cek = cekMi(form.odeme_yontemi);
  const kasaYok = kasalar.length === 0;

  return (
    <DashboardLayout>
      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 12 }}>
          <h1 style={{ fontSize: 28, fontWeight: "bold", margin: 0 }}>Muhasebe</h1>
          <button onClick={yeniAc} style={btnPrimary}>+ {cfg.yeni}</button>
        </div>
        <MuhasebeTabs />

        <div style={{ ...kart, padding: 16, marginBottom: 16, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
          <Alan etiket="Başlangıç"><input type="date" value={bas} onChange={(e) => setBas(e.target.value)} style={inputStyle} /></Alan>
          <Alan etiket="Bitiş"><input type="date" value={bit} onChange={(e) => setBit(e.target.value)} style={inputStyle} /></Alan>
          <Alan etiket="Cari">
            <select value={fCari} onChange={(e) => setFCari(e.target.value)} style={inputStyle}>
              <option value="">Tümü</option>
              {cariler.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Alan>
          <Alan etiket="Yöntem">
            <select value={fYontem} onChange={(e) => setFYontem(e.target.value)} style={inputStyle}>
              <option value="">Tümü</option>
              {YONTEMLER.map((y) => <option key={y.v} value={y.v}>{y.l}</option>)}
            </select>
          </Alan>
        </div>

        <HataKutusu mesaj={hata} />

        <div className="table-scroll" style={kart}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 760 }}>
            <thead>
              <tr>
                <th style={th}>Tarih</th><th style={th}>Cari</th><th style={th}>Yöntem</th><th style={th}>Kasa/Banka</th>
                <th style={th}>Belge no</th><th style={th}>Açıklama</th><th style={thSag}>Tutar</th><th style={th}>İşlem</th>
              </tr>
            </thead>
            <tbody>
              {yukleniyor && <BosListe mesaj="Yükleniyor…" colSpan={8} />}
              {!yukleniyor && satirlar.length === 0 && <BosListe mesaj={cfg.bos} colSpan={8} />}
              {!yukleniyor && satirlar.map((s) => (
                <tr key={s.id}>
                  <td style={td}>{tarihFmt(s.tarih)}</td>
                  <td style={td}><Link href={`/on-muhasebe/cariler/${s.cari_id}`} style={{ color: "#4f46e5", textDecoration: "none" }}>{s.cari?.name ?? "—"}</Link></td>
                  <td style={td}>
                    {yontemLabel(s.odeme_yontemi)}
                    {cekMi(s.odeme_yontemi) && (
                      <div style={{ fontSize: 11, color: s.cek_durumu === "karsiliksiz" ? "#dc2626" : "#6b7280" }}>
                        Vade {tarihFmt(s.vade_tarihi)} · {cfg.cekDurumlar.find((d) => d.v === s.cek_durumu)?.l}
                      </div>
                    )}
                  </td>
                  <td style={td}>{s.kasa?.ad ?? "—"}</td>
                  <td style={td}>{s.belge_no ?? ""}</td>
                  <td style={td}>{s.aciklama ?? ""}</td>
                  <td style={{ ...tdSag, fontWeight: 600, textDecoration: s.cek_durumu === "karsiliksiz" ? "line-through" : undefined }}>{paraFmt(s.tutar)}</td>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>
                    <button onClick={() => duzenleAc(s)} style={{ ...btnSmall("#2563eb"), marginRight: 6 }}>Düzenle</button>
                    <button onClick={() => setSilinecek(s)} style={btnSmall("#dc2626")}>Sil</button>
                  </td>
                </tr>
              ))}
            </tbody>
            {!yukleniyor && satirlar.length > 0 && (
              <tfoot>
                <tr>
                  <td colSpan={6} style={{ ...td, fontWeight: 700, textAlign: "right" }}>{cfg.toplam} ({satirlar.length} kayıt)</td>
                  <td style={{ ...tdSag, fontWeight: 700, color: cfg.renk }}>{paraFmt(toplam)}</td>
                  <td style={td} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {formAcik && (
        <Modal baslik={duzenlenen ? cfg.duzenle : cfg.yeni} onClose={() => setFormAcik(false)}>
          <form onSubmit={kaydet}>
            <HataKutusu mesaj={formHata} />
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
              <Alan etiket="Cari hesap *" genis>
                <select value={form.cari_id} onChange={(e) => setForm({ ...form, cari_id: e.target.value, baglanti: "" })} style={inputStyle} required>
                  <option value="">Seçiniz</option>
                  {cariler.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </Alan>
              <Alan etiket="Tarih *"><input type="date" value={form.tarih} onChange={(e) => setForm({ ...form, tarih: e.target.value })} style={inputStyle} required /></Alan>
              <Alan etiket="Tutar (₺) *">
                <input inputMode="decimal" placeholder="0,00" value={form.tutar} onChange={(e) => setForm({ ...form, tutar: e.target.value })} style={inputStyle} required />
              </Alan>
              <Alan etiket="Ödeme yöntemi *">
                <select value={form.odeme_yontemi} onChange={(e) => setForm({ ...form, odeme_yontemi: e.target.value as OdemeYontemi })} style={inputStyle}>
                  {YONTEMLER.map((y) => <option key={y.v} value={y.v}>{y.l}</option>)}
                </select>
              </Alan>
              <Alan etiket={cek ? "Kasa/Banka (tamamlanınca)" : "Kasa/Banka *"}>
                <select value={form.kasa_banka_id} onChange={(e) => setForm({ ...form, kasa_banka_id: e.target.value })} style={inputStyle}>
                  <option value="">{cek ? "Seçilmedi" : "Seçiniz"}</option>
                  {kasalar.map((k) => <option key={k.id} value={k.id}>{k.ad}</option>)}
                </select>
              </Alan>
              {cek && (
                <>
                  <Alan etiket="Vade tarihi *"><input type="date" value={form.vade_tarihi} onChange={(e) => setForm({ ...form, vade_tarihi: e.target.value })} style={inputStyle} /></Alan>
                  <Alan etiket="Durum">
                    <select value={form.cek_durumu} onChange={(e) => setForm({ ...form, cek_durumu: e.target.value })} style={inputStyle}>
                      {cfg.cekDurumlar.map((d) => <option key={d.v} value={d.v}>{d.l}</option>)}
                    </select>
                  </Alan>
                </>
              )}
              <Alan etiket="Belge no"><input value={form.belge_no} onChange={(e) => setForm({ ...form, belge_no: e.target.value })} style={inputStyle} /></Alan>
              <Alan etiket={cfg.baglantiEtiket}>
                <select value={form.baglanti} onChange={(e) => setForm({ ...form, baglanti: e.target.value })} style={inputStyle} disabled={!form.cari_id}>
                  <option value="">Yok</option>
                  {(form.cari_id ? baglantilar : []).map((b) => <option key={b.kaynak_id} value={b.kaynak_id}>{b.belge_no} · {tarihFmt(b.tarih)} · {paraFmt(b.tutar)}</option>)}
                </select>
              </Alan>
              <Alan etiket="Açıklama" genis>
                <textarea value={form.aciklama} onChange={(e) => setForm({ ...form, aciklama: e.target.value })} rows={2} style={{ ...inputStyle, resize: "vertical" }} />
              </Alan>
            </div>
            {kasaYok && (
              <p style={{ fontSize: 12, color: "#b45309", margin: "12px 0 0" }}>
                Henüz kasa/banka hesabı yok. Önce <Link href="/on-muhasebe/kasa-banka" style={{ color: "#4f46e5" }}>Kasa &amp; Banka</Link> sekmesinden bir hesap ekleyin.
              </p>
            )}
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 16 }}>
              <button type="button" onClick={() => setFormAcik(false)} style={btnGhost}>Vazgeç</button>
              <button type="submit" disabled={kaydediyor} style={{ ...btnPrimary, opacity: kaydediyor ? 0.6 : 1 }}>{kaydediyor ? "Kaydediliyor…" : "Kaydet"}</button>
            </div>
          </form>
        </Modal>
      )}

      {silinecek && <OnayModal mesaj={cfg.silOnay} onEvet={sil} onHayir={() => setSilinecek(null)} mesgul={siliniyor} />}
    </DashboardLayout>
  );
}

export default function CariIslemSayfasi({ tur }: { tur: Tur }) {
  return <CariIslemIcerik tur={tur} />;
}
