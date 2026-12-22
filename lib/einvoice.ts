import { lookup } from "dns/promises";
import { isIP } from "net";

// Sunucu tarafı e-fatura yardımcıları (yalnızca API route'lardan kullanılır).
// Entegrasyon "genel" bir HTTPS uç noktasıdır: sipariş JSON olarak POST edilir, yanıt
// { uuid, number } (veya { id, invoiceNumber }) döner. Özel entegratör (Paraşüt, Logo vb.)
// için bu uç noktanın önüne bir adaptör konur; uygulama sağlayıcıya özel API'yi bilmez.

export type SiparisSatiri = {
  name: string; stockNo: string | null; unit: string; quantity: number;
  unitPrice: number; vatRate: number; vatAmount: number; lineTotal: number;
};

export type SiparisPayload = {
  orderId: string; orderNo: string; date: string; currency: "TRY"; note: string | null;
  seller: { name: string | null; branchName: string | null; address: string | null; phone: string | null };
  buyer: { name: string; taxOffice: string | null; taxNumber: string | null; address: string | null; email: string | null; phone: string | null };
  lines: SiparisSatiri[];
  totals: { net: number; vat: number; gross: number };
};

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function toplamlariHesapla(lines: SiparisSatiri[]) {
  const net = r2(lines.reduce((a, l) => a + l.unitPrice * l.quantity, 0));
  const vat = r2(lines.reduce((a, l) => a + l.vatAmount, 0));
  return { net, vat, gross: r2(net + vat) };
}

// Özel/yerel adresler SSRF'e yol açar: sunucu içi servislere istek atılmasın.
function ozelAdresMi(ip: string): boolean {
  if (ip.includes(":")) {
    const v = ip.toLowerCase();
    if (v === "::1" || v === "::") return true;
    if (v.startsWith("fe80") || v.startsWith("fc") || v.startsWith("fd")) return true;
    const m = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return m ? ozelAdresMi(m[1]) : false;
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

export type UcNoktaSonucu = { ok: true; url: URL } | { ok: false; hata: string };

export async function ucNoktayiDogrula(raw: string): Promise<UcNoktaSonucu> {
  let url: URL;
  try { url = new URL(raw.trim()); } catch { return { ok: false, hata: "Geçerli bir adres giriniz (https://…)." }; }
  if (url.protocol !== "https:") return { ok: false, hata: "Adres https:// ile başlamalıdır." };
  if (url.username || url.password) return { ok: false, hata: "Adreste kullanıcı adı/şifre bulunamaz." };
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return { ok: false, hata: "Yerel adreslere izin verilmez." };
  try {
    const adresler = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
    if (adresler.length === 0 || adresler.some((a) => ozelAdresMi(a.address))) return { ok: false, hata: "Adres genel bir internet adresine çözümlenmelidir." };
  } catch {
    return { ok: false, hata: "Adres çözümlenemedi (alan adı bulunamadı)." };
  }
  return { ok: true, url };
}

export type GonderSonucu = { ok: true; uuid: string; no: string | null } | { ok: false; hata: string };

export async function siparisiGonder(endpoint: string, apiKey: string, payload: SiparisPayload): Promise<GonderSonucu> {
  const dogru = await ucNoktayiDogrula(endpoint);
  if (!dogru.ok) return dogru;
  try {
    const res = await fetch(dogru.url, {
      method: "POST",
      redirect: "error", // yönlendirmeyle özel adrese kaçışı engelle
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}`, "Idempotency-Key": payload.orderId },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    let json: Record<string, unknown> = {};
    try { json = JSON.parse(text); } catch { /* JSON olmayan yanıt */ }
    if (!res.ok) {
      const msg = typeof json.error === "string" ? json.error : typeof json.message === "string" ? json.message : text.slice(0, 200);
      return { ok: false, hata: `Entegrasyon ${res.status} döndü${msg ? `: ${msg}` : "."}` };
    }
    const uuid = String(json.uuid ?? json.id ?? "");
    if (!uuid) return { ok: false, hata: "Entegrasyon yanıtında fatura kimliği (uuid) yok." };
    const no = json.number ?? json.invoiceNumber;
    return { ok: true, uuid, no: no ? String(no) : null };
  } catch (e) {
    return { ok: false, hata: `Entegrasyona ulaşılamadı: ${e instanceof Error ? e.message : "bilinmeyen hata"}` };
  }
}
