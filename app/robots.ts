import type { MetadataRoute } from "next";

// Panel ve API sayfaları arama motorlarına kapalı; yalnızca tanıtım ve yasal sayfalar açık.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/admin", "/ayarlar", "/dashboard", "/stok/", "/on-muhasebe/", "/satislar", "/alislar", "/cari", "/raporlar"] }],
    sitemap: "https://www.stokpanel.net/sitemap.xml",
  };
}
