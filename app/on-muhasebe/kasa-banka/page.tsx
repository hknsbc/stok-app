"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/fetch-all";
import DashboardLayout from "@/components/DashboardLayout";
import {
  Alan, BosListe, COLOR, HataKutusu, Modal, MuhasebeTabs, OnayModal,
  btnGhost, btnPrimary, btnSmall, inputStyle, kart, td, tdSag, th, thSag,
} from "@/components/muhasebe/ui";
import { getTenantId, hataMesaji, paraFmt, parseTutar, r2, tarihFmt } from "@/lib/on-muhasebe";

type Hesap = {
  kasa_banka_id: string; ad: string; tur: "kasa" | "banka" | "pos"; iban: string | null;
  acilis_bakiyesi: number; toplam_giris: number; toplam_cikis: number; bakiye: number;
};
type Hareket = {
  kaynak_id: string; tarih: string; islem_turu: string; belge_no: string | null; aciklama: string | null;
  giris: number; cikis: number; created_at: string;
};
type Form = { ad: string; tur: "kasa" | "banka" | "pos"; iban: string; acilis: string };

const TUR_ETIKET = { kasa: "Kasa", banka: "Banka", pos: "POS" } as const;
const TUR_IKON = { kasa: "💵", banka: "🏦", pos: "💳" } as const;
const bosForm = (): Form => ({ ad: "", tur: "kasa", iban: "", acilis: "0" });

export default function KasaBanka() {
  const [hesaplar, setHesaplar] = useState<Hesap[]>([]);
  const [secili, setSecili] = useState<string | null>(null);
  const [hareketler, setHareketler] = useState<Hareket[]>([]);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState<string | null>(null);

  const [formAcik, setFormAcik] = useState(false);
  const [duzenlenen, setDuzenlenen] = useState<Hesap | null>(null);
  const [form, setForm] = useState<Form>(bosForm());
  const [formHata, setFormHata] = useState<string | null>(null);
  const [kaydediyor, setKaydediyor] = useState(false);
  const [silinecek, setSilinecek] = useState<Hesap | null>(null);

  const yukle = useCallback(async () => {
    setYukleniyor(true);
    const { data, error } = await supabase.from("kasa_bakiyeleri").select("*").order("ad");
    if (error) setHata(hataMesaji(error));
    else {
      const liste = (data ?? []) as Hesap[];
      setHesaplar(liste);
      setSecili((onceki) => (onceki && liste.some((h) => h.kasa_banka_id === onceki) ? onceki : liste[0]?.kasa_banka_id ?? null));
    }
    setYukleniyor(false);
  }, []);

  useEffect(() => { yukle(); }, [yukle]);

  useEffect(() => {
    if (!secili) { setHareketler([]); return; }
    let iptal = false;
    (async () => {
      const { data, error } = await fetchAllRows<Hareket>((f, t) =>
        supabase.from("kasa_hareketleri").select("*").eq("kasa_banka_id", secili)
          .order("tarih").order("created_at").order("kaynak_id").range(f, t));
      if (iptal) return;
      if (error) setHata(hataMesaji(error)); else setHareketler(data ?? []);
    })();
    return () => { iptal = true; };
  }, [secili]);

  const seciliHesap = hesaplar.find((h) => h.kasa_banka_id === secili) ?? null;

  // Yürüyen bakiye: açılış bakiyesinden başlar, sonuç tabloda yeniden hesaplanır (saklanmaz)
  const satirlar = useMemo(() => {
    const sonuc: (Hareket & { bakiye: number })[] = [];
    let b = Number(seciliHesap?.acilis_bakiyesi ?? 0);
    for (const h of hareketler) {
      b = r2(b + Number(h.giris) - Number(h.cikis));
      sonuc.push({ ...h, bakiye: b });
    }
    return sonuc;
  }, [hareketler, seciliHesap]);

  const genelToplam = useMemo(() => r2(hesaplar.reduce((a, h) => a + Number(h.bakiye), 0)), [hesaplar]);

  const yeniAc = () => { setDuzenlenen(null); setForm(bosForm()); setFormHata(null); setFormAcik(true); };
  const duzenleAc = (h: Hesap) => {
    setDuzenlenen(h);
    setForm({ ad: h.ad, tur: h.tur, iban: h.iban ?? "", acilis: String(h.acilis_bakiyesi).replace(".", ",") });
    setFormHata(null);
    setFormAcik(true);
  };

  const kaydet = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormHata(null);
    const ad = form.ad.trim();
    if (!ad) return setFormHata("Hesap adı zorunludur.");
    // Açılış bakiyesi eksi olabilir (kredili hesap); parseTutar yalnızca pozitifi kabul eder
    const eksi = form.acilis.trim().startsWith("-");
    const acilisAbs = form.acilis.trim() === "" ? 0 : parseTutar(form.acilis.trim().replace(/^-/, ""));
    if (Number.isNaN(acilisAbs)) return setFormHata("Açılış bakiyesi geçersiz (örn. 1.250,00).");
    const veri = { ad, tur: form.tur, iban: form.iban.trim() || null, acilis_bakiyesi: r2(eksi ? -acilisAbs : acilisAbs) };

    setKaydediyor(true);
    let error: { code?: string; message?: string } | null;
    if (duzenlenen) {
      ({ error } = await supabase.from("kasa_banka_hesaplari").update(veri).eq("id", duzenlenen.kasa_banka_id));
    } else {
      const tenantId = await getTenantId();
      if (!tenantId) { setKaydediyor(false); return setFormHata("Oturum bulunamadı. Lütfen yeniden giriş yapın."); }
      ({ error } = await supabase.from("kasa_banka_hesaplari").insert({ ...veri, tenant_id: tenantId }));
    }
    setKaydediyor(false);
    if (error) return setFormHata(hataMesaji(error));
    setFormAcik(false);
    yukle();
  };

  const sil = async () => {
    if (!silinecek) return;
    const { error } = await supabase.from("kasa_banka_hesaplari").update({ deleted_at: new Date().toISOString() }).eq("id", silinecek.kasa_banka_id);
    setSilinecek(null);
    if (error) setHata(hataMesaji(error)); else yukle();
  };

  return (
    <DashboardLayout>
      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 12 }}>
          <h1 style={{ fontSize: 28, fontWeight: "bold", margin: 0 }}>Muhasebe</h1>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Link href="/stok/kasa" style={{ ...btnGhost, textDecoration: "none", display: "inline-block" }}>💰 Günlük Kasa Raporu</Link>
            <button onClick={yeniAc} style={btnPrimary}>+ Yeni Hesap</button>
          </div>
        </div>
        <MuhasebeTabs />
        <HataKutusu mesaj={hata} />

        {!yukleniyor && hesaplar.length === 0 && (
          <div style={{ ...kart, padding: 40, textAlign: "center", color: "#6b7280" }}>
            Henüz kasa veya banka hesabı yok. Tahsilat, ödeme ve gider kaydedebilmek için bir hesap ekleyin.
          </div>
        )}

        {hesaplar.length > 0 && (
          <>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", gap: 12, marginBottom: 8 }}>
              {hesaplar.map((h) => {
                const aktif = h.kasa_banka_id === secili;
                return (
                  <button key={h.kasa_banka_id} onClick={() => setSecili(h.kasa_banka_id)} style={{
                    ...kart, padding: 16, textAlign: "left", cursor: "pointer", border: `2px solid ${aktif ? COLOR : "transparent"}`,
                  }}>
                    <div style={{ fontSize: 13, color: "#6b7280" }}>{TUR_IKON[h.tur]} {TUR_ETIKET[h.tur]}</div>
                    <div style={{ fontSize: 16, fontWeight: 700, margin: "2px 0 8px" }}>{h.ad}</div>
                    <div style={{ fontSize: 22, fontWeight: 800, color: Number(h.bakiye) < 0 ? "#dc2626" : "#111827", fontVariantNumeric: "tabular-nums" }}>{paraFmt(h.bakiye)}</div>
                  </button>
                );
              })}
            </div>
            <p style={{ textAlign: "right", fontSize: 13, color: "#6b7280", margin: "0 0 16px" }}>
              Toplam bakiye: <strong style={{ color: "#111827" }}>{paraFmt(genelToplam)}</strong>
            </p>
          </>
        )}

        {seciliHesap && (
          <div style={kart}>
            <div style={{ padding: "14px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, borderBottom: "1px solid #eee" }}>
              <div>
                <strong>{seciliHesap.ad}</strong> hareketleri
                {seciliHesap.iban && <span style={{ color: "#6b7280", fontSize: 12 }}> · {seciliHesap.iban}</span>}
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                <button onClick={() => duzenleAc(seciliHesap)} style={btnSmall("#2563eb")}>Hesabı düzenle</button>
                <button onClick={() => setSilinecek(seciliHesap)} style={btnSmall("#dc2626")}>Hesabı sil</button>
              </div>
            </div>
            <div className="table-scroll">
              <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 640 }}>
                <thead>
                  <tr>
                    <th style={th}>Tarih</th><th style={th}>İşlem</th><th style={th}>Belge no</th><th style={th}>Açıklama</th>
                    <th style={thSag}>Giriş</th><th style={thSag}>Çıkış</th><th style={thSag}>Bakiye</th>
                  </tr>
                </thead>
                <tbody>
                  <tr style={{ background: "#f9fafb" }}>
                    <td style={td} />
                    <td style={{ ...td, fontWeight: 600 }}>Açılış</td>
                    <td style={td} /><td style={td}>Açılış bakiyesi</td><td style={tdSag} /><td style={tdSag} />
                    <td style={{ ...tdSag, fontWeight: 600 }}>{paraFmt(seciliHesap.acilis_bakiyesi)}</td>
                  </tr>
                  {satirlar.length === 0 && <BosListe mesaj="Bu hesapta henüz hareket yok." colSpan={7} />}
                  {satirlar.map((h) => (
                    <tr key={`${h.islem_turu}-${h.kaynak_id}`}>
                      <td style={td}>{tarihFmt(h.tarih)}</td>
                      <td style={td}>{h.islem_turu}</td>
                      <td style={td}>{h.belge_no ?? ""}</td>
                      <td style={td}>{h.aciklama ?? ""}</td>
                      <td style={{ ...tdSag, color: "#059669" }}>{Number(h.giris) > 0 ? paraFmt(h.giris) : ""}</td>
                      <td style={{ ...tdSag, color: "#dc2626" }}>{Number(h.cikis) > 0 ? paraFmt(h.cikis) : ""}</td>
                      <td style={{ ...tdSag, fontWeight: 600 }}>{paraFmt(h.bakiye)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p style={{ fontSize: 12, color: "#9ca3af", padding: "10px 16px", margin: 0 }}>
              Çek/senet, tahsil edildi/ödendi olunca bu hesaba yansır. Satış faturasında kasa/banka hesabı seçilen peşin satışlar otomatik girer.
            </p>
          </div>
        )}
      </div>

      {formAcik && (
        <Modal baslik={duzenlenen ? "Hesabı Düzenle" : "Yeni Kasa / Banka Hesabı"} onClose={() => setFormAcik(false)} genislik={480}>
          <form onSubmit={kaydet}>
            <HataKutusu mesaj={formHata} />
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
              <Alan etiket="Hesap adı *" genis><input value={form.ad} onChange={(e) => setForm({ ...form, ad: e.target.value })} style={inputStyle} required /></Alan>
              <Alan etiket="Tür">
                <select value={form.tur} onChange={(e) => setForm({ ...form, tur: e.target.value as Form["tur"] })} style={inputStyle}>
                  <option value="kasa">Kasa</option><option value="banka">Banka</option><option value="pos">POS</option>
                </select>
              </Alan>
              <Alan etiket="Açılış bakiyesi (₺)">
                <input inputMode="decimal" value={form.acilis} onChange={(e) => setForm({ ...form, acilis: e.target.value })} style={inputStyle} />
              </Alan>
              <Alan etiket="IBAN (opsiyonel)" genis><input value={form.iban} onChange={(e) => setForm({ ...form, iban: e.target.value })} style={inputStyle} placeholder="TR00 0000 0000 0000 0000 0000 00" /></Alan>
            </div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 16 }}>
              <button type="button" onClick={() => setFormAcik(false)} style={btnGhost}>Vazgeç</button>
              <button type="submit" disabled={kaydediyor} style={{ ...btnPrimary, opacity: kaydediyor ? 0.6 : 1 }}>{kaydediyor ? "Kaydediliyor…" : "Kaydet"}</button>
            </div>
          </form>
        </Modal>
      )}

      {silinecek && (
        <OnayModal
          mesaj={`"${silinecek.ad}" hesabı silinecek. Hesaba bağlı geçmiş kayıtlar korunur ancak hesap listeden kalkar. Emin misiniz?`}
          onEvet={sil} onHayir={() => setSilinecek(null)}
        />
      )}
    </DashboardLayout>
  );
}
