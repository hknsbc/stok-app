import { describe, expect, it } from "vitest";
import { toplamlariHesapla, ucNoktayiDogrula } from "@/lib/einvoice";

describe("e-fatura uç nokta doğrulama (SSRF)", () => {
  it.each([
    "http://example.com/api", "https://localhost/x", "https://127.0.0.1/x", "https://10.0.0.5/x", "https://192.168.1.1/x",
    "https://169.254.169.254/latest/meta-data", "https://[::1]/x", "https://user:pw@example.com/x", "not a url",
  ])("reddeder: %s", async (u) => {
    expect((await ucNoktayiDogrula(u)).ok).toBe(false);
  });

  it("genel IP'ye https'i kabul eder", async () => {
    expect((await ucNoktayiDogrula("https://8.8.8.8/orders")).ok).toBe(true);
  });
});

describe("toplamlariHesapla", () => {
  it("matrah, KDV ve genel toplam", () => {
    const t = toplamlariHesapla([
      { name: "A", stockNo: null, unit: "adet", quantity: 2, unitPrice: 10.5, vatRate: 20, vatAmount: 4.2, lineTotal: 25.2 },
      { name: "B", stockNo: null, unit: "adet", quantity: 1, unitPrice: 100, vatRate: 10, vatAmount: 10, lineTotal: 110 },
    ]);
    expect(t).toEqual({ net: 121, vat: 14.2, gross: 135.2 });
  });
});
