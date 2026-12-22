import type { MetadataRoute } from "next";

const BASE = "https://www.stokpanel.net";

export default function sitemap(): MetadataRoute.Sitemap {
  const yollar = ["/", "/login", "/abonelik", "/hakkimizda", "/privacy", "/terms", "/aydinlatma-metni", "/mesafeli-satis-sozlesmesi", "/teslimat-ve-iade"];
  return yollar.map((p) => ({ url: `${BASE}${p}`, changeFrequency: p === "/" ? "weekly" : "monthly", priority: p === "/" ? 1 : 0.5 }));
}
