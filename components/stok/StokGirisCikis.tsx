"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/fetch-all";
import DashboardLayout from "@/components/DashboardLayout";
import { Alan, HataKutusu, btnPrimary, inputStyle, kart, td, tdSag, th, thSag } from "@/components/muhasebe/ui";
import { hataMesaji, varsayilanDepoyuGaranti } from "@/lib/on-muhasebe";

type Urun = { id: string; name: string; stock_no: string | null; unit: string | null; is_active?: boolean | null };
type Depo = { id: string; name: string; is_default: boolean; address?: string | null; district?: string | null; city?: string | null };
type DepoStok = { warehouse_id: string; quantity: number };

const NEDENLER = {
  giris: [
    { v: "sayim_fazlasi", l: "Sayım fazlası" },
    { v: "iade_giris", l: "Müşteri iadesi (giriş)" },
    { v: "diger_giris", l: "Diğer giriş" },
  ],
  cikis: [
    { v: "sayim_eksigi", l: "Sayım eksiği" },
    { v: "fire", l: "Fire / zayi / bozulma" },
    { v: "iade_cikis", l: "Tedarikçiye iade (çıkış)" },
    { v: "diger_cikis", l: "Diğer çıkış" },
  ],
} as const;

// Fatura dışı stok hareketleri: sayım farkı, fire, iade ve diğer giriş/çıkışlar. Her işlem stok hareketlerine yazılır.
export default function StokGirisCikis() {
  const [urunler, setUrunler] = useState<Urun[]>([]);
  const [depolar, setDepolar] = useState<Depo[]>([]);
  const [depoStoklari, setDepoStoklari] = useState<DepoStok[]>([]);
  const [urunId, setUrunId] = useState("");
  const [arama, setArama] = useState("");
  const [depoId, setDepoId] = useState("");
  const [yon, setYon] = useState<"giris" | "cikis">("giris");
  const [neden, setNeden] = useState<string>(NEDENLER.giris[0].v);
  const [miktar, setMiktar] = useState("1");
  const [not, setNot] = useState("");
  const [hata, setHata] = useState<string | null>(null);
  const [basari, setBasari] = useState<string | null>(null);
  const [kaydediyor, setKaydediyor] = useState(false);

  const yukle = useCallback(async () => {
    const [u, d] = await Promise.all([
      fetchAllRows<Urun>((f, t) => supabase.from("products").select("id, name, stock_no, unit, is_active").order("name").order("id").range(f, t)),
      supabase.from("warehouses").select("*").order("name"),
    ]);
    setUrunler((u.data ?? []).filter((x) => x.is_active !== false));
    const liste = (d.data ?? []) as Depo[];
    setDepolar(liste);
    setDepoId((onceki) => onceki || (liste.find((w) => w.is_default) ?? liste[0])?.id || "");
  }, []);
  useEffect(() => { yukle(); }, [yukle]);

  const depoStoklariniYukle = useCallback(async (id: string) => {
    if (!id) { setDepoStoklari([]); return; }
    const { data } = await supabase.from("product_stock").select("warehouse_id, quantity").eq("product_id", id);
    setDepoStoklari((data ?? []) as DepoStok[]);
  }, []);
  useEffect(() => { depoStoklariniYukle(urunId); }, [urunId, depoStoklariniYukle]);

  const urun = urunler.find((u) => u.id === urunId) ?? null;
  const mevcut = depoStoklari.find((s) => s.warehouse_id === depoId)?.quantity ?? 0;
  const toplam = depoStoklari.reduce((a, s) => a + Number(s.quantity), 0);

  const sonuc = useMemo(() => {
    const q = arama.trim().toLocaleLowerCase("tr-TR");
    if (!q || (urun && arama === urun.name)) return [];
    return urunler.filter((u) => u.name.toLocaleLowerCase("tr-TR").includes(q) || (u.stock_no ?? "").toLocaleLowerCase("tr-TR").includes(q)).slice(0, 8);
  }, [urunler, arama, urun]);

  const yonDegisti = (y: "giris" | "cikis") => { setYon(y); setNeden(NEDENLER[y][0].v); };

  const kaydet = async (e: React.FormEvent) => {
    e.preventDefault();
    setHata(null); setBasari(null);
    if (!urun) return setHata("Listeden bir ürün seçiniz.");
    const q = Number(miktar);
    if (!Number.isInteger(q) || q <= 0) return setHata("Miktar sıfırdan büyük tam sayı olmalıdır.");
    if (yon === "cikis" && q > mevcut) return setHata(`Seçili depoda yalnızca ${mevcut} adet var.`);
    setKaydediyor(true);
    const depo = depoId || (await varsayilanDepoyuGaranti()) || "";
    if (!depo) { setKaydediyor(false); return setHata("Depo bulunamadı. Önce Depolar sayfasından depo ekleyin."); }
    const { error } = await supabase.rpc("record_stock_adjustment", {
      p_product: urun.id, p_warehouse: depo, p_type: neden, p_quantity: q, p_note: not.trim() || null,
    });
    setKaydediyor(false);
    if (error) return setHata(hataMesaji(error));
    const etiket = NEDENLER[yon].find((n) => n.v === neden)?.l ?? neden;
    setBasari(`${urun.name}: ${yon === "giris" ? "+" : "−"}${q} ${urun.unit ?? "adet"} (${etiket}) kaydedildi.`);
    setMiktar("1"); setNot("");
    depoStoklariniYukle(urun.id);
    yukle();
  };

  return (
    <DashboardLayout>
      <div style={{ maxWidth: 820 }}>
        <h1 style={{ fontSize: 28, fontWeight: "bold", margin: "0 0 6px" }}>Stok Giriş / Çıkış</h1>
        <p style={{ color: "#6b7280", fontSize: 13, margin: "0 0 18px" }}>
          Fatura dışı stok hareketleri: sayım farkı, fire, iade ve diğer giriş/çıkışlar. Alış ve satışlar için{" "}
          <Link href="/alislar" style={{ color: "#4f46e5" }}>Alış Faturaları</Link> ve <Link href="/satislar" style={{ color: "#4f46e5" }}>Satış Siparişleri</Link>,
          depolar arası taşıma için <Link href="/stok/depolar/transfer" style={{ color: "#4f46e5" }}>Transfer</Link> kullanılır.
        </p>

        {basari && <div role="status" style={{ background: "#f0fdf4", border: "1px solid #bbf7d0", color: "#166534", padding: "10px 14px", borderRadius: 8, fontSize: 13, marginBottom: 12 }}>✓ {basari}</div>}
        <HataKutusu mesaj={hata} />

        <form onSubmit={kaydet} style={{ ...kart, padding: 22, marginBottom: 20 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 }}>
            <div style={{ position: "relative", gridColumn: "1 / -1" }}>
              <Alan etiket="Ürün *">
                <input value={arama} onChange={(e) => { setArama(e.target.value); setUrunId(""); }} placeholder="Stok no veya ürün adı ara" style={{ ...inputStyle, borderColor: urun ? "#10b981" : "#ccc" }} autoComplete="off" />
              </Alan>
              {sonuc.length > 0 && (
                <div style={{ position: "absolute", zIndex: 20, left: 0, right: 0, background: "white", border: "1px solid #ddd", borderRadius: 6, boxShadow: "0 8px 24px rgba(0,0,0,0.15)" }}>
                  {sonuc.map((u) => (
                    <div key={u.id} onMouseDown={(e) => { e.preventDefault(); setUrunId(u.id); setArama(u.name); }} style={{ padding: "8px 10px", cursor: "pointer", fontSize: 13 }}>
                      {u.stock_no ? <span style={{ color: "#6b7280", fontFamily: "monospace" }}>{u.stock_no} · </span> : null}{u.name}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <Alan etiket="Depo">
              <select value={depoId} onChange={(e) => setDepoId(e.target.value)} style={inputStyle}>
                {depolar.length === 0 && <option value="">Merkez Depo (otomatik oluşturulur)</option>}
                {depolar.map((w) => <option key={w.id} value={w.id}>{w.name}{w.is_default ? " (varsayılan)" : ""}</option>)}
              </select>
              <span style={{ fontSize: 11, fontWeight: 400, color: "#6b7280" }}>
                {(() => { const w = depolar.find((x) => x.id === depoId); return w ? ([w.address, [w.district, w.city].filter(Boolean).join(" / ")].filter(Boolean).join(", ") || "Adres girilmemiş") : ""; })()}
              </span>
            </Alan>
            <Alan etiket="Yön">
              <select value={yon} onChange={(e) => yonDegisti(e.target.value as "giris" | "cikis")} style={inputStyle}>
                <option value="giris">Stok girişi (+)</option>
                <option value="cikis">Stok çıkışı (−)</option>
              </select>
            </Alan>
            <Alan etiket="Neden">
              <select value={neden} onChange={(e) => setNeden(e.target.value)} style={inputStyle}>
                {NEDENLER[yon].map((n) => <option key={n.v} value={n.v}>{n.l}</option>)}
              </select>
            </Alan>
            <Alan etiket="Miktar *">
              <input type="number" min={1} step={1} value={miktar} onChange={(e) => setMiktar(e.target.value)} style={{ ...inputStyle, textAlign: "right" }} />
            </Alan>
            <Alan etiket="Açıklama" genis>
              <input value={not} onChange={(e) => setNot(e.target.value)} style={inputStyle} placeholder="örn. Aralık sayımı, raf hasarı" />
            </Alan>
          </div>
          {urun && (
            <p style={{ fontSize: 13, color: "#374151", margin: "12px 0 0" }}>
              Seçili depoda mevcut: <strong>{mevcut}</strong>
              {Number(miktar) > 0 && <> → işlem sonrası <strong style={{ color: yon === "cikis" && Number(miktar) > mevcut ? "#dc2626" : "#059669" }}>{yon === "giris" ? mevcut + Number(miktar) : mevcut - Number(miktar)}</strong></>}
            </p>
          )}
          <button type="submit" disabled={kaydediyor} style={{ ...btnPrimary, marginTop: 16, opacity: kaydediyor ? 0.6 : 1 }}>{kaydediyor ? "Kaydediliyor…" : "Hareketi Kaydet"}</button>
        </form>

        {urun && (
          <div className="table-scroll" style={kart}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr><th style={th}>Depo (bu ürün)</th><th style={thSag}>Adet</th></tr></thead>
              <tbody>
                {depolar.map((w) => (
                  <tr key={w.id}><td style={td}>{w.name}</td><td style={tdSag}>{depoStoklari.find((s) => s.warehouse_id === w.id)?.quantity ?? 0}</td></tr>
                ))}
              </tbody>
              <tfoot><tr><td style={{ ...td, fontWeight: 700 }}>Toplam</td><td style={{ ...tdSag, fontWeight: 700 }}>{toplam}</td></tr></tfoot>
            </table>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
