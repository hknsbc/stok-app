import { createElement, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/components/DashboardLayout", () => ({ default: ({ children }: { children: ReactNode }) => createElement("div", null, children) }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: ReactNode; href: string }) => createElement("a", { href }, children) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => undefined }) }));

import StokForm from "@/components/stok/StokForm";
import StokListesi from "@/components/stok/StokListesi";

describe("Stok ekranları (stok modu)", () => {
  it("liste: stok kartı sütunları (stok no, ad, kategori, adet, min., alış/satış, KDV)", () => {
    const html = renderToString(createElement(StokListesi));
    for (const baslik of ["Stok No", "Stok Adı", "Kategori", "Adet", "Min.", "Alış", "Satış", "KDV"]) expect(html).toContain(`>${baslik}<`);
    expect(html).toContain("Stok Kartı Tanımla");
    expect(html).toContain("Sadece kritik stok");
  });

  it("form: ilk çizimde yükleniyor durumu", () => {
    expect(renderToString(createElement(StokForm))).toContain("Yükleniyor");
  });
});
