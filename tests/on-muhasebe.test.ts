import { describe, expect, it, vi } from "vitest";

// supabase istemcisi import anında ortam değişkeni ister; bu testler yalnızca saf fonksiyonları sınar.
vi.mock("@/lib/supabase", () => ({ supabase: {} }));

import { cekMi, hataMesaji, paraFmt, parseTutar, r2, tarihFmt, yerelTarih, yontemLabel } from "@/lib/on-muhasebe";

describe("para ve tarih biçimi", () => {
  it("para: 1.234,56 ₺", () => {
    expect(paraFmt(1234.56)).toBe("1.234,56 ₺");
    expect(paraFmt(0)).toBe("0,00 ₺");
    expect(paraFmt("1000")).toBe("1.000,00 ₺");
    expect(paraFmt(1234567.8)).toBe("1.234.567,80 ₺");
    expect(paraFmt(null)).toBe("0,00 ₺");
  });

  it("tarih: GG.AA.YYYY (saat dilimi kaymaz)", () => {
    expect(tarihFmt("2026-12-07")).toBe("07.12.2026");
    expect(tarihFmt("2026-01-01T00:00:00+00:00")).toBe("01.01.2026");
    expect(tarihFmt(null)).toBe("");
  });

  it("yerelTarih yerel gün döndürür", () => {
    expect(yerelTarih(new Date(2026, 0, 5))).toBe("2026-01-05");
  });

  it("r2 kuruş yuvarlar", () => {
    expect(r2(0.1 + 0.2)).toBe(0.3);
    expect(r2(1.005)).toBe(1.01);
    expect(r2(-1750.004)).toBe(-1750);
  });
});

describe("tutar girişi", () => {
  it("Türkçe ve düz biçimleri okur", () => {
    expect(parseTutar("1.234,56")).toBe(1234.56);
    expect(parseTutar("1234,5")).toBe(1234.5);
    expect(parseTutar("1234.56")).toBe(1234.56);
    expect(parseTutar("500")).toBe(500);
    expect(parseTutar(" 12,00 ₺ ")).toBe(12);
  });

  it("geçersiz girişte NaN verir (kayıt engellenir)", () => {
    for (const s of ["", "abc", "-5", "1,234,56", "12,345", "1e5"]) expect(parseTutar(s)).toBeNaN();
  });

  it("sıfır parse edilir ama > 0 kontrolünü geçemez", () => {
    expect(parseTutar("0")).toBe(0);
    expect(parseTutar("0,00") > 0).toBe(false);
  });
});

describe("yardımcılar", () => {
  it("ödeme yöntemi etiketleri ve çek/senet ayrımı", () => {
    expect(yontemLabel("havale_eft")).toBe("Havale/EFT");
    expect(yontemLabel("kredi_karti")).toBe("Kredi kartı");
    expect(yontemLabel(null)).toBe("—");
    expect(cekMi("cek")).toBe(true);
    expect(cekMi("senet")).toBe(true);
    expect(cekMi("nakit")).toBe(false);
  });

  it("veritabanı hataları Türkçe mesaja çevrilir", () => {
    expect(hataMesaji({ code: "23503" })).toMatch(/bağlı/);
    expect(hataMesaji({ code: "23514" })).toMatch(/geçersiz/i);
    expect(hataMesaji({ code: "42501" })).toMatch(/yetkiniz/);
    expect(hataMesaji({ message: "new row violates row-level security policy" })).toMatch(/yetkiniz/);
    expect(hataMesaji({ message: "özel" })).toBe("özel");
  });
});
