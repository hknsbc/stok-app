"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { createPortal } from "react-dom";

export const COLOR = "#6366f1";

export const inputStyle: React.CSSProperties = {
  padding: 10, border: "1px solid #ccc", borderRadius: 6, fontSize: 14,
  width: "100%", boxSizing: "border-box", background: "white",
};
export const th: React.CSSProperties = { borderBottom: "1px solid #eee", padding: 12, textAlign: "left", fontSize: 13, color: "#555", fontWeight: 600, whiteSpace: "nowrap" };
export const td: React.CSSProperties = { padding: 12, fontSize: 13, borderBottom: "1px solid #f3f4f6" };
export const tdSag: React.CSSProperties = { ...td, textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };
export const thSag: React.CSSProperties = { ...th, textAlign: "right" };
export const btnPrimary: React.CSSProperties = { padding: "10px 20px", background: COLOR, color: "white", border: "none", borderRadius: 8, cursor: "pointer", fontWeight: 600 };
export const btnGhost: React.CSSProperties = { padding: "10px 20px", background: "#eee", color: "#111", border: "none", borderRadius: 8, cursor: "pointer" };
export const btnSmall = (bg: string): React.CSSProperties => ({ padding: "6px 12px", background: bg, color: "white", border: "none", borderRadius: 6, cursor: "pointer", fontSize: 12 });
export const kart: React.CSSProperties = { background: "white", borderRadius: 12, boxShadow: "0 1px 4px rgba(0,0,0,0.08)" };

export const TABS = [
  { href: "/on-muhasebe/cariler", label: "Cari Hesaplar" },
  { href: "/on-muhasebe/tahsilatlar", label: "Tahsilatlar" },
  { href: "/on-muhasebe/odemeler", label: "Ödemeler" },
  { href: "/on-muhasebe/giderler", label: "Giderler" },
  { href: "/on-muhasebe/kasa-banka", label: "Kasa & Banka" },
];

export function MuhasebeTabs() {
  const pathname = usePathname();
  return (
    <div style={{ display: "flex", gap: 6, marginBottom: 20, flexWrap: "wrap", borderBottom: "1px solid #e5e7eb" }}>
      {TABS.map((t) => {
        const aktif = pathname.startsWith(t.href);
        return (
          <Link key={t.href} href={t.href} style={{
            padding: "10px 16px", fontSize: 14, fontWeight: aktif ? 700 : 500, textDecoration: "none",
            color: aktif ? COLOR : "#555", borderBottom: `2px solid ${aktif ? COLOR : "transparent"}`, marginBottom: -1,
          }}>
            {t.label}
          </Link>
        );
      })}
    </div>
  );
}

export function Modal({ baslik, onClose, children, genislik = 560 }: {
  baslik: string; onClose: () => void; children: React.ReactNode; genislik?: number;
}) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  // Sayfa içindeki animasyonlu/kaydırılan kapsayıcılar fixed konumu bozup pencereyi kırpmasın: body'ye taşınır
  const pencere = (
    <div role="dialog" aria-modal="true" aria-label={baslik}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.5)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "4vh 16px", zIndex: 1000, overflowY: "auto", overscrollBehavior: "contain" }}>
      <div style={{ background: "white", borderRadius: 14, width: "100%", maxWidth: genislik, padding: 24, margin: "0 0 4vh", boxShadow: "0 20px 60px rgba(0,0,0,0.3)", boxSizing: "border-box" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h2 style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>{baslik}</h2>
          <button onClick={onClose} aria-label="Kapat" style={{ background: "none", border: "none", fontSize: 22, cursor: "pointer", color: "#666" }}>×</button>
        </div>
        {children}
      </div>
    </div>
  );
  return typeof document === "undefined" ? pencere : createPortal(pencere, document.body);
}

export function Alan({ etiket, children, genis }: { etiket: string; children: React.ReactNode; genis?: boolean }) {
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13, fontWeight: 600, color: "#444", gridColumn: genis ? "1 / -1" : undefined }}>
      {etiket}
      {children}
    </label>
  );
}

export function HataKutusu({ mesaj }: { mesaj: string | null }) {
  if (!mesaj) return null;
  return (
    <div role="alert" style={{ background: "#fef2f2", border: "1px solid #fecaca", color: "#b91c1c", padding: "10px 14px", borderRadius: 8, fontSize: 13, marginBottom: 12 }}>
      {mesaj}
    </div>
  );
}

export function OnayModal({ mesaj, onEvet, onHayir, mesgul }: { mesaj: string; onEvet: () => void; onHayir: () => void; mesgul?: boolean }) {
  return (
    <Modal baslik="Silme onayı" onClose={onHayir} genislik={420}>
      <p style={{ fontSize: 14, color: "#444", marginTop: 0 }}>{mesaj}</p>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button onClick={onHayir} style={btnGhost}>Vazgeç</button>
        <button onClick={onEvet} disabled={mesgul} style={{ ...btnPrimary, background: "#dc2626", opacity: mesgul ? 0.6 : 1 }}>
          {mesgul ? "Siliniyor…" : "Evet, sil"}
        </button>
      </div>
    </Modal>
  );
}

export function BosListe({ mesaj, colSpan }: { mesaj: string; colSpan: number }) {
  return (
    <tr>
      <td colSpan={colSpan}>
        <div style={{ textAlign: "center", padding: "44px 24px", color: "#9ca3af", fontSize: 14 }}>{mesaj}</div>
      </td>
    </tr>
  );
}
