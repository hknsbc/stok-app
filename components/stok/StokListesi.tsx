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
};

// Stok panelinin sade stok listesi: stok no, stok adı, adet, fiyat, KDV
export default function StokListesi() {
  const [urunler, setUrunler] = useState<Urun[]>([]);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState<string | null>(null);
  const [ara, setAra] = useState("");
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
    if (!q) return urunler;
    return urunler.filter((u) => u.name.toLocaleLowerCase("tr-TR").includes(q) || (u.stock_no ?? "").toLocaleLowerCase("tr-TR").includes(q));
  }, [urunler, ara]);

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
          <h1 style={{ fontSize: 28, fontWeight: "bold", margin: 0 }}>Stok</h1>
          <Link href="/stok/ekle" style={{ ...btnPrimary, textDecoration: "none", display: "inline-block" }}>+ Ürün Ekle</Link>
        </div>

        <input value={ara} onChange={(e) => setAra(e.target.value)} placeholder="Stok no veya stok adı ara…" aria-label="Ara"
          style={{ ...inputStyle, marginBottom: 16 }} />

        <HataKutusu mesaj={hata} />

        <div className="table-scroll" style={kart}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 600 }}>
            <thead>
              <tr>
                <th style={th}>Stok No</th><th style={th}>Stok Adı</th><th style={thSag}>Adet</th>
                <th style={thSag}>Fiyat</th><th style={thSag}>KDV</th><th style={th}>İşlem</th>
              </tr>
            </thead>
            <tbody>
              {yukleniyor && <BosListe mesaj="Yükleniyor…" colSpan={6} />}
              {!yukleniyor && gorunen.length === 0 && <BosListe mesaj={urunler.length ? "Aramaya uyan ürün yok." : "Henüz ürün yok. “+ Ürün Ekle” ile başlayın."} colSpan={6} />}
              {!yukleniyor && gorunen.map((u) => (
                <tr key={u.id}>
                  <td style={{ ...td, fontFamily: "monospace", color: u.stock_no ? "#374151" : "#d1d5db" }}>{u.stock_no || "—"}</td>
                  <td style={{ ...td, fontWeight: 600 }}>{u.name}</td>
                  <td style={{ ...tdSag, fontWeight: 700, color: Number(u.stock) <= 0 ? "#dc2626" : "#111827" }}>{Number(u.stock)}</td>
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
        <p style={{ fontSize: 12, color: "#9ca3af", marginTop: 10 }}>Fiyatlar KDV hariç birim fiyattır. Adetler alış ve satış faturalarıyla otomatik güncellenir.</p>
      </div>

      {silinecek && (
        <OnayModal mesaj={`"${silinecek.name}" ürünü silinecek. Faturalarda kullanılmış ürünler silinemez. Emin misiniz?`}
          onEvet={sil} onHayir={() => setSilinecek(null)} mesgul={siliniyor} />
      )}
    </DashboardLayout>
  );
}
