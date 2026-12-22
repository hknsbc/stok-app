"use client";
import { fetchAllRows } from "@/lib/fetch-all";
import { useEffect, useState, useCallback } from "react";
import { supabase } from "@/lib/supabase";
import DashboardLayout from "@/components/DashboardLayout";
import { useLang } from "@/lib/LangContext";
import { useMode } from "@/lib/ModeContext";
import PetLandingPage from "@/components/pet/PetLandingPage";
import VetLandingPage from "@/components/vet/VetLandingPage";
import StokLandingPage from "@/components/stok/StokLandingPage";
import MarineLandingPage from "@/components/marine/MarineLandingPage";
import StokHome, { type SonSiparis } from "@/components/stok/StokHome";

export default function Page() {
  const { mode } = useMode();
  const [authState, setAuthState] = useState<"loading" | "authed" | "guest">("loading");

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      setAuthState(user ? "authed" : "guest");
    });
  }, []);

  if (mode === "pet" && authState === "guest") return <PetLandingPage />;
  if (mode === "pet" && authState === "loading") return <div style={{ minHeight: "100vh", background: "#F8FAFC" }} />;

  if (mode === "vet" && authState === "guest") return <VetLandingPage />;
  if (mode === "vet" && authState === "loading") return <div style={{ minHeight: "100vh", background: "#F0F9FF" }} />;

  if (mode === "stok" && authState === "guest") return <StokLandingPage />;
  if (mode === "stok" && authState === "loading") return <div style={{ minHeight: "100vh", background: "#F5F3FF" }} />;

  if (mode === "marine" && authState === "guest") return <MarineLandingPage />;
  if (mode === "marine" && authState === "loading") return <div style={{ minHeight: "100vh", background: "#F0F9FF" }} />;

  return <AnaSayfa />;
}

type KritikUrun = { id: string; name: string; stock: number; min_stock: number };

function AnaSayfa() {
  const { t, lang } = useLang();
  const { mode } = useMode();
  const [toplamCari, setToplamCari] = useState<number | null>(null);
  const [stokDegeri, setStokDegeri] = useState<number | null>(null);
  const [buAySatis, setBuAySatis] = useState<number | null>(null);
  const [lisansDurumu, setLisansDurumu] = useState<string>("...");
  const [firmaAdi, setFirmaAdi] = useState<string | null>(null);
  const [kritikUrunler, setKritikUrunler] = useState<KritikUrun[]>([]);
  const [sonSiparisler, setSonSiparisler] = useState<SonSiparis[]>([]);
  const [eFaturaBekleyen, setEFaturaBekleyen] = useState(0);
  const [subeSayisi, setSubeSayisi] = useState<number | null>(null);

  const fetchStats = useCallback(async (tid: string) => {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
      .toISOString().split("T")[0];

    const [cariRes, stokRes, satisRes] = await Promise.all([
      supabase.from("customers").select("id", { count: "exact", head: true }).eq("tenant_id", tid),
      fetchAllRows((f, t) => supabase.from("products").select("id, name, price, stock, min_stock").eq("tenant_id", tid).order("id").range(f, t)),
      fetchAllRows((f, t) => supabase.from("sales").select("total").eq("tenant_id", tid).gte("date", monthStart).order("id").range(f, t)),
    ]);

    if (cariRes.count !== null) setToplamCari(cariRes.count);

    if (stokRes.data) {
      const deger = stokRes.data.reduce(
        (acc, p) => acc + Number(p.price || 0) * Number(p.stock || 0), 0
      );
      setStokDegeri(deger);

      const kritik = stokRes.data
        .filter((p) => Number(p.stock ?? 0) <= Number(p.min_stock ?? 5))
        .sort((a, b) => Number(a.stock ?? 0) - Number(b.stock ?? 0))
        .map((p) => ({ id: p.id, name: p.name, stock: Number(p.stock ?? 0), min_stock: Number(p.min_stock ?? 5) }));
      setKritikUrunler(kritik);
    }

    if (satisRes.data) {
      const toplam = satisRes.data.reduce((acc, s) => acc + Number(s.total || 0), 0);
      setBuAySatis(toplam);
    }

    // Son siparişler (sale_group_id bazında) ve e-faturası kesilmemiş sipariş sayısı. Migration çalışmadan
    // önce sorgu hata verirse ana sayfa bozulmasın.
    const [{ data: sat, error: satErr }, { count: subeCount }] = await Promise.all([
      supabase.from("sales").select("sale_group_id, invoice_no, date, customer_id, total, vat_amount, einvoice_status")
        .eq("tenant_id", tid).not("sale_group_id", "is", null).order("created_at", { ascending: false }).limit(400),
      supabase.from("branches").select("id", { count: "exact", head: true }).eq("tenant_id", tid),
    ]);
    setSubeSayisi(subeCount ?? null);
    if (satErr || !sat) return;
    const gruplar = new Map<string, { no: string; tarih: string; cariId: string | null; toplam: number; eFatura: string }>();
    for (const s of sat) {
      const g = String(s.sale_group_id);
      const mevcut = gruplar.get(g) ?? { no: (s.invoice_no as string | null)?.trim() || g.slice(0, 8).toUpperCase(), tarih: String(s.date).split("-").reverse().join("."), cariId: s.customer_id as string | null, toplam: 0, eFatura: String(s.einvoice_status ?? "yok") };
      mevcut.toplam += Number(s.total || 0) + Number(s.vat_amount || 0);
      gruplar.set(g, mevcut);
    }
    setEFaturaBekleyen([...gruplar.values()].filter((g) => g.cariId && g.eFatura !== "gonderildi").length);
    const son = [...gruplar.entries()].slice(0, 5);
    const cariIds = [...new Set(son.map(([, g]) => g.cariId).filter((x): x is string => !!x))];
    const { data: cariler } = cariIds.length ? await supabase.from("customers").select("id, name").in("id", cariIds) : { data: [] };
    const cariAd = new Map((cariler ?? []).map((c) => [c.id as string, c.name as string]));
    setSonSiparisler(son.map(([grup, g]) => ({ grup, no: g.no, tarih: g.tarih, cari: g.cariId ? (cariAd.get(g.cariId) ?? "—") : "Carisiz", toplam: g.toplam, eFatura: g.eFatura })));
  }, []);

  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;

    const init = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      // "*": veritabanında olmayan bir kolon (örn. subscription_status) istenirse sorgu 400 döner
      // ve firma adı/istatistikler hiç yüklenmez; mevcut kolonları getirmek bunu önler.
      const { data: profile } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", user.id)
        .single();

      // Firma adı ve lisans, tenant'a bağlı olmayan (örn. yönetici) hesaplarda da görünsün
      setFirmaAdi(profile?.company_name ?? user.email ?? null);

      if (profile?.subscription_status === "active") {
        setLisansDurumu(`${t.statusActive}${profile.plan ? ` (${profile.plan})` : ""}`);
      } else if (profile?.subscription_status) {
        setLisansDurumu(profile.subscription_status);
      } else {
        setLisansDurumu(t.statusActive);
      }

      const tid = profile?.tenant_id as string | undefined;
      if (!tid) return;

      await fetchStats(tid);

      channel = supabase
        .channel("dashboard-live")
        .on("postgres_changes", { event: "*", schema: "public", table: "products", filter: `tenant_id=eq.${tid}` }, () => fetchStats(tid))
        .on("postgres_changes", { event: "*", schema: "public", table: "sales", filter: `tenant_id=eq.${tid}` }, () => fetchStats(tid))
        .on("postgres_changes", { event: "*", schema: "public", table: "customers", filter: `tenant_id=eq.${tid}` }, () => fetchStats(tid))
        .subscribe();
    };

    init();

    return () => {
      if (channel) supabase.removeChannel(channel);
    };
  }, [lang, fetchStats]);

  const locale = lang === "tr" ? "tr-TR" : "en-US";
  const fmt = (val: number | null, suffix = "") =>
    val === null ? "..." : `${val.toLocaleString(locale)}${suffix}`;

  if (mode === "stok") {
    return (
      <DashboardLayout>
        <StokHome
          lang={lang}
          firmaAdi={firmaAdi}
          toplamCari={toplamCari}
          stokDegeri={stokDegeri}
          buAySatis={buAySatis}
          lisansDurumu={lisansDurumu}
          lisansAktif={lisansDurumu.startsWith(t.statusActive)}
          kritikUrunler={kritikUrunler}
          sonSiparisler={sonSiparisler}
          eFaturaBekleyen={eFaturaBekleyen}
          subeSayisi={subeSayisi}
          labels={{
            totalCustomers: t.totalCustomers, stockValue: t.stockValue, monthlySales: t.monthlySales, licenseLabel: t.licenseLabel,
            menuCari: t.menuCari, customerDesc: t.customerDesc, menuStok: t.menuStok, stockDesc: t.stockDesc,
            menuSatislar: lang === "tr" ? "Satış Siparişleri" : "Sales Orders", salesDesc: lang === "tr" ? "Sipariş oluşturun, stoktan düşün, e-fatura kesin" : "Create orders, deduct stock, issue e-invoices", open: t.open,
          }}
        />
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div>
        <div style={{ marginBottom: 24 }}>
          <h1 style={{ fontSize: 28, fontWeight: "bold" }}>{t.dashTitle}</h1>
          {firmaAdi && (
            <p style={{ fontSize: 16, color: "#6366f1", fontWeight: "500", marginTop: 4 }}>
              {firmaAdi}
            </p>
          )}
        </div>

        <div className="stats-grid" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 16, marginBottom: 32 }}>
          <div style={{ background: "white", padding: 24, borderRadius: 12, boxShadow: "0 1px 4px rgba(0,0,0,0.08)" }}>
            <p style={{ color: "#888", fontSize: 13, marginBottom: 8 }}>{t.totalCustomers}</p>
            <p style={{ fontSize: 28, fontWeight: "bold" }}>{fmt(toplamCari)}</p>
          </div>
          <div style={{ background: "white", padding: 24, borderRadius: 12, boxShadow: "0 1px 4px rgba(0,0,0,0.08)" }}>
            <p style={{ color: "#888", fontSize: 13, marginBottom: 8 }}>{t.stockValue}</p>
            <p style={{ fontSize: 28, fontWeight: "bold", color: "#6366f1" }}>{fmt(stokDegeri, " TL")}</p>
          </div>
          <div style={{ background: "white", padding: 24, borderRadius: 12, boxShadow: "0 1px 4px rgba(0,0,0,0.08)" }}>
            <p style={{ color: "#888", fontSize: 13, marginBottom: 8 }}>{t.monthlySales}</p>
            <p style={{ fontSize: 28, fontWeight: "bold", color: "#10b981" }}>{fmt(buAySatis, " TL")}</p>
          </div>
          <div style={{ background: "white", padding: 24, borderRadius: 12, boxShadow: "0 1px 4px rgba(0,0,0,0.08)" }}>
            <p style={{ color: "#888", fontSize: 13, marginBottom: 8 }}>{t.licenseLabel}</p>
            <p style={{ fontSize: 20, fontWeight: "bold", color: lisansDurumu.startsWith(t.statusActive) ? "#10b981" : "#f59e0b" }}>
              {lisansDurumu}
            </p>
          </div>
        </div>

        <div className="stats-grid" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 16 }}>
          <a href="/cari" style={{ background: "white", padding: 24, borderRadius: 12, boxShadow: "0 1px 4px rgba(0,0,0,0.08)", textDecoration: "none", color: "inherit" }}>
            <h2 style={{ fontSize: 18, fontWeight: "bold", marginBottom: 8 }}>{t.menuCari}</h2>
            <p style={{ color: "#888", fontSize: 13 }}>{t.customerDesc}</p>
            <button style={{ marginTop: 16, padding: "8px 20px", background: "#6366f1", color: "white", border: "none", borderRadius: 8, cursor: "pointer" }}>{t.open}</button>
          </a>
          <a href="/stok" style={{ background: "white", padding: 24, borderRadius: 12, boxShadow: "0 1px 4px rgba(0,0,0,0.08)", textDecoration: "none", color: "inherit" }}>
            <h2 style={{ fontSize: 18, fontWeight: "bold", marginBottom: 8 }}>{t.menuStok}</h2>
            <p style={{ color: "#888", fontSize: 13 }}>{t.stockDesc}</p>
            <button style={{ marginTop: 16, padding: "8px 20px", background: "#6366f1", color: "white", border: "none", borderRadius: 8, cursor: "pointer" }}>{t.open}</button>
          </a>
          <a href="/satislar" style={{ background: "white", padding: 24, borderRadius: 12, boxShadow: "0 1px 4px rgba(0,0,0,0.08)", textDecoration: "none", color: "inherit" }}>
            <h2 style={{ fontSize: 18, fontWeight: "bold", marginBottom: 8 }}>{t.menuSatislar}</h2>
            <p style={{ color: "#888", fontSize: 13 }}>{t.salesDesc}</p>
            <button style={{ marginTop: 16, padding: "8px 20px", background: "#6366f1", color: "white", border: "none", borderRadius: 8, cursor: "pointer" }}>{t.open}</button>
          </a>
        </div>
      </div>
    </DashboardLayout>
  );
}
