import { createElement, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/components/DashboardLayout", () => ({ default: ({ children }: { children: ReactNode }) => createElement("div", null, children) }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: ReactNode; href: string }) => createElement("a", { href }, children) }));

import FaturaSayfasi from "@/components/muhasebe/FaturaSayfasi";

describe("FaturaSayfasi (ilk çizim)", () => {
  it("alış faturaları: başlık, filtreler ve sütunlar", () => {
    const html = renderToString(createElement(FaturaSayfasi, { tur: "alis" }));
    expect(html).toContain("Alış Faturaları");
    expect(html).toContain("Yeni Alış Faturası");
    expect(html).toContain("Tedarikçi");
    expect(html).toContain("Fatura no");
    expect(html).toContain("Kalemler");
    expect(html).not.toContain("Ödeme</th>"); // ödeme sütunu yalnız satışta
  });

  it("satış faturaları: başlık ve ödeme sütunu", () => {
    const html = renderToString(createElement(FaturaSayfasi, { tur: "satis" }));
    expect(html).toContain("Satış Faturaları");
    expect(html).toContain("Yeni Satış Faturası");
    expect(html).toContain("Müşteri");
    expect(html).toContain("Ödeme");
  });
});
