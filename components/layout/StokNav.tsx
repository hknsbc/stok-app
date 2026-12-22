"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  LayoutDashboard, ShoppingCart, Truck, Package, ArrowLeftRight, ClipboardList, Warehouse, Building2, Users, Wallet,
  Receipt, Landmark, BarChart3, UserCheck, Settings, CreditCard, ChevronDown, Search, HandCoins, Banknote, BookUser, X,
} from "lucide-react";

type Item = { label: string; href: string; icon: React.ComponentType<{ size?: number }>; match: (p: string) => boolean };
type Group = { id: string; title: string; items: Item[] };

const is = (...prefixes: string[]) => (p: string) => prefixes.some((x) => p === x || p.startsWith(`${x}/`));

// Sol menü: ERP modülleri iş akışına göre gruplanır (satış → satın alma → stok → finans → raporlar → yönetim).
const ANA: Item = { label: "Ana Sayfa", href: "/", icon: LayoutDashboard, match: (p) => p === "/" };

const GROUPS: Group[] = [
  { id: "satis", title: "Satış", items: [
    { label: "Satış Siparişleri", href: "/satislar", icon: ShoppingCart, match: is("/satislar") },
    { label: "Personel ve Prim", href: "/stok/personel", icon: UserCheck, match: is("/stok/personel") },
    { label: "Tahsilatlar", href: "/on-muhasebe/tahsilatlar", icon: HandCoins, match: is("/on-muhasebe/tahsilatlar") },
  ] },
  { id: "alis", title: "Satın Alma", items: [
    { label: "Alış Faturaları", href: "/alislar", icon: Truck, match: is("/alislar") },
    { label: "Ödemeler", href: "/on-muhasebe/odemeler", icon: Banknote, match: is("/on-muhasebe/odemeler") },
  ] },
  { id: "stok", title: "Stok ve Depo", items: [
    { label: "Stok Kartları", href: "/stok", icon: Package, match: (p) => p === "/stok" || is("/stok/ekle", "/stok/duzenle")(p) },
    { label: "Stok Giriş / Çıkış", href: "/stok/giris-cikis", icon: ArrowLeftRight, match: is("/stok/giris-cikis") },
    { label: "Stok Hareketleri", href: "/stok/hareketler", icon: ClipboardList, match: is("/stok/hareketler") },
    { label: "Depolar ve Transfer", href: "/stok/depolar", icon: Warehouse, match: is("/stok/depolar") },
  ] },
  { id: "cari", title: "Cari ve Finans", items: [
    { label: "Cari Kartlar", href: "/cari", icon: BookUser, match: is("/cari") },
    { label: "Cari Bakiyeler", href: "/on-muhasebe/cariler", icon: Users, match: is("/on-muhasebe/cariler") },
    { label: "Giderler", href: "/on-muhasebe/giderler", icon: Receipt, match: is("/on-muhasebe/giderler") },
    { label: "Kasa ve Banka", href: "/on-muhasebe/kasa-banka", icon: Landmark, match: is("/on-muhasebe/kasa-banka") },
    { label: "Günlük Kasa", href: "/stok/kasa", icon: Wallet, match: is("/stok/kasa") },
  ] },
  { id: "rapor", title: "Raporlar", items: [
    { label: "Raporlar", href: "/raporlar", icon: BarChart3, match: is("/raporlar") },
  ] },
  { id: "yonetim", title: "Yönetim", items: [
    { label: "Şubeler", href: "/stok/subeler", icon: Building2, match: is("/stok/subeler") },
    { label: "Ayarlar", href: "/ayarlar", icon: Settings, match: is("/ayarlar") },
    { label: "Abonelik ve Lisans", href: "/abonelik", icon: CreditCard, match: is("/abonelik") },
  ] },
];

const STORE_KEY = "sp_nav_kapali";
// Sayfa geçişlerinde (her sayfa menüyü yeniden kurar) kapalı gruplar modül seviyesinde saklanır.
let kapaliCache: string[] | null = null;
const oku = (): string[] => {
  if (kapaliCache) return kapaliCache;
  try { kapaliCache = JSON.parse(localStorage.getItem(STORE_KEY) ?? "[]") as string[]; } catch { kapaliCache = []; }
  return kapaliCache;
};
const yaz = (v: string[]) => { kapaliCache = v; try { localStorage.setItem(STORE_KEY, JSON.stringify(v)); } catch { /* depolama yoksa oturum boyunca bellekte kalır */ } };

export default function StokNav({ pathname, onNavigate, primary, text }: { pathname: string; onNavigate: () => void; primary: string; text: string }) {
  const [kapali, setKapali] = useState<string[]>(kapaliCache ?? []);
  const [ara, setAra] = useState("");
  // localStorage yalnızca tarayıcıda okunur; ilk çizim sunucuyla aynı kalsın diye mount sonrası uygulanır.
  useEffect(() => { setKapali(oku()); }, []);

  const toggle = (id: string) => setKapali((k) => { const y = k.includes(id) ? k.filter((x) => x !== id) : [...k, id]; yaz(y); return y; });

  const q = ara.trim().toLocaleLowerCase("tr-TR");
  const sonuc = useMemo(() => (q ? [ANA, ...GROUPS.flatMap((g) => g.items)].filter((i) => i.label.toLocaleLowerCase("tr-TR").includes(q)) : []), [q]);

  const link = (item: Item, ic = false) => {
    const active = item.match(pathname);
    const Icon = item.icon;
    return (
      <Link key={item.href} href={item.href} onClick={onNavigate} aria-current={active ? "page" : undefined}
        className={`sp-navitem${active ? " sp-active" : ""}`}
        style={{
          display: "flex", alignItems: "center", gap: 11, padding: ic ? "7px 12px 7px 14px" : "9px 12px", borderRadius: 8, marginBottom: 2,
          background: active ? primary : "transparent", color: text, textDecoration: "none", fontSize: 13.5, fontWeight: active ? 600 : 400, whiteSpace: "nowrap",
        }}>
        <Icon size={16} />
        <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{item.label}</span>
      </Link>
    );
  };

  return (
    <div>
      <div style={{ position: "relative", margin: "2px 4px 10px" }}>
        <Search size={14} style={{ position: "absolute", left: 10, top: 9, opacity: 0.55, pointerEvents: "none" }} />
        <input value={ara} onChange={(e) => setAra(e.target.value)} placeholder="Menüde ara…" aria-label="Menüde ara"
          style={{ width: "100%", boxSizing: "border-box", padding: "7px 28px 7px 30px", borderRadius: 8, border: "1px solid rgba(255,255,255,0.16)", background: "rgba(255,255,255,0.07)", color: text, fontSize: 13, outline: "none" }} />
        {ara && (
          <button type="button" onClick={() => setAra("")} aria-label="Aramayı temizle"
            style={{ position: "absolute", right: 6, top: 6, background: "none", border: "none", color: text, opacity: 0.6, cursor: "pointer", padding: 2, display: "flex" }}>
            <X size={14} />
          </button>
        )}
      </div>

      {q ? (
        sonuc.length > 0 ? sonuc.map((i) => link(i)) : <p style={{ fontSize: 12, opacity: 0.6, padding: "6px 12px" }}>Sonuç yok</p>
      ) : (
        <>
          {link(ANA)}
          {GROUPS.map((g) => {
            const iceriyor = g.items.some((i) => i.match(pathname));
            const acik = iceriyor || !kapali.includes(g.id);
            return (
              <div key={g.id} style={{ marginTop: 10 }}>
                <button type="button" onClick={() => toggle(g.id)} aria-expanded={acik} disabled={iceriyor}
                  style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", background: "none", border: "none", color: text, opacity: 0.55,
                    fontSize: 10.5, fontWeight: 700, letterSpacing: "0.09em", textTransform: "uppercase", padding: "4px 12px", cursor: iceriyor ? "default" : "pointer", font: "inherit" }}>
                  <span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: "0.09em" }}>{g.title}</span>
                  {!iceriyor && <ChevronDown size={12} style={{ transition: "transform .2s", transform: acik ? "none" : "rotate(-90deg)" }} />}
                </button>
                {acik && <div style={{ marginTop: 2 }}>{g.items.map((i) => link(i, true))}</div>}
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}
