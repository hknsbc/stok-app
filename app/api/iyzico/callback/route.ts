import { supabaseAdmin } from "@/lib/supabase-admin";
import {
  DETAIL_PATH, STOK_PRO_PERIOD_MONTHS, appUrl, iyzicoConfigured, iyzicoPost, type DetailResponse,
} from "@/lib/iyzico";

// iyzico ödeme sonrası kullanıcıyı buraya POST ile döndürür (form-urlencoded, `token`).
// Gövdeye güvenilmez: sonuç token ile iyzico'dan yeniden sorgulanır.
export async function POST(request: Request) {
  const base = appUrl(request);
  const back = (status: "basarili" | "hata") =>
    Response.redirect(`${base}/abonelik?odeme=${status}`, 303);

  const form = await request.formData().catch(() => null);
  const token = form?.get("token");
  if (typeof token !== "string" || !token || !iyzicoConfigured()) return back("hata");

  const { data: payment } = await supabaseAdmin
    .from("payments")
    .select("id,user_id,amount,conversation_id,status")
    .eq("token", token)
    .single();
  if (!payment) return back("hata");
  if (payment.status === "paid") return back("basarili"); // callback tekrarı

  const detail = await iyzicoPost<DetailResponse>(DETAIL_PATH, {
    locale: "tr",
    conversationId: payment.conversation_id,
    token,
  });

  const ok =
    detail.status === "success" &&
    detail.paymentStatus === "SUCCESS" &&
    detail.conversationId === payment.conversation_id &&
    Number(detail.paidPrice) === Number(payment.amount);

  if (!ok) {
    await supabaseAdmin.from("payments")
      .update({ status: "failed", error_message: detail.errorMessage ?? detail.paymentStatus ?? null })
      .eq("id", payment.id).eq("status", "pending");
    return back("hata");
  }

  // Aynı anda gelen çift callback'te yalnızca biri pending → paid geçişini kazanır.
  const { data: claimed } = await supabaseAdmin.from("payments")
    .update({ status: "paid", iyzico_payment_id: detail.paymentId ?? null, paid_at: new Date().toISOString() })
    .eq("id", payment.id).eq("status", "pending")
    .select("id");
  if (!claimed?.length) return back("basarili");

  // Süre, mevcut bitiş tarihi (deneme dahil) ileride ise onun üstüne eklenir.
  const { data: profile } = await supabaseAdmin
    .from("profiles").select("subscription_expires_at").eq("id", payment.user_id).single();
  const current = profile?.subscription_expires_at ? new Date(profile.subscription_expires_at) : null;
  const start = current && current.getTime() > Date.now() ? current : new Date();
  const expiry = new Date(start);
  expiry.setMonth(expiry.getMonth() + STOK_PRO_PERIOD_MONTHS);

  const { error } = await supabaseAdmin.from("profiles").update({
    plan: "pro",
    is_active: true,
    subscription_status: "active",
    subscription_expires_at: expiry.toISOString(),
  }).eq("id", payment.user_id);

  if (error) {
    // Ödeme alındı ama abonelik uygulanamadı: callback tekrarında denenebilsin diye pending'e geri al.
    console.error("subscription apply failed:", payment.id, error.message);
    await supabaseAdmin.from("payments").update({ status: "pending", error_message: error.message }).eq("id", payment.id);
    return back("hata");
  }
  return back("basarili");
}
