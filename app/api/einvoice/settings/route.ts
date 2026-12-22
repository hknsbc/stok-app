import { supabaseAdmin } from "@/lib/supabase-admin";
import { requireTenantUser } from "@/lib/backup/auth";
import { encryptSecret } from "@/lib/backup/crypto";
import { ucNoktayiDogrula } from "@/lib/einvoice";

// Anahtar hiçbir yanıtta dönmez: istemci yalnızca "kurulu mi / hangi adres" bilgisini görür.
export async function GET(request: Request) {
  const user = await requireTenantUser(request);
  if (!user) return Response.json({ error: "Yetkisiz erişim" }, { status: 401 });
  const { data } = await supabaseAdmin
    .from("einvoice_integrations").select("provider, endpoint_url, enabled, updated_at").eq("tenant_id", user.tenantId).maybeSingle();
  return Response.json({ configured: Boolean(data), integration: data ?? null });
}

export async function PUT(request: Request) {
  const user = await requireTenantUser(request);
  if (!user) return Response.json({ error: "Yetkisiz erişim" }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { endpointUrl?: string; apiKey?: string; enabled?: boolean } | null;
  const endpoint = body?.endpointUrl?.trim() ?? "";
  const apiKey = body?.apiKey?.trim() ?? "";

  const dogru = await ucNoktayiDogrula(endpoint);
  if (!dogru.ok) return Response.json({ error: dogru.hata }, { status: 400 });

  const { data: mevcut } = await supabaseAdmin
    .from("einvoice_integrations").select("tenant_id").eq("tenant_id", user.tenantId).maybeSingle();
  // Yeni kurulumda anahtar zorunlu; güncellemede boş bırakılırsa mevcut anahtar korunur.
  if (!mevcut && !apiKey) return Response.json({ error: "API anahtarı zorunludur." }, { status: 400 });

  let enc: string | undefined;
  if (apiKey) {
    try { enc = encryptSecret(apiKey); } catch { return Response.json({ error: "Sunucu şifreleme anahtarı tanımlı değil." }, { status: 500 }); }
  }
  const row = {
    tenant_id: user.tenantId, provider: "genel", endpoint_url: dogru.url.toString(),
    enabled: body?.enabled !== false, updated_at: new Date().toISOString(),
    ...(enc ? { api_key_enc: enc } : {}),
  };
  const { error } = await supabaseAdmin.from("einvoice_integrations").upsert(row, { onConflict: "tenant_id" });
  if (error) return Response.json({ error: "Ayarlar kaydedilemedi." }, { status: 500 });
  return Response.json({ ok: true });
}

export async function DELETE(request: Request) {
  const user = await requireTenantUser(request);
  if (!user) return Response.json({ error: "Yetkisiz erişim" }, { status: 401 });
  await supabaseAdmin.from("einvoice_integrations").delete().eq("tenant_id", user.tenantId);
  return Response.json({ ok: true });
}
