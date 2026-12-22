import type { Metadata } from "next";
import "./globals.css";
import { LangProvider } from "@/lib/LangContext";
import { ModeProvider } from "@/lib/ModeContext";
import { getMode } from "@/lib/getMode";
import { themes } from "@/lib/theme";

export async function generateMetadata(): Promise<Metadata> {
  const mode = await getMode();
  const theme = themes[mode];
  const icons = { icon: { url: `/icons/${mode}.svg`, type: "image/svg+xml" } };
  if (mode !== "stok") return { title: theme.appTitle, description: theme.appTitle, icons };
  const title = "StokPanel | Stok, Satış, Cari ve Muhasebe ERP";
  const description = "StokPanel: stok kartı, çoklu depo ve şube, satış siparişi, alış faturası, cari hesap, tahsilat, ödeme, kasa & banka ve siparişten e-fatura. 14 gün ücretsiz deneyin.";
  return {
    metadataBase: new URL("https://www.stokpanel.net"),
    title, description, icons,
    keywords: ["stok programı", "ön muhasebe programı", "cari hesap takip", "depo yönetimi", "bulut ERP", "e-fatura", "stok takip programı", "satış siparişi"],
    alternates: { canonical: "/" },
    openGraph: { type: "website", locale: "tr_TR", url: "/", siteName: "StokPanel", title, description },
    twitter: { card: "summary", title, description },
  };
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const mode = await getMode();
  const theme = themes[mode];

  return (
    <html lang="tr">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
        {/* Inject theme CSS variables so any inline-style component can reference them */}
        <style>{`
          :root {
            --color-primary: ${theme.primary};
            --color-secondary: ${theme.secondary};
            --color-accent: ${theme.accent};
            --color-sidebar: ${theme.sidebar};
            --color-sidebar-text: ${theme.sidebarText};
          }
        `}</style>
      </head>
      <body>
        {mode === "stok" && (
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: JSON.stringify({
              "@context": "https://schema.org", "@type": "SoftwareApplication", name: "StokPanel", url: "https://www.stokpanel.net",
              applicationCategory: "BusinessApplication", operatingSystem: "Web", inLanguage: "tr",
              description: "Stok, depo ve şube, satış siparişi, alış faturası, cari hesap ve ön muhasebe için bulut tabanlı ERP yazılımı.",
            }) }}
          />
        )}
        <ModeProvider mode={mode}>
          <LangProvider>{children}</LangProvider>
        </ModeProvider>
      </body>
    </html>
  );
}
