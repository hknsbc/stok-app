// Cari hesap ekstresi: saf (tarayıcı/DB'den bağımsız) hesap ve biçim fonksiyonları.
import { paraFmt, r2, tarihFmt } from "@/lib/on-muhasebe";

export type EkstreSatir = {
  sira: number;
  tarih: string;
  islem_turu: string;
  belge_no: string | null;
  aciklama: string | null;
  borc: number;
  alacak: number;
  bakiye: number;
};

export type EkstreCari = {
  ad: string;
  tip: string;
  telefon?: string | null;
  email?: string | null;
  adres?: string | null;
  firmaAdi?: string | null;
  vergiDairesi?: string | null;
  vergiNo?: string | null;
  faturaAdresi?: string | null;
};

// Ekstre başlığındaki fatura bilgisi satırları (boş olanlar atlanır)
export function faturaSatirlari(c: EkstreCari): string[] {
  const vergi = [c.vergiDairesi && `V.D.: ${c.vergiDairesi}`, c.vergiNo && `Vergi No: ${c.vergiNo}`].filter(Boolean).join("  ·  ");
  return [
    c.firmaAdi ? `Firma: ${c.firmaAdi}` : "",
    vergi,
    c.faturaAdresi ? `Fatura adresi: ${c.faturaAdresi}` : "",
  ].filter(Boolean);
}

export type Ekstre = {
  firma: string;
  cari: EkstreCari;
  bas: string; // YYYY-MM-DD
  bit: string;
  satirlar: EkstreSatir[]; // ilk satır "Devir" olabilir
};

export const TIP_ETIKET: Record<string, string> = { musteri: "Müşteri", tedarikci: "Tedarikçi", her_ikisi: "Müşteri / Tedarikçi" };

// Bakiye = Borç − Alacak. Pozitif → Borçlu (bizim alacağımız), negatif → Alacaklı (bizim borcumuz).
export function durumMetni(bakiye: number): "Borçlu" | "Alacaklı" | "Kapalı" {
  const b = r2(bakiye);
  return b > 0 ? "Borçlu" : b < 0 ? "Alacaklı" : "Kapalı";
}

// "1.234,56 ₺ Borçlu"
export function bakiyeMetni(bakiye: number): string {
  const b = r2(bakiye);
  return `${paraFmt(Math.abs(b))} ${durumMetni(b)}`;
}

// Satır içi kısa gösterim: "1.234,56 ₺ B" / "A"
export function bakiyeKisa(bakiye: number): string {
  const b = r2(bakiye);
  return `${paraFmt(Math.abs(b))}${b > 0 ? " B" : b < 0 ? " A" : ""}`;
}

export function ekstreOzet(satirlar: EkstreSatir[]) {
  const devir = satirlar.find((s) => s.islem_turu === "Devir") ?? null;
  const hareketler = satirlar.filter((s) => s.islem_turu !== "Devir");
  const toplamBorc = r2(hareketler.reduce((a, s) => a + Number(s.borc), 0));
  const toplamAlacak = r2(hareketler.reduce((a, s) => a + Number(s.alacak), 0));
  const devirBakiye = devir ? r2(Number(devir.borc) - Number(devir.alacak)) : 0;
  const sonBakiye = satirlar.length ? r2(Number(satirlar[satirlar.length - 1].bakiye)) : 0;
  return { devir, devirBakiye, hareketler, toplamBorc, toplamAlacak, sonBakiye };
}

export function dosyaAdi(e: Ekstre, uzanti: string): string {
  const ascii = e.cari.ad
    .replace(/ı/g, "i").replace(/İ/g, "I").replace(/ş/g, "s").replace(/Ş/g, "S").replace(/ğ/g, "g").replace(/Ğ/g, "G")
    .replace(/ü/g, "u").replace(/Ü/g, "U").replace(/ö/g, "o").replace(/Ö/g, "O").replace(/ç/g, "c").replace(/Ç/g, "C")
    .replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  return `Ekstre_${ascii || "cari"}_${e.bas}_${e.bit}.${uzanti}`;
}

const esc = (s: string | null | undefined) =>
  (s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Yazdırma için bağımsız HTML belgesi
export function ekstreHtml(e: Ekstre, olusturma: string): string {
  const o = ekstreOzet(e.satirlar);
  const satir = (s: EkstreSatir) => `
    <tr${s.islem_turu === "Devir" ? ' class="devir"' : ""}>
      <td>${tarihFmt(s.tarih)}</td><td>${esc(s.islem_turu)}</td><td>${esc(s.belge_no)}</td><td>${esc(s.aciklama)}</td>
      <td class="s">${Number(s.borc) > 0 ? paraFmt(s.borc) : ""}</td>
      <td class="s">${Number(s.alacak) > 0 ? paraFmt(s.alacak) : ""}</td>
      <td class="s">${bakiyeKisa(s.bakiye)}</td>
    </tr>`;
  return `<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><title>${esc(dosyaAdi(e, "").replace(/\.$/, ""))}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body { font-family: Roboto, "Segoe UI", Arial, sans-serif; font-size: 11px; color: #111; margin: 0; }
  .ust { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 10px; }
  .firma { font-size: 18px; font-weight: 700; }
  .baslik { font-size: 14px; font-weight: 700; text-align: right; }
  .kutu { border: 1px solid #ccc; border-radius: 4px; padding: 8px 10px; margin-bottom: 10px; line-height: 1.55; }
  table { width: 100%; border-collapse: collapse; }
  th { background: #312e81; color: #fff; text-align: left; padding: 5px 6px; font-size: 10.5px; }
  td { padding: 4px 6px; border-bottom: 1px solid #e5e7eb; vertical-align: top; }
  th.s, td.s { text-align: right; white-space: nowrap; }
  tr.devir td { background: #f3f4f6; font-weight: 700; }
  thead { display: table-header-group; } tr { page-break-inside: avoid; }
  .ozet { width: 300px; margin: 12px 0 0 auto; }
  .ozet td { border-bottom: 1px solid #e5e7eb; padding: 4px 6px; }
  .ozet tr.son td { font-weight: 700; border-top: 2px solid #111; }
  .not { margin-top: 8px; color: #666; font-size: 10px; }
</style></head><body>
<div class="ust"><div class="firma">${esc(e.firma)}</div><div class="baslik">CARİ HESAP EKSTRESİ<div style="font-weight:400;font-size:10px;color:#555">Düzenleme: ${esc(olusturma)}</div></div></div>
<div class="kutu">
  <strong>${esc(e.cari.ad)}</strong> · ${esc(TIP_ETIKET[e.cari.tip] ?? e.cari.tip)}<br>
  ${e.cari.telefon ? `Tel: ${esc(e.cari.telefon)} ` : ""}${e.cari.email ? `· E-posta: ${esc(e.cari.email)}` : ""}${e.cari.adres ? `<br>Adres: ${esc(e.cari.adres)}` : ""}
  ${faturaSatirlari(e.cari).map((l) => `<br>${esc(l)}`).join("")}
  <br>Dönem: ${tarihFmt(e.bas)} – ${tarihFmt(e.bit)}
</div>
<table>
  <thead><tr><th>Tarih</th><th>İşlem</th><th>Belge No</th><th>Açıklama</th><th class="s">Borç</th><th class="s">Alacak</th><th class="s">Bakiye</th></tr></thead>
  <tbody>${e.satirlar.map(satir).join("")}</tbody>
</table>
<table class="ozet">
  <tr><td>Devir bakiyesi</td><td class="s">${bakiyeMetni(o.devirBakiye)}</td></tr>
  <tr><td>Dönem toplam borç</td><td class="s">${paraFmt(o.toplamBorc)}</td></tr>
  <tr><td>Dönem toplam alacak</td><td class="s">${paraFmt(o.toplamAlacak)}</td></tr>
  <tr class="son"><td>Dönem sonu bakiye</td><td class="s">${bakiyeMetni(o.sonBakiye)}</td></tr>
</table>
<p class="not">B: Borçlu (bizim alacağımız) · A: Alacaklı (bizim borcumuz). Bakiye = Borç − Alacak.</p>
</body></html>`;
}
