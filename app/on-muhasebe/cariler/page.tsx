"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/fetch-all";
import DashboardLayout from "@/components/DashboardLayout";
import { BosListe, HataKutusu, MuhasebeTabs, inputStyle, kart, td, tdSag, th, thSag } from "@/components/muhasebe/ui";
import { hataMesaji, paraFmt, r2 } from "@/lib/on-muhasebe";
import { TIP_ETIKET } from "@/lib/ekstre";

type Satir = {
  cari_id: string; ad: string; tip: string; telefon: string | null;
  toplam_borc: number; toplam_alacak: number; bakiye: number; durum: "Borçlu" | "Alacaklı" | "Kapalı";
};
type Siralama = "bakiye_azalan" | "bakiye_artan" | "ad";

const DURUM_RENK = { Borçlu: "#059669", Alacaklı: "#dc2626", Kapalı: "#6b7280" } as const;

export default function Cariler() {
  const [satirlar, setSatirlar] = useState<Satir[]>([]);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState<string | null>(null);
  const [ara, setAra] = useState("");
  const [fDurum, setFDurum] = useState("");
  const [fTip, setFTip] = useState("");
  const [sira, setSira] = useState<Siralama>("bakiye_azalan");

  useEffect(() => {
    (async () => {
      const { data, error } = await fetchAllRows<Satir>((f, t) =>
        supabase.from("cari_bakiyeleri").select("*").order("ad").order("cari_id").range(f, t));
      if (error) setHata(hataMesaji(error)); else setSatirlar(data ?? []);
      setYukleniyor(false);
    })();
  }, []);

  const liste = useMemo(() => {
    const q = ara.trim().toLocaleLowerCase("tr-TR");
    const f = satirlar.filter((s) =>
      (!q || s.ad.toLocaleLowerCase("tr-TR").includes(q)) && (!fDurum || s.durum === fDurum) && (!fTip || s.tip === fTip));
    return [...f].sort((a, b) =>
      sira === "ad" ? a.ad.localeCompare(b.ad, "tr")
        : sira === "bakiye_azalan" ? Number(b.bakiye) - Number(a.bakiye) : Number(a.bakiye) - Number(b.bakiye));
  }, [satirlar, ara, fDurum, fTip, sira]);

  // Toplam alacak: carilerin bize borcu (bakiye > 0). Toplam borç: bizim carilere borcumuz (bakiye < 0).
  const toplamAlacak = useMemo(() => r2(satirlar.reduce((a, s) => a + Math.max(Number(s.bakiye), 0), 0)), [satirlar]);
  const toplamBorc = useMemo(() => r2(satirlar.reduce((a, s) => a + Math.max(-Number(s.bakiye), 0), 0)), [satirlar]);

  const basSiralama = (hedef: Siralama) => setSira((o) => (o === "bakiye_azalan" && hedef === "bakiye_azalan" ? "bakiye_artan" : hedef));

  return (
    <DashboardLayout>
      <div>
        <h1 style={{ fontSize: 28, fontWeight: "bold", margin: "0 0 16px" }}>Ön Muhasebe</h1>
        <MuhasebeTabs />
        <HataKutusu mesaj={hata} />

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12, marginBottom: 16 }}>
          <div style={{ ...kart, padding: 18, borderLeft: "4px solid #059669" }}>
            <div style={{ fontSize: 13, color: "#6b7280" }}>Toplam alacağımız</div>
            <div style={{ fontSize: 24, fontWeight: 800, color: "#059669" }}>{paraFmt(toplamAlacak)}</div>
            <div style={{ fontSize: 11, color: "#9ca3af" }}>Borçlu carilerin toplamı</div>
          </div>
          <div style={{ ...kart, padding: 18, borderLeft: "4px solid #dc2626" }}>
            <div style={{ fontSize: 13, color: "#6b7280" }}>Toplam borcumuz</div>
            <div style={{ fontSize: 24, fontWeight: 800, color: "#dc2626" }}>{paraFmt(toplamBorc)}</div>
            <div style={{ fontSize: 11, color: "#9ca3af" }}>Alacaklı carilerin toplamı</div>
          </div>
        </div>

        <div style={{ ...kart, padding: 16, marginBottom: 16, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
          <input placeholder="Cari ara…" value={ara} onChange={(e) => setAra(e.target.value)} style={inputStyle} aria-label="Cari ara" />
          <select value={fDurum} onChange={(e) => setFDurum(e.target.value)} style={inputStyle} aria-label="Durum">
            <option value="">Tüm durumlar</option><option value="Borçlu">Borçlu</option><option value="Alacaklı">Alacaklı</option><option value="Kapalı">Kapalı</option>
          </select>
          <select value={fTip} onChange={(e) => setFTip(e.target.value)} style={inputStyle} aria-label="Tip">
            <option value="">Tüm tipler</option><option value="musteri">Müşteri</option><option value="tedarikci">Tedarikçi</option><option value="her_ikisi">Müşteri / Tedarikçi</option>
          </select>
          <select value={sira} onChange={(e) => setSira(e.target.value as Siralama)} style={inputStyle} aria-label="Sıralama">
            <option value="bakiye_azalan">Bakiye: çoktan aza</option><option value="bakiye_artan">Bakiye: azdan çoğa</option><option value="ad">Ada göre</option>
          </select>
        </div>

        <div className="table-scroll" style={kart}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 720 }}>
            <thead>
              <tr>
                <th style={{ ...th, cursor: "pointer" }} onClick={() => basSiralama("ad")}>Cari</th>
                <th style={th}>Tip</th>
                <th style={thSag}>Toplam borç</th>
                <th style={thSag}>Toplam alacak</th>
                <th style={{ ...thSag, cursor: "pointer" }} onClick={() => basSiralama("bakiye_azalan")}>Bakiye {sira === "bakiye_azalan" ? "▼" : sira === "bakiye_artan" ? "▲" : ""}</th>
                <th style={th}>Durum</th>
                <th style={th} />
              </tr>
            </thead>
            <tbody>
              {yukleniyor && <BosListe mesaj="Yükleniyor…" colSpan={7} />}
              {!yukleniyor && liste.length === 0 && <BosListe mesaj="Cari hesap bulunamadı." colSpan={7} />}
              {!yukleniyor && liste.map((s) => (
                <tr key={s.cari_id}>
                  <td style={{ ...td, fontWeight: 600 }}>
                    <Link href={`/on-muhasebe/cariler/${s.cari_id}`} style={{ color: "#111827", textDecoration: "none" }}>{s.ad}</Link>
                  </td>
                  <td style={td}>{TIP_ETIKET[s.tip] ?? s.tip}</td>
                  <td style={tdSag}>{paraFmt(s.toplam_borc)}</td>
                  <td style={tdSag}>{paraFmt(s.toplam_alacak)}</td>
                  <td style={{ ...tdSag, fontWeight: 700, color: DURUM_RENK[s.durum] }}>{paraFmt(Math.abs(Number(s.bakiye)))}</td>
                  <td style={td}>
                    <span style={{ background: `${DURUM_RENK[s.durum]}1a`, color: DURUM_RENK[s.durum], padding: "2px 10px", borderRadius: 20, fontSize: 11, fontWeight: 700 }}>{s.durum}</span>
                  </td>
                  <td style={td}><Link href={`/on-muhasebe/cariler/${s.cari_id}`} style={{ color: "#4f46e5", fontSize: 13 }}>Detay →</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p style={{ fontSize: 12, color: "#9ca3af", marginTop: 10 }}>
          Bakiye = Toplam borç − Toplam alacak. <strong>Borçlu</strong>: cari bize borçlu (alacağımız var). <strong>Alacaklı</strong>: biz cariye borçluyuz. Bakiyeler her zaman hareketlerden hesaplanır.
        </p>
      </div>
    </DashboardLayout>
  );
}
