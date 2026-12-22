"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import DashboardLayout from "@/components/DashboardLayout";
import { Alan, HataKutusu, Modal, OnayModal, btnGhost, btnPrimary, btnSmall, inputStyle, kart } from "@/components/muhasebe/ui";
import { getTenantId, hataMesaji } from "@/lib/on-muhasebe";

type Sube = {
  id: string; name: string; code: string | null; address: string | null; district: string | null; city: string | null;
  postal_code: string | null; phone: string | null; email: string | null; is_main: boolean; is_active: boolean;
};
type Form = Omit<Sube, "id">;

const BOS: Form = { name: "", code: "", address: "", district: "", city: "", postal_code: "", phone: "", email: "", is_main: false, is_active: true };
const bos = (v: string | null | undefined) => (v ?? "").trim() || null;

export const subeAdresi = (s: Pick<Sube, "address" | "district" | "city" | "postal_code">) =>
  [s.address, [s.postal_code, s.district].filter(Boolean).join(" "), s.city].filter((x) => x && x.trim()).join(", ");

// Şube adresleri: firmanın şubeleri; merkez şubenin adresi e-fatura satıcı adresi olarak kullanılır.
export default function Subeler() {
  const [liste, setListe] = useState<Sube[]>([]);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState<string | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [duzenlenen, setDuzenlenen] = useState<string | null>(null);
  const [formHata, setFormHata] = useState<string | null>(null);
  const [kaydediyor, setKaydediyor] = useState(false);
  const [silinecek, setSilinecek] = useState<Sube | null>(null);
  const [siliniyor, setSiliniyor] = useState(false);

  const yukle = useCallback(async () => {
    const { data, error } = await supabase.from("branches").select("*").order("is_main", { ascending: false }).order("created_at");
    if (error) setHata(hataMesaji(error)); else { setListe((data ?? []) as Sube[]); setHata(null); }
    setYukleniyor(false);
  }, []);
  useEffect(() => { yukle(); }, [yukle]);

  const yeni = () => { setDuzenlenen(null); setForm({ ...BOS, is_main: liste.length === 0 }); setFormHata(null); };
  const duzenle = (s: Sube) => { setDuzenlenen(s.id); setForm({ ...BOS, ...Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v ?? (typeof v === "boolean" ? v : "")])) } as Form); setFormHata(null); };
  const alan = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => (f ? { ...f, [k]: e.target.value } : f));

  const kaydet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    if (!form.name.trim()) return setFormHata("Şube adı zorunludur.");
    if (!form.address?.trim()) return setFormHata("Şube adresi zorunludur.");
    setKaydediyor(true);
    try {
      const tenantId = await getTenantId();
      if (!tenantId) return setFormHata("Oturum bulunamadı. Lütfen yeniden giriş yapın.");
      const kayit = {
        name: form.name.trim(), code: bos(form.code), address: bos(form.address), district: bos(form.district), city: bos(form.city),
        postal_code: bos(form.postal_code), phone: bos(form.phone), email: bos(form.email), is_main: form.is_main, is_active: form.is_active,
      };
      // Tek merkez şube: yeni merkez seçilirse eskisi merkezlikten çıkar (unique index ihlali olmasın)
      if (form.is_main) {
        const { error } = await supabase.from("branches").update({ is_main: false }).eq("is_main", true).neq("id", duzenlenen ?? "00000000-0000-0000-0000-000000000000");
        if (error) return setFormHata(hataMesaji(error));
      }
      const { error } = duzenlenen
        ? await supabase.from("branches").update(kayit).eq("id", duzenlenen)
        : await supabase.from("branches").insert({ ...kayit, tenant_id: tenantId });
      if (error) return setFormHata(hataMesaji(error));
      setForm(null);
      yukle();
    } finally {
      setKaydediyor(false);
    }
  };

  const sil = async () => {
    if (!silinecek) return;
    setSiliniyor(true);
    const { error } = await supabase.from("branches").delete().eq("id", silinecek.id);
    setSiliniyor(false);
    setSilinecek(null);
    if (error) setHata(hataMesaji(error)); else yukle();
  };

  return (
    <DashboardLayout>
      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 12 }}>
          <h1 style={{ fontSize: 28, fontWeight: "bold", margin: 0 }}>Şubeler</h1>
          <button onClick={yeni} style={btnPrimary}>+ Şube Ekle</button>
        </div>
        <HataKutusu mesaj={hata} />
        {yukleniyor && <p style={{ color: "#888" }}>Yükleniyor…</p>}
        {!yukleniyor && liste.length === 0 && (
          <div style={{ ...kart, padding: 40, textAlign: "center", color: "#6b7280" }}>
            Henüz şube yok. Merkez ve diğer şubelerinizin adreslerini ekleyin; merkez şube adresi e-fatura satıcı adresi olarak kullanılır.
          </div>
        )}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 16 }}>
          {liste.map((s) => (
            <div key={s.id} style={{ ...kart, padding: 18, opacity: s.is_active ? 1 : 0.6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8, marginBottom: 8 }}>
                <div>
                  <div style={{ fontSize: 17, fontWeight: 700 }}>{s.name}</div>
                  {s.code && <div style={{ fontSize: 12, color: "#9ca3af", fontFamily: "monospace" }}>{s.code}</div>}
                </div>
                <div style={{ display: "flex", gap: 4, flexWrap: "wrap", justifyContent: "flex-end" }}>
                  {s.is_main && <span style={{ background: "#eef2ff", color: "#4f46e5", fontSize: 11, fontWeight: 700, padding: "2px 10px", borderRadius: 20 }}>Merkez</span>}
                  {!s.is_active && <span style={{ background: "#f3f4f6", color: "#6b7280", fontSize: 11, fontWeight: 700, padding: "2px 10px", borderRadius: 20 }}>Pasif</span>}
                </div>
              </div>
              <p style={{ fontSize: 13, color: "#374151", margin: "0 0 8px", lineHeight: 1.55 }}>{subeAdresi(s) || "Adres girilmemiş"}</p>
              {(s.phone || s.email) && <p style={{ fontSize: 12, color: "#6b7280", margin: "0 0 12px" }}>{[s.phone, s.email].filter(Boolean).join(" · ")}</p>}
              <div style={{ display: "flex", gap: 6 }}>
                <button onClick={() => duzenle(s)} style={btnSmall("#2563eb")}>Düzenle</button>
                <button onClick={() => setSilinecek(s)} style={btnSmall("#dc2626")}>Sil</button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {form && (
        <Modal baslik={duzenlenen ? "Şubeyi Düzenle" : "Şube Ekle"} onClose={() => setForm(null)} genislik={640}>
          <form onSubmit={kaydet}>
            <HataKutusu mesaj={formHata} />
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
              <Alan etiket="Şube adı *"><input value={form.name} onChange={alan("name")} style={inputStyle} autoFocus required /></Alan>
              <Alan etiket="Şube kodu"><input value={form.code ?? ""} onChange={alan("code")} style={inputStyle} placeholder="örn. IST-01" /></Alan>
              <Alan etiket="Adres *" genis><textarea value={form.address ?? ""} onChange={alan("address")} rows={2} style={{ ...inputStyle, resize: "vertical" }} required /></Alan>
              <Alan etiket="İlçe"><input value={form.district ?? ""} onChange={alan("district")} style={inputStyle} /></Alan>
              <Alan etiket="İl"><input value={form.city ?? ""} onChange={alan("city")} style={inputStyle} /></Alan>
              <Alan etiket="Posta kodu"><input value={form.postal_code ?? ""} onChange={alan("postal_code")} style={inputStyle} inputMode="numeric" /></Alan>
              <Alan etiket="Telefon"><input value={form.phone ?? ""} onChange={alan("phone")} style={inputStyle} inputMode="tel" /></Alan>
              <Alan etiket="E-posta"><input type="email" value={form.email ?? ""} onChange={alan("email")} style={inputStyle} /></Alan>
            </div>
            <div style={{ display: "flex", gap: 20, marginTop: 14, flexWrap: "wrap" }}>
              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, cursor: "pointer" }}>
                <input type="checkbox" checked={form.is_main} onChange={(e) => setForm({ ...form, is_main: e.target.checked })} /> Merkez şube
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, cursor: "pointer" }}>
                <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} /> Aktif
              </label>
            </div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 18 }}>
              <button type="button" onClick={() => setForm(null)} style={btnGhost}>Vazgeç</button>
              <button type="submit" disabled={kaydediyor} style={{ ...btnPrimary, opacity: kaydediyor ? 0.6 : 1 }}>{kaydediyor ? "Kaydediliyor…" : "Kaydet"}</button>
            </div>
          </form>
        </Modal>
      )}

      {silinecek && (
        <OnayModal mesaj={`"${silinecek.name}" şubesi silinecek. Bu şubeye bağlı depolar silinmez, şubesiz kalır. Emin misiniz?`}
          onEvet={sil} onHayir={() => setSilinecek(null)} mesgul={siliniyor} />
      )}
    </DashboardLayout>
  );
}
