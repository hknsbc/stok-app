import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: {} }));

import { bakiyeKisa, bakiyeMetni, dosyaAdi, durumMetni, ekstreHtml, ekstreOzet, faturaSatirlari, type Ekstre, type EkstreSatir } from "@/lib/ekstre";

// Spec senaryosu: müşteri — veresiye satış 1000, peşin satış 300 (+300 peşin tahsilat), kısmi tahsilat 400
const satir = (sira: number, tarih: string, islem: string, borc: number, alacak: number, bakiye: number, ek: Partial<EkstreSatir> = {}): EkstreSatir =>
  ({ sira, tarih, islem_turu: islem, belge_no: null, aciklama: null, borc, alacak, bakiye, ...ek });

const musteri: Ekstre = {
  firma: "Örnek Ticaret Ltd. Şti.",
  cari: { ad: "İbrahim Şahin & Oğulları <A.Ş.>", tip: "musteri", telefon: "0532 000 00 00", email: "i@ornek.com", adres: "Çankaya / Ankara",
    firmaAdi: "Şahin Gıda San. ve Tic. A.Ş.", vergiDairesi: "Çankaya", vergiNo: "1234567890", faturaAdresi: "Atatürk Bulvarı No:12 Çankaya / Ankara" },
  bas: "2026-12-01", bit: "2026-12-31",
  satirlar: [
    satir(1, "2026-12-01", "Devir", 0, 0, 0, { aciklama: "Önceki dönemden devir" }),
    satir(2, "2026-12-02", "Satış", 1000, 0, 1000, { belge_no: "AB12CD34" }),
    satir(3, "2026-12-03", "Satış", 300, 0, 1300),
    satir(4, "2026-12-03", "Peşin tahsilat", 0, 300, 1000),
    satir(5, "2026-12-05", "Tahsilat", 0, 400, 600),
  ],
};

describe("bakiye yönü ve durum", () => {
  it("Bakiye = Borç − Alacak; pozitif Borçlu, negatif Alacaklı, sıfır Kapalı", () => {
    expect(durumMetni(600)).toBe("Borçlu");
    expect(durumMetni(-1750)).toBe("Alacaklı");
    expect(durumMetni(0)).toBe("Kapalı");
    expect(durumMetni(0.004)).toBe("Kapalı"); // kuruş altı yuvarlama farkı hesabı açık göstermez
  });

  it("bakiye metni mutlak değer + ibare", () => {
    expect(bakiyeMetni(600)).toBe("600,00 ₺ Borçlu");
    expect(bakiyeMetni(-1750)).toBe("1.750,00 ₺ Alacaklı");
    expect(bakiyeMetni(0)).toBe("0,00 ₺ Kapalı");
    expect(bakiyeKisa(600)).toBe("600,00 ₺ B");
    expect(bakiyeKisa(-1750)).toBe("1.750,00 ₺ A");
    expect(bakiyeKisa(0)).toBe("0,00 ₺");
  });
});

describe("ekstre özeti", () => {
  it("müşteri senaryosu: toplam borç 1300, alacak 700, dönem sonu +600", () => {
    const o = ekstreOzet(musteri.satirlar);
    expect(o.toplamBorc).toBe(1300);
    expect(o.toplamAlacak).toBe(700);
    expect(o.devirBakiye).toBe(0);
    expect(o.sonBakiye).toBe(600);
    expect(o.hareketler).toHaveLength(4);
    // Devir + dönem borç − dönem alacak = dönem sonu
    expect(o.devirBakiye + o.toplamBorc - o.toplamAlacak).toBe(o.sonBakiye);
  });

  it("devirli dönemde bakiye tutarlıdır (tedarikçi, alacaklı)", () => {
    const satirlar = [
      satir(1, "2026-12-01", "Devir", 0, 1500, -1500),
      satir(2, "2026-12-04", "Alış", 0, 2000, -3500),
      satir(3, "2026-12-06", "Ödeme", 750, 0, -2750),
      satir(4, "2026-12-07", "Gider", 0, 500, -3250),
    ];
    const o = ekstreOzet(satirlar);
    expect(o.devirBakiye).toBe(-1500);
    expect(o.toplamBorc).toBe(750);
    expect(o.toplamAlacak).toBe(2500);
    expect(o.sonBakiye).toBe(-3250);
    expect(r(o.devirBakiye + o.toplamBorc - o.toplamAlacak)).toBe(o.sonBakiye);
    expect(durumMetni(o.sonBakiye)).toBe("Alacaklı");
  });

  it("hareketsiz dönemde yalnız devir satırı", () => {
    const o = ekstreOzet([satir(1, "2027-01-01", "Devir", 600, 0, 600)]);
    expect(o.devirBakiye).toBe(600);
    expect(o.hareketler).toHaveLength(0);
    expect(o.toplamBorc).toBe(0);
    expect(o.sonBakiye).toBe(600);
  });

  it("boş liste güvenli", () => {
    const o = ekstreOzet([]);
    expect(o.sonBakiye).toBe(0);
    expect(o.devir).toBeNull();
  });

  it("kayan nokta birikmez (0,1 × 3)", () => {
    const o = ekstreOzet([satir(1, "2026-12-01", "Satış", 0.1, 0, 0.1), satir(2, "2026-12-01", "Satış", 0.2, 0, 0.3)]);
    expect(o.toplamBorc).toBe(0.3);
  });
});

const r = (n: number) => Math.round(n * 100) / 100;

describe("yazdırma HTML'i", () => {
  const html = ekstreHtml(musteri, "07.12.2026 10:00");

  it("Türkçe karakterleri ve para/tarih biçimini korur", () => {
    expect(html).toContain('<html lang="tr">');
    expect(html).toContain('<meta charset="utf-8">');
    expect(html).toContain("CARİ HESAP EKSTRESİ");
    expect(html).toContain("Örnek Ticaret Ltd. Şti.");
    expect(html).toContain("Çankaya / Ankara");
    expect(html).toContain("02.12.2026");
    expect(html).toContain("1.000,00 ₺");
  });

  it("devir satırı en üstte, dönem toplamları ve dönem sonu ibaresi var", () => {
    expect(html.indexOf("Devir")).toBeLessThan(html.indexOf("Satış"));
    expect(html).toContain("Dönem toplam borç");
    expect(html).toContain("1.300,00 ₺");
    expect(html).toContain("Dönem toplam alacak");
    expect(html).toContain("700,00 ₺");
    expect(html).toContain("Dönem sonu bakiye");
    expect(html).toContain("600,00 ₺ Borçlu");
  });

  it("firma adı, vergi dairesi/no ve fatura adresi başlıkta yer alır", () => {
    expect(html).toContain("Firma: Şahin Gıda San. ve Tic. A.Ş.");
    expect(html).toContain("V.D.: Çankaya");
    expect(html).toContain("Vergi No: 1234567890");
    expect(html).toContain("Fatura adresi: Atatürk Bulvarı No:12 Çankaya / Ankara");
  });

  it("fatura bilgisi olmayan carinin ekstresinde boş satır çıkmaz", () => {
    const bos = { ...musteri, cari: { ad: "Basit", tip: "musteri" } };
    expect(faturaSatirlari(bos.cari)).toEqual([]);
    expect(ekstreHtml(bos, "x")).not.toContain("Vergi No");
    expect(faturaSatirlari({ ad: "A", tip: "musteri", vergiNo: "1234567890" })).toEqual(["Vergi No: 1234567890"]);
  });

  it("cari adındaki HTML özel karakterleri kaçırılır", () => {
    expect(html).toContain("İbrahim Şahin &amp; Oğulları &lt;A.Ş.&gt;");
    expect(html).not.toContain("<A.Ş.>");
  });
});

describe("dosya adı", () => {
  it("Türkçe karakterleri ASCII'ye çevirir", () => {
    expect(dosyaAdi(musteri, "pdf")).toBe("Ekstre_Ibrahim_Sahin_Ogullari_A_S_2026-12-01_2026-12-31.pdf");
    expect(dosyaAdi({ ...musteri, cari: { ...musteri.cari, ad: "ğüşıöçĞÜŞİÖÇ" } }, "xlsx")).toBe("Ekstre_gusiocGUSIOC_2026-12-01_2026-12-31.xlsx");
  });
});
