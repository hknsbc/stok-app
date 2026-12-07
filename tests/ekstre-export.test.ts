import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: {} }));

import type { Ekstre, EkstreSatir } from "@/lib/ekstre";
import { excelOlustur, pdfOlustur } from "@/lib/ekstre-export";

const satir = (sira: number, tarih: string, islem: string, borc: number, alacak: number, bakiye: number, ek: Partial<EkstreSatir> = {}): EkstreSatir =>
  ({ sira, tarih, islem_turu: islem, belge_no: null, aciklama: null, borc, alacak, bakiye, ...ek });

const ornek: Ekstre = {
  firma: "Şişli Güneş Ticaret Ltd. Şti.",
  cari: { ad: "İbrahim Çağlar Öztürk", tip: "musteri", telefon: "0532 000 00 00", email: "ibrahim@ornek.com", adres: "Ğazi Mah. Üniversite Cd. No:5 Çankaya / Ankara",
    firmaAdi: "Öztürk Ticaret Ltd. Şti.", vergiDairesi: "Çankaya", vergiNo: "1234567890", faturaAdresi: "Işık Sk. No:3 Çankaya / Ankara" },
  bas: "2026-12-01", bit: "2026-12-31",
  satirlar: [
    satir(1, "2026-12-01", "Devir", 1500, 0, 1500, { aciklama: "Önceki dönemden devir" }),
    satir(2, "2026-12-02", "Satış", 1234.56, 0, 2734.56, { belge_no: "AB12CD34", aciklama: "Çay bardağı ×10, Şeker ×3" }),
    satir(3, "2026-12-03", "Tahsilat", 0, 2000, 734.56, { aciklama: "Havale/EFT · Ekim faturası" }),
    ...Array.from({ length: 60 }, (_, i) => satir(4 + i, "2026-12-10", "Satış", 10, 0, 744.56 + i * 10, { aciklama: `Kalem ${i + 1}` })),
  ],
};

beforeAll(() => {
  // Tarayıcıdaki fetch("/fonts/...") çağrısının Node karşılığı: public/fonts'tan oku
  vi.stubGlobal("fetch", async (url: string) => {
    const buf = readFileSync(path.join(process.cwd(), "public", url));
    return { ok: true, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
  });
});

describe("PDF", () => {
  it("geçerli bir PDF üretir, Roboto gömülür, birden çok sayfa olur", async () => {
    const doc = await pdfOlustur(ornek);
    const buf = Buffer.from(doc.output("arraybuffer"));
    expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(buf.length).toBeGreaterThan(20_000);
    expect(buf.toString("latin1")).toMatch(/Roboto/);
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(2);
    // Türkçe karakterler ve ₺ gömülü fontun ToUnicode tablosunda yer almalı (yoksa PDF'te bozuk görünür)
    const harita = new Set([...buf.toString("latin1").matchAll(/<([0-9a-f]{4})><([0-9a-f]{4})>/gi)].map((m) => parseInt(m[2], 16)));
    for (const ch of "şŞğĞıİöÖüÜçÇ₺×") expect(harita.has(ch.codePointAt(0)!), `${ch} PDF'e gömülmemiş`).toBe(true);
    // İnceleme için: EKSTRE_PDF_OUT=... npx vitest run tests/ekstre-export.test.ts
    if (process.env.EKSTRE_PDF_OUT) writeFileSync(process.env.EKSTRE_PDF_OUT, buf);
  });
});

describe("Excel", () => {
  it("başlık, devir satırı, sayısal hücreler ve toplamlar doğru", async () => {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await excelOlustur(ornek));
    const ws = wb.getWorksheet("Ekstre")!;

    expect(ws.getCell("A1").value).toBe("Şişli Güneş Ticaret Ltd. Şti.");
    expect(ws.getCell("A2").value).toBe("CARİ HESAP EKSTRESİ");
    expect(String(ws.getCell("A3").value)).toContain("İbrahim Çağlar Öztürk");
    expect(ws.getCell("A5").value).toBe("Dönem: 01.12.2026 – 31.12.2026");
    expect(ws.getCell("A7").value).toBe("Firma: Öztürk Ticaret Ltd. Şti. · V.D.: Çankaya  ·  Vergi No: 1234567890");
    expect(ws.getCell("A8").value).toBe("Fatura adresi: Işık Sk. No:3 Çankaya / Ankara");

    expect([1, 2, 3, 4, 5, 6, 7, 8].map((c) => ws.getRow(9).getCell(c).value)).toEqual(
      ["Tarih", "İşlem", "Belge No", "Açıklama", "Borç", "Alacak", "Bakiye", "Durum"]);

    // 10. satır: Devir (en üstte)
    expect(ws.getCell("B10").value).toBe("Devir");
    expect(ws.getCell("E10").value).toBe(1500);
    // 11. satır: tarih gerçek tarih, tutar sayı ve para biçimli
    expect(ws.getCell("A11").value).toEqual(new Date(Date.UTC(2026, 11, 2)));
    expect(ws.getCell("A11").numFmt).toBe("dd.mm.yyyy");
    expect(ws.getCell("E11").value).toBe(1234.56);
    expect(ws.getCell("E11").numFmt).toBe('#,##0.00 "₺"');
    expect(ws.getCell("G11").value).toBe(2734.56);
    expect(ws.getCell("H11").value).toBe("Borçlu");
    expect(ws.getCell("D11").value).toBe("Çay bardağı ×10, Şeker ×3");

    // Dönem toplamları: borç = 1234.56 + 600, alacak = 2000, son bakiye 1334.56 Borçlu (1500+1834.56-2000+... )
    const son = 10 + ornek.satirlar.length + 1;
    expect(ws.getCell(son, 6).value).toBe("Dönem toplam borç");
    expect(ws.getCell(son, 7).value).toBeCloseTo(1834.56, 2);
    expect(ws.getCell(son + 1, 7).value).toBe(2000);
    expect(ws.getCell(son + 2, 6).value).toBe("Dönem sonu bakiye");
    expect(String(ws.getCell(son + 2, 7).value)).toMatch(/Borçlu$/);
  });
});
