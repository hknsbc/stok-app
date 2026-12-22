"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/fetch-all";
import DashboardLayout from "@/components/DashboardLayout";
import { BosListe, HataKutusu, OnayModal, btnPrimary, btnSmall, inputStyle, kart, td, tdSag, th, thSag } from "@/components/muhasebe/ui";
import { hataMesaji, paraFmt } from "@/lib/on-muhasebe";

type Urun = {
  id: string; stock_no: string | null; name: string; stock: number;
  selling_price: number | null; price: number | null; vat_rate: number | null;
  barcode?: string | null; category?: string | null; brand?: string | null; unit?: string | null;
  min_stock?: number | null; location?: string | null; is_active?: boolean | null;
};
const kritikMi = (u: Urun) => Number(u.stock) <= Number(u.min_stock ?? 5);

// Stok panelinin stok kartı listesi: stok no, barkod, ad, kategori, adet, minimum, alış/satış fiyatı, KDV
export default function StokListesi() {
  const [urunler, setUrunler] = useState<Urun[]>([]);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState<string | null>(null);
  const [ara, setAra] = useState("");
  const [sadeceKritik, setSadeceKritik] = useState(false);
  const [silinecek, setSilinecek] = useState<Urun | null>(null);
  const [siliniyor, setSiliniyor] = useState(false);

  const istekNo = useRef(0);
  const yukle = useCallback(async () => {
    const no = ++istekNo.current;
    // "*": olmayan bir kolon istenirse sorgu 400 döner ve liste boş kalır
    const { data, error } = await fetchAllRows<Urun>((f, t) =>
      supabase.from("products").select("*").order("created_at", { ascending: false }).order("id").range(f, t));
    if (no !== istekNo.current) return;
    if (error) setHata(hataMesaji(error)); else { setUrunler(data ?? []); setHata(null); }
    setYukleniyor(false);
  }, []);

  useEffect(() => { yukle(); }, [yukle]);

  const gorunen = useMemo(() => {
    const q = ara.trim().toLocaleLowerCase("tr-TR");
    const liste = sadeceKritik ? urunler.filter((u) => u.is_active !== false && kritikMi(u)) : urunler;
    if (!q) return liste;
    const icerir = (v: string | null | undefined) => (v ?? "").toLocaleLowerCase("tr-TR").includes(q);
    return liste.filter((u) => icerir(u.name) || icerir(u.stock_no) || icerir(u.barcode) || icerir(u.category) || icerir(u.brand));
  }, [urunler, ara, sadeceKritik]);

  const ozet = useMemo(() => ({
    adet: urunler.length,
    kritik: urunler.filter((u) => u.is_active !== false && kritikMi(u)).length,
    deger: urunler.reduce((a, u) => a + Number(u.price || 0) * Number(u.stock || 0), 0),
  }), [urunler]);

  const sil = async () => {
    if (!silinecek) return;
    setSiliniyor(true);
    const { error } = await supabase.from("products").delete().eq("id", silinecek.id);
    setSiliniyor(false);
    setSilinecek(null);
    if (error) setHata(hataMesaji(error)); else yukle();
  };

  return (
    <DashboardLayout>
      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 12 }}>
          <h1 style={{ fontSize: 28, fontWeight: "bold", margin: 0 }}>Stok Kartları</h1>
          <Link href="/stok/ekle" style={{ ...btnPrimary, textDecoration: "none", display: "inline-block" }}>+ Stok Kartı Tanımla</Link>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12, marginBottom: 16 }}>
          {[
            { l: "Toplam stok kartı", v: String(ozet.adet), c: "#4f46e5" },
            { l: "Kritik stok", v: String(ozet.kritik), c: ozet.kritik > 0 ? "#dc2626" : "#059669" },
            { l: "Stok değeri (alış)", v: paraFmt(ozet.deger), c: "#0ea5e9" },
          ].map((k) => (
            <div key={k.l} style={{ ...kart, padding: "12px 16px" }}>
              <div style={{ fontSize: 12, color: "#6b7280" }}>{k.l}</div>
              <div style={{ fontSize: 22, fontWeight: 800, color: k.c }}>{k.v}</div>
            </div>
          ))}
        </div>

        <div style={{ display: "flex", gap: 12, marginBottom: 16, flexWrap: "wrap", alignItems: "center" }}>
          <input value={ara} onChange={(e) => setAra(e.target.value)} placeholder="Stok no, barkod, ad, kategori veya marka ara…" aria-label="Ara"
            style={{ ...inputStyle, flex: 1, minWidth: 220 }} />
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, whiteSpace: "nowrap", cursor: "pointer" }}>
            <input type="checkbox" checked={sadeceKritik} onChange={(e) => setSadeceKritik(e.target.checked)} /> Sadece kritik stok
          </label>
        </div>

        <HataKutusu mesaj={hata} />

        <div className="table-scroll" style={kart}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 900 }}>
            <thead>
              <tr>
                <th style={th}>Stok No</th><th style={th}>Stok Adı</th><th style={th}>Kategori</th><th style={thSag}>Adet</th><th style={thSag}>Min.</th>
                <th style={thSag}>Alış</th><th style={thSag}>Satış</th><th style={thSag}>KDV</th><th style={th}>İşlem</th>
              </tr>
            </thead>
            <tbody>
              {yukleniyor && <BosListe mesaj="Yükleniyor…" colSpan={9} />}
              {!yukleniyor && gorunen.length === 0 && <BosListe mesaj={urunler.length ? "Aramaya uyan ürün yok." : "Henüz stok kartı yok. “+ Stok Kartı Tanımla” ile başlayın."} colSpan={9} />}
              {!yukleniyor && gorunen.map((u) => (
                <tr key={u.id}>
                  <td style={{ ...td, fontFamily: "monospace", color: u.stock_no ? "#374151" : "#d1d5db" }}>{u.stock_no || "—"}</td>
                  <td style={{ ...td, fontWeight: 600, opacity: u.is_active === false ? 0.5 : 1 }}>
                    {u.name}{u.is_active === false && <span style={{ marginLeft: 6, fontSize: 11, color: "#6b7280", fontWeight: 400 }}>(pasif)</span>}
                    {(u.barcode || u.brand) && <div style={{ fontSize: 11, color: "#9ca3af", fontWeight: 400 }}>{[u.brand, u.barcode].filter(Boolean).join(" · ")}</div>}
                  </td>
                  <td style={td}>{u.category || <span style={{ color: "#d1d5db" }}>—</span>}</td>
                  <td style={{ ...tdSag, fontWeight: 700, color: Number(u.stock) <= 0 ? "#dc2626" : "#111827" }}>
                    {Number(u.stock)} <span style={{ fontWeight: 400, color: "#9ca3af", fontSize: 11 }}>{u.unit ?? "adet"}</span>
                    {u.is_active !== false && kritikMi(u) && <div style={{ fontSize: 10, color: "#dc2626", fontWeight: 700 }}>KRİTİK</div>}
                  </td>
                  <td style={tdSag}>{Number(u.min_stock ?? 5)}</td>
                  <td style={tdSag}>{paraFmt(Number(u.price) || 0)}</td>
                  <td style={tdSag}>{paraFmt(Number(u.selling_price) || Number(u.price) || 0)}</td>
                  <td style={tdSag}>%{Number(u.vat_rate ?? 20)}</td>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>
                    <Link href={`/stok/duzenle/${u.id}`} style={{ ...btnSmall("#2563eb"), textDecoration: "none", display: "inline-block", marginRight: 6 }}>Düzenle</Link>
                    <button onClick={() => setSilinecek(u)} style={btnSmall("#dc2626")}>Sil</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p style={{ fontSize: 12, color: "#9ca3af", marginTop: 10 }}>Fiyatlar KDV hariç birim fiyattır. Adetler alış faturaları (giriş) ve satış siparişleri (düşüş) ile otomatik güncellenir; depo bazlı dağılım ve hareket geçmişi Depolar ve Hareketler sayfalarındadır.</p>
      </div>

      {silinecek && (
        <OnayModal mesaj={`"${silinecek.name}" ürünü silinecek. Faturalarda kullanılmış ürünler silinemez. Emin misiniz?`}
          onEvet={sil} onHayir={() => setSilinecek(null)} mesgul={siliniyor} />
      )}
    </DashboardLayout>
  );
}
