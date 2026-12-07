import { supabase } from "@/lib/supabase";

// ── Para / tarih biçimi: 1.234,56 ₺ ve GG.AA.YYYY ──────────────────────────
const nf = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export const paraFmt = (n: number | string | null | undefined) => `${nf.format(Number(n ?? 0))} ₺`;

// "2026-12-07" → "07.12.2026" (Date kullanılmaz: saat dilimi kayması olmasın)
export function tarihFmt(iso: string | null | undefined): string {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return y && m && d ? `${d}.${m}.${y}` : iso;
}

const pad = (n: number) => String(n).padStart(2, "0");
export const yerelTarih = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const bugun = () => yerelTarih(new Date());
export const ayBaslangici = () => { const d = new Date(); return yerelTarih(new Date(d.getFullYear(), d.getMonth(), 1)); };
export const aySonu = () => { const d = new Date(); return yerelTarih(new Date(d.getFullYear(), d.getMonth() + 1, 0)); };

// "1.234,56" veya "1234.56" → 1234.56 (geçersizse NaN)
export function parseTutar(s: string): number {
  const t = s.trim().replace(/\s/g, "").replace(/₺/g, "");
  if (!t) return NaN;
  const norm = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t;
  if (!/^\d+(\.\d{1,2})?$/.test(norm)) return NaN;
  return Number(norm);
}

// ── Ödeme yöntemleri ───────────────────────────────────────────────────────
export type OdemeYontemi = "nakit" | "havale_eft" | "kredi_karti" | "cek" | "senet";
export const YONTEMLER: { v: OdemeYontemi; l: string }[] = [
  { v: "nakit", l: "Nakit" },
  { v: "havale_eft", l: "Havale/EFT" },
  { v: "kredi_karti", l: "Kredi kartı" },
  { v: "cek", l: "Çek" },
  { v: "senet", l: "Senet" },
];
export const yontemLabel = (v: string | null | undefined) => YONTEMLER.find((y) => y.v === v)?.l ?? "—";
export const cekMi = (v: string | null | undefined) => v === "cek" || v === "senet";

// ── Oturum / tenant ────────────────────────────────────────────────────────
export async function getTenantId(): Promise<string | null> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from("profiles").select("tenant_id").eq("id", user.id).single();
  return (data?.tenant_id as string | undefined) ?? null;
}

// ── Hata mesajı (Türkçe) ───────────────────────────────────────────────────
export function hataMesaji(e: { code?: string; message?: string } | null | undefined): string {
  if (!e) return "Bilinmeyen hata";
  if (e.code === "23503") return "Bu kayıt başka kayıtlara bağlı olduğu için bu işlem yapılamaz.";
  if (e.code === "23505") return "Bu kayıt zaten mevcut.";
  if (e.code === "23514") return "Girilen değerler geçersiz. Tutar sıfırdan büyük olmalı, çek/senet için vade tarihi girilmelidir.";
  if (e.code === "42501" || /row-level security/i.test(e.message ?? "")) return "Bu işlem için yetkiniz yok veya aboneliğiniz sona ermiş.";
  return e.message ?? "Bilinmeyen hata";
}

// ── Ortak tipler ───────────────────────────────────────────────────────────
export type Cari = { id: string; name: string; type: "musteri" | "tedarikci" | "her_ikisi" };
export type KasaHesap = { id: string; ad: string; tur: "kasa" | "banka" | "pos" };

// Depo yoksa (yeni kaydolan hesaplarda depo açılmaz) "Merkez Depo"yu oluşturur; depo kimliğini döndürür.
export async function varsayilanDepoyuGaranti(): Promise<string | null> {
  const { data: mevcut } = await supabase.from("warehouses").select("id").order("is_default", { ascending: false }).limit(1);
  if (mevcut?.[0]?.id) return mevcut[0].id as string;
  const tenantId = await getTenantId();
  if (!tenantId) return null;
  const { data, error } = await supabase.from("warehouses")
    .insert({ tenant_id: tenantId, name: "Merkez Depo", is_default: true }).select("id").single();
  return error ? null : ((data?.id as string | undefined) ?? null);
}
