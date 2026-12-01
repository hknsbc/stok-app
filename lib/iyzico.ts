import { createHmac, randomBytes } from "node:crypto";

// iyzico Checkout Form (barındırılan ödeme sayfası) istemcisi — SDK'sız, IYZWSv2 imzalı.
// Sandbox: https://sandbox-api.iyzipay.com  ·  Canlı: https://api.iyzipay.com
const baseUrl = () => process.env.IYZICO_BASE_URL ?? "https://sandbox-api.iyzipay.com";

export const INIT_PATH = "/payment/iyzipos/checkoutform/initialize/auth/ecom";
export const DETAIL_PATH = "/payment/iyzipos/checkoutform/auth/ecom/detail";

// Stok Pro: 2.990 TL + %20 KDV, aylık.
export const STOK_PRO_PRICE_EXCL_VAT = 2990;
export const VAT_RATE = 0.2;
export const STOK_PRO_TOTAL = Math.round(STOK_PRO_PRICE_EXCL_VAT * (1 + VAT_RATE) * 100) / 100;
export const STOK_PRO_PERIOD_MONTHS = 1;

export const formatPrice = (n: number) => n.toFixed(2);

export function signRequest(path: string, body: string, randomKey: string, apiKey: string, secretKey: string) {
  const signature = createHmac("sha256", secretKey).update(randomKey + path + body).digest("hex");
  const auth = Buffer.from(`apiKey:${apiKey}&randomKey:${randomKey}&signature:${signature}`).toString("base64");
  return `IYZWSv2 ${auth}`;
}

export function iyzicoConfigured() {
  return Boolean(process.env.IYZICO_API_KEY && process.env.IYZICO_SECRET_KEY);
}

export async function iyzicoPost<T>(path: string, payload: Record<string, unknown>): Promise<T> {
  const body = JSON.stringify(payload);
  const randomKey = `${Date.now()}${randomBytes(6).toString("hex")}`;
  const res = await fetch(`${baseUrl()}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "x-iyzi-rnd": randomKey,
      Authorization: signRequest(path, body, randomKey, process.env.IYZICO_API_KEY!, process.env.IYZICO_SECRET_KEY!),
    },
    body,
    cache: "no-store",
  });
  return (await res.json()) as T;
}

export type InitResponse = {
  status: string;
  errorMessage?: string;
  token?: string;
  paymentPageUrl?: string;
};

export type DetailResponse = {
  status: string;
  errorMessage?: string;
  paymentStatus?: string;
  paymentId?: string;
  conversationId?: string;
  paidPrice?: number | string;
  currency?: string;
};

// Callback/yönlendirme adresleri için kök URL (örn. https://stokpanel.net).
export function appUrl(request: Request) {
  return (process.env.APP_URL ?? new URL(request.url).origin).replace(/\/$/, "");
}
