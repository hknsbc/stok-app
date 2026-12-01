import { randomUUID } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { requireTenantUser } from "@/lib/backup/auth";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import {
  INIT_PATH, STOK_PRO_TOTAL, appUrl, formatPrice, iyzicoConfigured, iyzicoPost, type InitResponse,
} from "@/lib/iyzico";

// Stok Pro için iyzico ödeme sayfası başlatır; istemci dönen adrese yönlenir.
export async function POST(request: Request) {
  const user = await requireTenantUser(request);
  if (!user) return Response.json({ error: "Yetkisiz erişim" }, { status: 401 });

  if (!iyzicoConfigured()) {
    return Response.json({ error: "Ödeme sistemi henüz yapılandırılmadı." }, { status: 503 });
  }
  if (!rateLimit(`iyzico-checkout:${user.userId}`, 10, 60 * 60 * 1000)) {
    return Response.json({ error: "Çok fazla deneme. Lütfen daha sonra tekrar deneyin." }, { status: 429 });
  }

  const body = (await request.json().catch(() => null)) as { plan?: string } | null;
  if (body?.plan !== "pro") return Response.json({ error: "Geçersiz plan." }, { status: 400 });

  const [{ data: profile }, { data: authUser }] = await Promise.all([
    supabaseAdmin.from("profiles").select("phone,company_name").eq("id", user.userId).single(),
    supabaseAdmin.auth.admin.getUserById(user.userId),
  ]);
  const email = authUser.user?.email;
  if (!email) return Response.json({ error: "Hesap e-postası bulunamadı." }, { status: 400 });

  const conversationId = randomUUID();
  const price = formatPrice(STOK_PRO_TOTAL);
  const address = "Adres belirtilmedi";
  const contactName = profile?.company_name?.trim() || "Stok Müşterisi";

  const init = await iyzicoPost<InitResponse>(INIT_PATH, {
    locale: "tr",
    conversationId,
    price,
    paidPrice: price,
    currency: "TRY",
    basketId: conversationId,
    paymentGroup: "PRODUCT",
    callbackUrl: `${appUrl(request)}/api/iyzico/callback`,
    enabledInstallments: [1],
    buyer: {
      id: user.userId,
      name: contactName,
      surname: "Hesabı",
      gsmNumber: profile?.phone?.trim() || undefined,
      email,
      identityNumber: "11111111111", // iyzico zorunlu tutar; kimlik bilgisi toplanmıyor
      registrationAddress: address,
      ip: clientIp(request),
      city: "İstanbul",
      country: "Türkiye",
    },
    shippingAddress: { contactName, city: "İstanbul", country: "Türkiye", address },
    billingAddress: { contactName, city: "İstanbul", country: "Türkiye", address },
    basketItems: [{
      id: "stok-pro-aylik",
      name: "Stok Pro - Aylık Abonelik",
      category1: "Yazılım",
      itemType: "VIRTUAL",
      price,
    }],
  });

  if (init.status !== "success" || !init.token || !init.paymentPageUrl) {
    console.error("iyzico initialize failed:", init.errorMessage);
    return Response.json({ error: "Ödeme sayfası açılamadı. Lütfen tekrar deneyin." }, { status: 502 });
  }

  const { error } = await supabaseAdmin.from("payments").insert({
    tenant_id: user.tenantId,
    user_id: user.userId,
    plan: "pro",
    amount: STOK_PRO_TOTAL,
    conversation_id: conversationId,
    token: init.token,
    status: "pending",
  });
  if (error) {
    console.error("payments insert failed:", error.message);
    return Response.json({ error: "Ödeme kaydı oluşturulamadı." }, { status: 500 });
  }

  return Response.json({ url: init.paymentPageUrl });
}
