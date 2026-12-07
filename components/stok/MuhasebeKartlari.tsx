"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, CalendarClock, Receipt, TrendingDown, TrendingUp } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/fetch-all";
import { ayBaslangici, aySonu, paraFmt, r2, yerelTarih } from "@/lib/on-muhasebe";

type Ozet = {
  alacak: number; borc: number; tahsilat: number; odeme: number; gider: number;
  cekAdet: number; cekTahsil: number; cekOdenecek: number; cekGecikmis: number;
};

const toplam = (rows: { tutar: number | string }[] | null) => r2((rows ?? []).reduce((a, r) => a + Number(r.tutar), 0));

async function ozetGetir(): Promise<Ozet | null> {
  const bas = ayBaslangici();
  const bit = aySonu();
  const bugun = yerelTarih(new Date());
  const ufuk = new Date();
  ufuk.setDate(ufuk.getDate() + 30);
  const ufukTarih = yerelTarih(ufuk);

  const ay = (tablo: string) =>
    fetchAllRows<{ tutar: number }>((f, t) => {
      let q = supabase.from(tablo).select("tutar").is("deleted_at", null).gte("tarih", bas).lte("tarih", bit);
      if (tablo !== "giderler") q = q.neq("cek_durumu", "karsiliksiz");
      return q.order("id").range(f, t);
    });
  // Vadesi gelen/yaklaşan: bekleyen çek/senetler (vadesi geçmiş olanlar dahil)
  const cek = (tablo: string, bekleyen: string) =>
    fetchAllRows<{ tutar: number; vade_tarihi: string }>((f, t) =>
      supabase.from(tablo).select("tutar, vade_tarihi").is("deleted_at", null).eq("cek_durumu", bekleyen)
        .lte("vade_tarihi", ufukTarih).order("id").range(f, t));

  const [bak, tah, ode, gid, cekT, cekO] = await Promise.all([
    fetchAllRows<{ bakiye: number }>((f, t) => supabase.from("cari_bakiyeleri").select("bakiye").order("cari_id").range(f, t)),
    ay("tahsilatlar"), ay("odemeler"), ay("giderler"), cek("tahsilatlar", "portfoyde"), cek("odemeler", "beklemede"),
  ]);
  if (bak.error || tah.error || ode.error || gid.error || cekT.error || cekO.error) return null;

  const b = bak.data ?? [];
  const cekler = [...(cekT.data ?? []), ...(cekO.data ?? [])];
  return {
    alacak: r2(b.reduce((a, r) => a + Math.max(Number(r.bakiye), 0), 0)),
    borc: r2(b.reduce((a, r) => a + Math.max(-Number(r.bakiye), 0), 0)),
    tahsilat: toplam(tah.data), odeme: toplam(ode.data), gider: toplam(gid.data),
    cekAdet: cekler.length, cekTahsil: toplam(cekT.data), cekOdenecek: toplam(cekO.data),
    cekGecikmis: cekler.filter((c) => c.vade_tarihi < bugun).length,
  };
}

export default function MuhasebeKartlari() {
  const [o, setO] = useState<Ozet | null>(null);
  const [yuklendi, setYuklendi] = useState(false);

  useEffect(() => {
    let iptal = false;
    ozetGetir().then((r) => { if (!iptal) { setO(r); setYuklendi(true); } });
    return () => { iptal = true; };
  }, []);

  const deger = (v: number | undefined) => (o && v !== undefined ? paraFmt(v) : yuklendi ? "—" : "···");

  const kartlar = [
    { href: "/on-muhasebe/cariler", baslik: "Toplam alacak", deger: deger(o?.alacak), alt: "Carilerden tahsil edilecek", renk: "#059669", ikon: ArrowDownLeft },
    { href: "/on-muhasebe/cariler", baslik: "Toplam borç", deger: deger(o?.borc), alt: "Carilere ödenecek", renk: "#dc2626", ikon: ArrowUpRight },
    { href: "/on-muhasebe/tahsilatlar", baslik: "Bu ay tahsilat", deger: deger(o?.tahsilat), alt: "Ay içinde alınan", renk: "#10B981", ikon: TrendingUp },
    { href: "/on-muhasebe/odemeler", baslik: "Bu ay ödeme", deger: deger(o?.odeme), alt: "Ay içinde yapılan", renk: "#F59E0B", ikon: TrendingDown },
    { href: "/on-muhasebe/giderler", baslik: "Bu ay gider", deger: deger(o?.gider), alt: "Ay içinde kaydedilen", renk: "#6366F1", ikon: Receipt },
    {
      href: "/on-muhasebe/tahsilatlar", baslik: "Vadesi yaklaşan çek/senet",
      deger: o ? `${o.cekAdet} adet` : yuklendi ? "—" : "···",
      alt: o ? (o.cekAdet === 0 ? "30 gün içinde vade yok" : `Tahsil ${paraFmt(o.cekTahsil)} · Ödenecek ${paraFmt(o.cekOdenecek)}${o.cekGecikmis ? ` · ${o.cekGecikmis} gecikmiş` : ""}`) : "30 gün içinde",
      renk: o && o.cekGecikmis > 0 ? "#dc2626" : "#0EA5E9", ikon: CalendarClock,
    },
  ];

  return (
    <section aria-label="Ön muhasebe özeti" style={{ marginBottom: 28 }}>
      <h2 style={{ fontSize: 16, fontWeight: 800, color: "#1E1B4B", margin: "0 0 12px" }}>Ön Muhasebe</h2>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 14 }}>
        {kartlar.map((k) => {
          const Ikon = k.ikon;
          return (
            <Link key={k.baslik} href={k.href} style={{ textDecoration: "none", color: "inherit" }}>
              <div style={{ background: "white", padding: 18, borderRadius: 16, boxShadow: "0 2px 14px rgba(30,27,75,0.07)", borderTop: `3px solid ${k.renk}`, height: "100%" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                  <span style={{ fontSize: 13, color: "#6B7280", fontWeight: 500 }}>{k.baslik}</span>
                  <span style={{ width: 32, height: 32, borderRadius: 10, background: `${k.renk}18`, display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <Ikon size={16} color={k.renk} />
                  </span>
                </div>
                <div style={{ fontSize: 22, fontWeight: 800, color: "#1E1B4B", fontVariantNumeric: "tabular-nums", letterSpacing: "-0.3px" }}>{k.deger}</div>
                <div style={{ fontSize: 11, color: "#9CA3AF", marginTop: 4 }}>{k.alt}</div>
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
