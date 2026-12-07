// Tarayıcıda çalışır: PDF / Excel indirme ve yazdırma.
import { bakiyeKisa, bakiyeMetni, dosyaAdi, ekstreHtml, ekstreOzet, faturaSatirlari, TIP_ETIKET, type Ekstre } from "@/lib/ekstre";
import { paraFmt, tarihFmt } from "@/lib/on-muhasebe";

const bugunMetni = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

function indir(blob: Blob, ad: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = ad;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ── PDF ────────────────────────────────────────────────────────────────────
// Türkçe karakter (ş, ğ, ı, İ, ₺) için standart PDF fontları yetmez; Roboto TTF gömülür.
async function fontBase64(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Font yüklenemedi: ${url}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export async function pdfOlustur(e: Ekstre): Promise<import("jspdf").jsPDF> {
  const [{ jsPDF }, { default: autoTable }, reg, bold] = await Promise.all([
    import("jspdf"), import("jspdf-autotable"),
    fontBase64("/fonts/Roboto-Regular.ttf"), fontBase64("/fonts/Roboto-Bold.ttf"),
  ]);
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  doc.addFileToVFS("Roboto-Regular.ttf", reg);
  doc.addFont("Roboto-Regular.ttf", "Roboto", "normal");
  doc.addFileToVFS("Roboto-Bold.ttf", bold);
  doc.addFont("Roboto-Bold.ttf", "Roboto", "bold");

  const o = ekstreOzet(e.satirlar);
  const M = 14;
  const W = doc.internal.pageSize.getWidth();

  // Üst bilgi: firma + başlık
  doc.setFont("Roboto", "bold").setFontSize(16).setTextColor(17);
  doc.text(e.firma || "—", M, 18);
  doc.setFontSize(12).text("CARİ HESAP EKSTRESİ", W - M, 18, { align: "right" });
  doc.setFont("Roboto", "normal").setFontSize(8).setTextColor(100);
  doc.text(`Düzenleme: ${bugunMetni()}`, W - M, 23, { align: "right" });

  // Cari bilgileri (fatura bilgileri varsa kutu büyür)
  const satirlar = [
    `${TIP_ETIKET[e.cari.tip] ?? e.cari.tip}${e.cari.telefon ? `  ·  Tel: ${e.cari.telefon}` : ""}${e.cari.email ? `  ·  ${e.cari.email}` : ""}`,
    e.cari.adres ? `Adres: ${e.cari.adres}` : "",
    ...faturaSatirlari(e.cari),
    `Dönem: ${tarihFmt(e.bas)} – ${tarihFmt(e.bit)}`,
  ].filter(Boolean);
  const kutuYuksekligi = 9 + satirlar.length * 4.6;
  doc.setDrawColor(200).roundedRect(M, 27, W - 2 * M, kutuYuksekligi, 1.5, 1.5);
  doc.setTextColor(17).setFont("Roboto", "bold").setFontSize(10);
  doc.text(e.cari.ad, M + 3, 33);
  doc.setFont("Roboto", "normal").setFontSize(8.5).setTextColor(60);
  satirlar.forEach((t, i) => doc.text(doc.splitTextToSize(t, W - 2 * M - 6)[0], M + 3, 38.5 + i * 4.6));

  autoTable(doc, {
    startY: 27 + kutuYuksekligi + 5,
    margin: { left: M, right: M, bottom: 16 },
    head: [["Tarih", "İşlem", "Belge No", "Açıklama", "Borç", "Alacak", "Bakiye"]],
    body: e.satirlar.map((s) => [
      tarihFmt(s.tarih), s.islem_turu, s.belge_no ?? "", s.aciklama ?? "",
      Number(s.borc) > 0 ? paraFmt(s.borc) : "", Number(s.alacak) > 0 ? paraFmt(s.alacak) : "", bakiyeKisa(s.bakiye),
    ]),
    styles: { font: "Roboto", fontSize: 8, cellPadding: 1.8, textColor: 20, overflow: "linebreak" },
    headStyles: { fillColor: [49, 46, 129], textColor: 255, fontStyle: "bold" },
    alternateRowStyles: { fillColor: [249, 250, 251] },
    columnStyles: {
      0: { cellWidth: 20 }, 1: { cellWidth: 22 }, 2: { cellWidth: 20 }, 3: { cellWidth: "auto" },
      4: { cellWidth: 24, halign: "right" }, 5: { cellWidth: 24, halign: "right" }, 6: { cellWidth: 28, halign: "right" },
    },
    didParseCell: (d) => {
      if (d.section === "head" && d.column.index >= 4) d.cell.styles.halign = "right";
      if (d.section === "body" && e.satirlar[d.row.index]?.islem_turu === "Devir") {
        d.cell.styles.fontStyle = "bold";
        d.cell.styles.fillColor = [229, 231, 235];
      }
    },
  });

  // Dönem toplamları ve dönem sonu bakiyesi
  const docEx = doc as unknown as { lastAutoTable?: { finalY: number } };
  autoTable(doc, {
    startY: (docEx.lastAutoTable?.finalY ?? 60) + 6,
    margin: { left: W - M - 96, right: M },
    tableWidth: 96,
    theme: "plain",
    body: [
      ["Devir bakiyesi", bakiyeMetni(o.devirBakiye)],
      ["Dönem toplam borç", paraFmt(o.toplamBorc)],
      ["Dönem toplam alacak", paraFmt(o.toplamAlacak)],
      ["Dönem sonu bakiye", bakiyeMetni(o.sonBakiye)],
    ],
    styles: { font: "Roboto", fontSize: 9, cellPadding: 1.8, lineColor: [200, 200, 200], lineWidth: { bottom: 0.2 } },
    columnStyles: { 1: { halign: "right" } },
    didParseCell: (d) => {
      if (d.row.index === 3) { d.cell.styles.fontStyle = "bold"; d.cell.styles.fontSize = 10; }
    },
  });

  const sonY = (docEx.lastAutoTable?.finalY ?? 100) + 6;
  doc.setFont("Roboto", "normal").setFontSize(7.5).setTextColor(110);
  doc.text("B: Borçlu (bizim alacağımız) · A: Alacaklı (bizim borcumuz). Bakiye = Borç − Alacak.", M, sonY);

  // Sayfa numaraları
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFontSize(8).setTextColor(130);
    doc.text(`Sayfa ${i} / ${n}`, W - M, doc.internal.pageSize.getHeight() - 8, { align: "right" });
  }

  return doc;
}

export async function pdfIndir(e: Ekstre) {
  (await pdfOlustur(e)).save(dosyaAdi(e, "pdf"));
}

// ── Excel ──────────────────────────────────────────────────────────────────
const PARA_FMT = '#,##0.00 "₺"';

function tarihHucresi(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export async function excelOlustur(e: Ekstre): Promise<ArrayBuffer> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = e.firma;
  wb.created = new Date();
  const ws = wb.addWorksheet("Ekstre", { views: [{ state: "frozen", ySplit: 9 }] });
  const o = ekstreOzet(e.satirlar);

  ws.columns = [
    { width: 12 }, { width: 16 }, { width: 14 }, { width: 44 }, { width: 16 }, { width: 16 }, { width: 18 }, { width: 11 },
  ];

  ws.getCell("A1").value = e.firma;
  ws.getCell("A1").font = { bold: true, size: 14 };
  ws.getCell("A2").value = "CARİ HESAP EKSTRESİ";
  ws.getCell("A2").font = { bold: true, size: 12 };
  ws.getCell("A3").value = `Cari: ${e.cari.ad} (${TIP_ETIKET[e.cari.tip] ?? e.cari.tip})`;
  ws.getCell("A4").value = [e.cari.telefon && `Tel: ${e.cari.telefon}`, e.cari.email, e.cari.adres].filter(Boolean).join(" · ");
  ws.getCell("A5").value = `Dönem: ${tarihFmt(e.bas)} – ${tarihFmt(e.bit)}`;
  ws.getCell("A6").value = `Düzenleme: ${bugunMetni()}`;
  const fatura = faturaSatirlari(e.cari);
  ws.getCell("A7").value = fatura.filter((l) => !l.startsWith("Fatura adresi")).join(" · ") || null;
  ws.getCell("A8").value = fatura.find((l) => l.startsWith("Fatura adresi")) ?? null;

  const bas = 9;
  const head = ws.getRow(bas);
  head.values = ["Tarih", "İşlem", "Belge No", "Açıklama", "Borç", "Alacak", "Bakiye", "Durum"];
  head.font = { bold: true, color: { argb: "FFFFFFFF" } };
  head.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF312E81" } }; });
  [5, 6, 7].forEach((i) => { head.getCell(i).alignment = { horizontal: "right" }; });

  e.satirlar.forEach((s, i) => {
    const bak = Number(s.bakiye);
    const r = ws.getRow(bas + 1 + i);
    r.values = [
      tarihHucresi(s.tarih), s.islem_turu, s.belge_no ?? "", s.aciklama ?? "",
      Number(s.borc) > 0 ? Number(s.borc) : null, Number(s.alacak) > 0 ? Number(s.alacak) : null,
      Math.abs(bak), bak > 0 ? "Borçlu" : bak < 0 ? "Alacaklı" : "Kapalı",
    ];
    r.getCell(1).numFmt = "dd.mm.yyyy";
    [5, 6, 7].forEach((c) => { r.getCell(c).numFmt = PARA_FMT; });
    if (s.islem_turu === "Devir") r.font = { bold: true };
  });

  const t = bas + e.satirlar.length + 2;
  const satirYaz = (row: number, etiket: string, deger: number | string, kalin = false) => {
    ws.getCell(row, 6).value = etiket;
    ws.getCell(row, 7).value = deger;
    if (typeof deger === "number") ws.getCell(row, 7).numFmt = PARA_FMT;
    ws.getCell(row, 6).font = ws.getCell(row, 7).font = { bold: kalin };
    ws.getCell(row, 7).alignment = { horizontal: "right" };
  };
  satirYaz(t, "Dönem toplam borç", o.toplamBorc);
  satirYaz(t + 1, "Dönem toplam alacak", o.toplamAlacak);
  satirYaz(t + 2, "Dönem sonu bakiye", bakiyeMetni(o.sonBakiye), true);

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

export async function excelIndir(e: Ekstre) {
  const buf = await excelOlustur(e);
  indir(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), dosyaAdi(e, "xlsx"));
}

// ── Yazdır ─────────────────────────────────────────────────────────────────
export function yazdir(e: Ekstre) {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) { iframe.remove(); return; }
  doc.open();
  doc.write(ekstreHtml(e, bugunMetni()));
  doc.close();
  const pencere = iframe.contentWindow;
  const bitir = () => setTimeout(() => iframe.remove(), 1000);
  pencere.onafterprint = bitir;
  setTimeout(() => { pencere.focus(); pencere.print(); }, 250);
}
