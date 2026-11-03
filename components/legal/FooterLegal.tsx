import Link from "next/link";

export const LEGAL_LINKS = [
  { href: "/hakkimizda", label: "Hakkımızda" },
  { href: "/teslimat-ve-iade", label: "Teslimat ve İade Şartları" },
  { href: "/mesafeli-satis-sozlesmesi", label: "Mesafeli Satış Sözleşmesi" },
  { href: "/privacy", label: "Gizlilik Politikası" },
  { href: "/terms", label: "Kullanım Şartları" },
  { href: "/aydinlatma-metni", label: "KVKK Aydınlatma Metni" },
];

interface FooterLegalProps {
  color?: string;
  background?: string;
  borderColor?: string;
}

// Yasal linkler + güvenli ödeme rozetleri (iyzico başvurusu için footer'da görünür olmalı).
export default function FooterLegal({
  color = "rgba(255,255,255,0.55)",
  background = "transparent",
  borderColor = "rgba(255,255,255,0.08)",
}: FooterLegalProps) {
  return (
    <div style={{ background, borderTop: `1px solid ${borderColor}`, padding: "20px 0 4px", marginTop: 8 }}>
      <nav aria-label="Yasal" style={{ display: "flex", flexWrap: "wrap", gap: "8px 18px", marginBottom: 18 }}>
        {LEGAL_LINKS.map((l) => (
          <Link key={l.href} href={l.href} style={{ fontSize: 12, color, textDecoration: "none" }}>
            {l.label}
          </Link>
        ))}
      </nav>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color, marginRight: 4 }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
          256-bit SSL ile güvenli ödeme
        </span>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/payment/visa.svg" alt="Visa" height={26} style={{ height: 26, width: "auto", borderRadius: 4 }} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/payment/mastercard.svg" alt="Mastercard" height={26} style={{ height: 26, width: "auto", borderRadius: 4 }} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/payment/troy.svg" alt="Troy" height={26} style={{ height: 26, width: "auto", borderRadius: 4 }} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/payment/iyzico.svg" alt="iyzico ile Öde" height={26} style={{ height: 26, width: "auto", borderRadius: 4 }} />
      </div>
    </div>
  );
}
