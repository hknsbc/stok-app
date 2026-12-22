"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Alan, HataKutusu, btnGhost, btnPrimary, inputStyle } from "@/components/muhasebe/ui";

type Durum = { configured: boolean; integration: { endpoint_url: string; enabled: boolean; updated_at: string } | null };

// E-fatura entegrasyonu: sipariş, tanımlı HTTPS uç noktasına gönderilir. Anahtar sunucuda şifreli saklanır, geri okunamaz.
export default function EFaturaAyari() {
  const [durum, setDurum] = useState<Durum | null>(null);
  const [adres, setAdres] = useState("");
  const [anahtar, setAnahtar] = useState("");
  const [aktif, setAktif] = useState(true);
  const [hata, setHata] = useState<string | null>(null);
  const [basari, setBasari] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState(false);

  const istek = useCallback(async (method: string, body?: unknown) => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return { ok: false, json: { error: "Oturum bulunamadı. Lütfen yeniden giriş yapın." } as Record<string, unknown> };
    const res = await fetch("/api/einvoice/settings", {
      method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { ok: res.ok, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  }, []);

  const yukle = useCallback(async () => {
    const r = await istek("GET");
    if (r.ok) {
      const d = r.json as unknown as Durum;
      setDurum(d);
      if (d.integration) { setAdres(d.integration.endpoint_url); setAktif(d.integration.enabled); }
    }
  }, [istek]);
  useEffect(() => { yukle(); }, [yukle]);

  const kaydet = async (e: React.FormEvent) => {
    e.preventDefault();
    setHata(null); setBasari(null); setMesgul(true);
    const r = await istek("PUT", { endpointUrl: adres, apiKey: anahtar, enabled: aktif });
    setMesgul(false);
    if (!r.ok) return setHata(String(r.json.error ?? "Kaydedilemedi."));
    setAnahtar(""); setBasari("Entegrasyon kaydedildi."); yukle();
  };

  const kaldir = async () => {
    setHata(null); setBasari(null); setMesgul(true);
    const r = await istek("DELETE");
    setMesgul(false);
    if (!r.ok) return setHata(String(r.json.error ?? "Kaldırılamadı."));
    setAdres(""); setAnahtar(""); setBasari("Entegrasyon kaldırıldı."); yukle();
  };

  return (
    <section style={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 12, padding: 20, marginBottom: 20 }}>
      <h2 style={{ fontSize: 18, fontWeight: 700, marginBottom: 6 }}>🧾 E-Fatura Entegrasyonu</h2>
      <p style={{ fontSize: 13, color: "#6b7280", margin: "0 0 14px", lineHeight: 1.6 }}>
        Entegrasyon tanımlandığında Satış Siparişleri ekranındaki <strong>E-Fatura Kes</strong> düğmesi, siparişi (kalemler, KDV, müşteri vergi bilgisi, merkez şube adresi) aşağıdaki
        HTTPS adresine <code>POST</code> eder; yanıtta <code>{"{ uuid, number }"}</code> beklenir. Özel entegratörünüz için bu uç noktayı entegratörünüz veya yazılım ortağınız kurar.
        Durum: <strong style={{ color: durum?.configured && durum.integration?.enabled ? "#059669" : "#9ca3af" }}>
          {durum?.configured ? (durum.integration?.enabled ? "Aktif" : "Pasif") : "Kurulu değil"}
        </strong>
      </p>
      <HataKutusu mesaj={hata} />
      {basari && <div role="status" style={{ background: "#f0fdf4", border: "1px solid #bbf7d0", color: "#166534", padding: "10px 14px", borderRadius: 8, fontSize: 13, marginBottom: 12 }}>{basari}</div>}
      <form onSubmit={kaydet}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 12 }}>
          <Alan etiket="Entegrasyon adresi (https://…)"><input value={adres} onChange={(e) => setAdres(e.target.value)} style={inputStyle} placeholder="https://entegrator.example.com/api/orders" required /></Alan>
          <Alan etiket={durum?.configured ? "API anahtarı (boşsa mevcut korunur)" : "API anahtarı"}>
            <input type="password" autoComplete="off" value={anahtar} onChange={(e) => setAnahtar(e.target.value)} style={inputStyle} required={!durum?.configured} />
          </Alan>
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, marginTop: 12, cursor: "pointer" }}>
          <input type="checkbox" checked={aktif} onChange={(e) => setAktif(e.target.checked)} /> Entegrasyon aktif
        </label>
        <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
          <button type="submit" disabled={mesgul} style={{ ...btnPrimary, opacity: mesgul ? 0.6 : 1 }}>{mesgul ? "Kaydediliyor…" : "Kaydet"}</button>
          {durum?.configured && <button type="button" onClick={kaldir} disabled={mesgul} style={btnGhost}>Entegrasyonu kaldır</button>}
        </div>
      </form>
    </section>
  );
}
