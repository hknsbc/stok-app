"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/fetch-all";
import DashboardLayout from "@/components/DashboardLayout";
import EkstreModal from "@/components/muhasebe/EkstreModal";
import { BosListe, HataKutusu, MuhasebeTabs, btnGhost, btnPrimary, kart, td, tdSag, th, thSag } from "@/components/muhasebe/ui";
import { bakiyeKisa, durumMetni, TIP_ETIKET } from "@/lib/ekstre";
import { hataMesaji, paraFmt, r2, tarihFmt } from "@/lib/on-muhasebe";

type Cari = {
  id: string; name: string; type: string; phone: string | null; email: string | null; address: string | null;
  company_name?: string | null; tax_office?: string | null; tax_number?: string | null; billing_address?: string | null;
};
type Hareket = {
  kaynak_tablo: string; kaynak_id: string; sira_no: number; tarih: string; islem_turu: string; belge_no: string | null;
  aciklama: string | null; borc: number; alacak: number; bakiye: number;
};

const DURUM_RENK = { Borçlu: "#059669", Alacaklı: "#dc2626", Kapalı: "#6b7280" } as const;

export default function CariDetay() {
  const { id } = useParams<{ id: string }>();
  const [cari, setCari] = useState<Cari | null>(null);
  const [hareketler, setHareketler] = useState<Hareket[]>([]);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState<string | null>(null);
  const [yeniOnce, setYeniOnce] = useState(false);
  const [ekstreAcik, setEkstreAcik] = useState(false);

  useEffect(() => {
    (async () => {
      const [c, h] = await Promise.all([
        supabase.from("customers").select("*").eq("id", id).single(),
        // Sıralama, cari_hareketler_bakiyeli içindeki yürüyen bakiye sırasıyla birebir aynıdır.
        fetchAllRows<Hareket>((f, t) => supabase.from("cari_hareketler_bakiyeli").select("*").eq("cari_id", id)
          .order("tarih").order("olusturma").order("kaynak_id").order("sira_no").range(f, t)),
      ]);
      if (c.error || !c.data) setHata("Cari hesap bulunamadı.");
      else setCari(c.data as Cari);
      if (h.error) setHata(hataMesaji(h.error)); else setHareketler(h.data ?? []);
      setYukleniyor(false);
    })();
  }, [id]);

  const toplamBorc = useMemo(() => r2(hareketler.reduce((a, h) => a + Number(h.borc), 0)), [hareketler]);
  const toplamAlacak = useMemo(() => r2(hareketler.reduce((a, h) => a + Number(h.alacak), 0)), [hareketler]);
  const bakiye = r2(toplamBorc - toplamAlacak);
  const durum = durumMetni(bakiye);
  const liste = yeniOnce ? [...hareketler].reverse() : hareketler;

  return (
    <DashboardLayout>
      <div>
        <h1 style={{ fontSize: 28, fontWeight: "bold", margin: "0 0 16px" }}>Muhasebe</h1>
        <MuhasebeTabs />
        <Link href="/on-muhasebe/cariler" style={{ color: "#4f46e5", fontSize: 13, textDecoration: "none" }}>← Cari hesaplara dön</Link>
        <HataKutusu mesaj={hata} />

        {cari && (
          <>
            <div style={{ ...kart, padding: 20, margin: "12px 0 16px", display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
              <div>
                <h2 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>{cari.name}</h2>
                <div style={{ fontSize: 13, color: "#6b7280", marginTop: 4, lineHeight: 1.6 }}>
                  {TIP_ETIKET[cari.type] ?? cari.type}
                  {cari.phone ? ` · ${cari.phone}` : ""}{cari.email ? ` · ${cari.email}` : ""}
                  {cari.address ? <><br />{cari.address}</> : null}
                  {cari.company_name ? <><br /><strong style={{ color: "#374151" }}>{cari.company_name}</strong></> : null}
                  {(cari.tax_office || cari.tax_number) ? <><br />{[cari.tax_office && `V.D.: ${cari.tax_office}`, cari.tax_number && `Vergi No: ${cari.tax_number}`].filter(Boolean).join(" · ")}</> : null}
                  {cari.billing_address ? <><br />Fatura adresi: {cari.billing_address}</> : null}
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-start" }}>
                <Link href={`/on-muhasebe/tahsilatlar?yeni=1&cari=${cari.id}`} style={{ ...btnPrimary, background: "#059669", textDecoration: "none" }}>Tahsilat Al</Link>
                <Link href={`/on-muhasebe/odemeler?yeni=1&cari=${cari.id}`} style={{ ...btnPrimary, background: "#d97706", textDecoration: "none" }}>Ödeme Yap</Link>
                <button onClick={() => setEkstreAcik(true)} style={btnPrimary}>Ekstre Çıkar</button>
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12, marginBottom: 16 }}>
              <div style={{ ...kart, padding: 16 }}><div style={{ fontSize: 13, color: "#6b7280" }}>Toplam borç</div><div style={{ fontSize: 20, fontWeight: 800 }}>{paraFmt(toplamBorc)}</div></div>
              <div style={{ ...kart, padding: 16 }}><div style={{ fontSize: 13, color: "#6b7280" }}>Toplam alacak</div><div style={{ fontSize: 20, fontWeight: 800 }}>{paraFmt(toplamAlacak)}</div></div>
              <div style={{ ...kart, padding: 16, borderLeft: `4px solid ${DURUM_RENK[durum]}` }}>
                <div style={{ fontSize: 13, color: "#6b7280" }}>Bakiye</div>
                <div style={{ fontSize: 20, fontWeight: 800, color: DURUM_RENK[durum] }}>{paraFmt(Math.abs(bakiye))} <span style={{ fontSize: 13 }}>{durum}</span></div>
                <div style={{ fontSize: 11, color: "#9ca3af" }}>
                  {durum === "Borçlu" ? "Cari bize borçlu" : durum === "Alacaklı" ? "Biz cariye borçluyuz" : "Hesap kapalı"}
                </div>
              </div>
            </div>

            <div style={kart}>
              <div style={{ padding: "12px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid #eee" }}>
                <strong>Hareketler</strong>
                <button onClick={() => setYeniOnce((v) => !v)} style={{ ...btnGhost, padding: "6px 12px", fontSize: 12 }}>{yeniOnce ? "Eski → Yeni göster" : "Yeni → Eski göster"}</button>
              </div>
              <div className="table-scroll">
                <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 720 }}>
                  <thead>
                    <tr>
                      <th style={th}>Tarih</th><th style={th}>İşlem türü</th><th style={th}>Belge no</th><th style={th}>Açıklama</th>
                      <th style={thSag}>Borç</th><th style={thSag}>Alacak</th><th style={thSag}>Bakiye</th>
                    </tr>
                  </thead>
                  <tbody>
                    {yukleniyor && <BosListe mesaj="Yükleniyor…" colSpan={7} />}
                    {!yukleniyor && liste.length === 0 && <BosListe mesaj="Bu cariye ait hareket yok." colSpan={7} />}
                    {!yukleniyor && liste.map((h) => (
                      <tr key={`${h.kaynak_tablo}-${h.kaynak_id}-${h.sira_no}`}>
                        <td style={td}>{tarihFmt(h.tarih)}</td>
                        <td style={td}>{h.islem_turu}</td>
                        <td style={td}>
                          {h.kaynak_tablo === "satis" ? <Link href={`/stok/fis/${h.kaynak_id}`} style={{ color: "#4f46e5" }}>{h.belge_no}</Link> : h.belge_no ?? ""}
                        </td>
                        <td style={td}>{h.aciklama ?? ""}</td>
                        <td style={tdSag}>{Number(h.borc) > 0 ? paraFmt(h.borc) : ""}</td>
                        <td style={tdSag}>{Number(h.alacak) > 0 ? paraFmt(h.alacak) : ""}</td>
                        <td style={{ ...tdSag, fontWeight: 600 }}>{bakiyeKisa(h.bakiye)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p style={{ fontSize: 12, color: "#9ca3af", padding: "10px 16px", margin: 0 }}>
                B: Borçlu (cari bize borçlu) · A: Alacaklı (biz cariye borçluyuz). Bakiye her zaman hareketlerden hesaplanır.
              </p>
            </div>
          </>
        )}
      </div>
      {ekstreAcik && cari && <EkstreModal cariId={cari.id} cariAd={cari.name} onClose={() => setEkstreAcik(false)} />}
    </DashboardLayout>
  );
}
