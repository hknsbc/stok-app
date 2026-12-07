"use client";
import { useEffect, useState } from "react";
import { Alan, HataKutusu, Modal, btnGhost, btnPrimary, inputStyle, td, tdSag, th, thSag } from "@/components/muhasebe/ui";
import { bakiyeKisa, bakiyeMetni, ekstreOzet, type Ekstre } from "@/lib/ekstre";
import { ekstreGetir } from "@/lib/ekstre-data";
import { excelIndir, pdfIndir, yazdir } from "@/lib/ekstre-export";
import { bugun, paraFmt, tarihFmt } from "@/lib/on-muhasebe";

export default function EkstreModal({ cariId, cariAd, onClose }: { cariId: string; cariAd: string; onClose: () => void }) {
  const [bas, setBas] = useState(`${new Date().getFullYear()}-01-01`);
  const [bit, setBit] = useState(bugun());
  const [ekstre, setEkstre] = useState<Ekstre | null>(null);
  const [yukleniyor, setYukleniyor] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const [islem, setIslem] = useState<"pdf" | "excel" | null>(null);

  useEffect(() => {
    if (!bas || !bit) return;
    if (bas > bit) { Promise.resolve().then(() => { setHata("Başlangıç tarihi bitişten sonra olamaz."); setEkstre(null); }); return; }
    let iptal = false;
    Promise.resolve().then(async () => {
      setYukleniyor(true);
      setHata(null);
      const { ekstre: e, hata: h } = await ekstreGetir(cariId, bas, bit);
      if (iptal) return;
      setYukleniyor(false);
      if (h) { setHata(h); setEkstre(null); } else setEkstre(e);
    });
    return () => { iptal = true; };
  }, [cariId, bas, bit]);

  const calistir = async (tur: "pdf" | "excel") => {
    if (!ekstre) return;
    setIslem(tur);
    setHata(null);
    try {
      if (tur === "pdf") await pdfIndir(ekstre); else await excelIndir(ekstre);
    } catch (e) {
      setHata(`Dosya oluşturulamadı: ${e instanceof Error ? e.message : "bilinmeyen hata"}`);
    }
    setIslem(null);
  };

  const o = ekstre ? ekstreOzet(ekstre.satirlar) : null;
  const hazir = !!ekstre && !yukleniyor;

  return (
    <Modal baslik={`Cari Hesap Ekstresi — ${cariAd}`} onClose={onClose} genislik={900}>
      <div style={{ display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap", marginBottom: 14 }}>
        <div style={{ width: 170 }}><Alan etiket="Başlangıç"><input type="date" value={bas} onChange={(e) => setBas(e.target.value)} style={inputStyle} /></Alan></div>
        <div style={{ width: 170 }}><Alan etiket="Bitiş"><input type="date" value={bit} onChange={(e) => setBit(e.target.value)} style={inputStyle} /></Alan></div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginLeft: "auto" }}>
          <button onClick={() => calistir("pdf")} disabled={!hazir || islem !== null} style={{ ...btnPrimary, opacity: hazir && !islem ? 1 : 0.5 }}>
            {islem === "pdf" ? "Hazırlanıyor…" : "PDF İndir"}
          </button>
          <button onClick={() => calistir("excel")} disabled={!hazir || islem !== null} style={{ ...btnPrimary, background: "#059669", opacity: hazir && !islem ? 1 : 0.5 }}>
            {islem === "excel" ? "Hazırlanıyor…" : "Excel İndir"}
          </button>
          <button onClick={() => ekstre && yazdir(ekstre)} disabled={!hazir} style={{ ...btnGhost, opacity: hazir ? 1 : 0.5 }}>Yazdır</button>
        </div>
      </div>

      <HataKutusu mesaj={hata} />

      {yukleniyor && <p style={{ color: "#6b7280", fontSize: 14 }}>Ekstre hazırlanıyor…</p>}

      {ekstre && o && !yukleniyor && (
        <>
          <div style={{ fontSize: 13, color: "#374151", marginBottom: 10 }}>
            <strong>{ekstre.firma}</strong> · Dönem: {tarihFmt(ekstre.bas)} – {tarihFmt(ekstre.bit)}
          </div>
          <div className="table-scroll" style={{ border: "1px solid #e5e7eb", borderRadius: 8, maxHeight: "50vh", overflowY: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 680 }}>
              <thead style={{ position: "sticky", top: 0, background: "white" }}>
                <tr>
                  <th style={th}>Tarih</th><th style={th}>İşlem</th><th style={th}>Belge No</th><th style={th}>Açıklama</th>
                  <th style={thSag}>Borç</th><th style={thSag}>Alacak</th><th style={thSag}>Bakiye</th>
                </tr>
              </thead>
              <tbody>
                {ekstre.satirlar.map((s) => (
                  <tr key={s.sira} style={s.islem_turu === "Devir" ? { background: "#f3f4f6", fontWeight: 700 } : undefined}>
                    <td style={td}>{tarihFmt(s.tarih)}</td><td style={td}>{s.islem_turu}</td><td style={td}>{s.belge_no ?? ""}</td><td style={td}>{s.aciklama ?? ""}</td>
                    <td style={tdSag}>{Number(s.borc) > 0 ? paraFmt(s.borc) : ""}</td>
                    <td style={tdSag}>{Number(s.alacak) > 0 ? paraFmt(s.alacak) : ""}</td>
                    <td style={{ ...tdSag, fontWeight: 600 }}>{bakiyeKisa(s.bakiye)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: 14, marginLeft: "auto", maxWidth: 340, fontSize: 14 }}>
            {[
              ["Devir bakiyesi", bakiyeMetni(o.devirBakiye)],
              ["Dönem toplam borç", paraFmt(o.toplamBorc)],
              ["Dönem toplam alacak", paraFmt(o.toplamAlacak)],
            ].map(([k, v]) => (
              <div key={k} style={{ display: "flex", justifyContent: "space-between", padding: "4px 0", borderBottom: "1px solid #f3f4f6" }}><span>{k}</span><span>{v}</span></div>
            ))}
            <div style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", fontWeight: 800, borderTop: "2px solid #111" }}>
              <span>Dönem sonu bakiye</span><span>{bakiyeMetni(o.sonBakiye)}</span>
            </div>
          </div>
        </>
      )}
    </Modal>
  );
}
