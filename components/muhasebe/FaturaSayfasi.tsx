"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/fetch-all";
import DashboardLayout from "@/components/DashboardLayout";
import {
  Alan, BosListe, HataKutusu, Modal, OnayModal,
  btnGhost, btnPrimary, btnSmall, inputStyle, kart, td, tdSag, th, thSag,
} from "@/components/muhasebe/ui";
import { ayBaslangici, aySonu, bugun, hataMesaji, paraFmt, parseTutar, r2, tarihFmt } from "@/lib/on-muhasebe";

export type FaturaTuru = "alis" | "satis";

const CFG = {
  alis: {
    tablo: "purchases", grup: "purchase_group_id", baslik: "Alış Faturaları", yeni: "Yeni Alış Faturası",
    cari: "Tedarikçi", bos: "Bu dönemde alış faturası yok.", renk: "#d97706",
    silOnay: "Bu alış faturası silinecek ve tedarikçi bakiyesi güncellenecek. Stok miktarı otomatik düzeltilmez; gerekirse Stok sayfasından düzeltin.",
  },
  satis: {
    tablo: "sales", grup: "sale_group_id", baslik: "Satış Faturaları", yeni: "Yeni Satış Faturası",
    cari: "Müşteri", bos: "Bu dönemde satış faturası yok.", renk: "#059669",
    silOnay: "Bu satış faturası silinecek ve müşteri bakiyesi güncellenecek. Stok miktarı otomatik düzeltilmez; gerekirse Stok sayfasından düzeltin.",
  },
} as const;

const ODEME = [
  { v: "nakit", l: "Nakit" }, { v: "banka", l: "Banka" }, { v: "kredi_kart", l: "Kredi kartı" }, { v: "veresiye", l: "Veresiye (cariye yaz)" },
];
const odemeEtiket = (v: string | null | undefined) => ODEME.find((o) => o.v === v)?.l.replace(" (cariye yaz)", "") ?? "—";

type Urun = { id: string; name: string; price: number; selling_price: number; barcode: string | null };
type Cari = { id: string; name: string };
type Depo = { id: string; name: string; is_default: boolean };
type Satir = {
  id: string; product_id: string | null; customer_id: string | null; quantity: number; price: number; total: number;
  date: string; notes: string | null; invoice_no?: string | null; payment_method?: string | null; created_at: string;
};
type Fatura = {
  grup: string; tarih: string; cariId: string | null; faturaNo: string; odeme: string | null; notlar: string | null;
  satirlar: Satir[]; toplam: number; olusturma: string;
};
type Kalem = { key: number; urun: Urun | null; arama: string; qty: string; fiyat: string };

const virgul = (n: number) => String(n).replace(".", ",");

function UrunSecici({ urunler, kalem, onSec, onAra }: {
  urunler: Urun[]; kalem: Kalem; onSec: (u: Urun) => void; onAra: (v: string) => void;
}) {
  const [acik, setAcik] = useState(false);
  const sonuc = useMemo(() => {
    const q = kalem.arama.trim().toLocaleLowerCase("tr-TR");
    const liste = q ? urunler.filter((u) => u.name.toLocaleLowerCase("tr-TR").includes(q) || (u.barcode ?? "").includes(q)) : urunler;
    return liste.slice(0, 8);
  }, [urunler, kalem.arama]);

  return (
    <div style={{ position: "relative", minWidth: 200 }}>
      <input
        value={kalem.arama} placeholder="Ürün ara (ad veya barkod)" aria-label="Ürün"
        onChange={(e) => { onAra(e.target.value); setAcik(true); }}
        onFocus={() => setAcik(true)} onBlur={() => setTimeout(() => setAcik(false), 150)}
        style={{ ...inputStyle, borderColor: kalem.urun ? "#10b981" : "#ccc" }}
      />
      {acik && sonuc.length > 0 && (
        <div style={{ position: "absolute", zIndex: 20, top: "100%", left: 0, right: 0, background: "white", border: "1px solid #ddd", borderRadius: 6, maxHeight: 240, overflowY: "auto", boxShadow: "0 8px 24px rgba(0,0,0,0.15)" }}>
          {sonuc.map((u) => (
            <div key={u.id} onMouseDown={(e) => { e.preventDefault(); onSec(u); setAcik(false); }}
              style={{ padding: "8px 10px", cursor: "pointer", fontSize: 13, display: "flex", justifyContent: "space-between", gap: 8 }}>
              <span>{u.name}</span><span style={{ color: "#9ca3af" }}>{u.barcode ?? ""}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function FaturaSayfasi({ tur }: { tur: FaturaTuru }) {
  const cfg = CFG[tur];
  const alis = tur === "alis";

  const [satirlar, setSatirlar] = useState<Satir[]>([]);
  const [urunler, setUrunler] = useState<Urun[]>([]);
  const [cariler, setCariler] = useState<Cari[]>([]);
  const [depolar, setDepolar] = useState<Depo[]>([]);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState<string | null>(null);

  const [bas, setBas] = useState(ayBaslangici());
  const [bit, setBit] = useState(aySonu());
  const [fCari, setFCari] = useState("");
  const [ara, setAra] = useState("");

  const [formAcik, setFormAcik] = useState(false);
  const [fCariId, setFCariId] = useState("");
  const [fTarih, setFTarih] = useState(bugun());
  const [fNo, setFNo] = useState("");
  const [fDepo, setFDepo] = useState("");
  const [fOdeme, setFOdeme] = useState("veresiye");
  const [fNot, setFNot] = useState("");
  const [kalemler, setKalemler] = useState<Kalem[]>([]);
  const [barkod, setBarkod] = useState("");
  const [barkodMesaj, setBarkodMesaj] = useState<{ ok: boolean; text: string } | null>(null);
  const [formHata, setFormHata] = useState<string | null>(null);
  const [kaydediyor, setKaydediyor] = useState(false);
  const keyRef = useRef(1);

  const [detay, setDetay] = useState<Fatura | null>(null);
  const [silinecek, setSilinecek] = useState<Fatura | null>(null);
  const [siliniyor, setSiliniyor] = useState(false);

  const istekNo = useRef(0); // hızlı filtre değişiminde eski yanıt yenisini ezmesin
  const yukle = useCallback(async () => {
    const no = ++istekNo.current;
    setYukleniyor(true);
    setHata(null);
    const { data, error } = await fetchAllRows<Satir>((f, t) => {
      let q = supabase.from(cfg.tablo).select("*");
      if (bas) q = q.gte("date", bas);
      if (bit) q = q.lte("date", bit);
      if (fCari) q = q.eq("customer_id", fCari);
      return q.order("date", { ascending: false }).order("created_at", { ascending: false }).order("id").range(f, t);
    });
    if (no !== istekNo.current) return;
    if (error) setHata(hataMesaji(error)); else setSatirlar(data ?? []);
    setYukleniyor(false);
  }, [cfg.tablo, bas, bit, fCari]);

  useEffect(() => { yukle(); }, [yukle]);

  useEffect(() => {
    (async () => {
      const [u, c, d] = await Promise.all([
        fetchAllRows<Urun>((f, t) => supabase.from("products").select("*").order("name").order("id").range(f, t)),
        fetchAllRows<Cari>((f, t) => supabase.from("customers").select("id, name").order("name").order("id").range(f, t)),
        supabase.from("warehouses").select("id, name, is_default").order("name"),
      ]);
      // "*": kolon listesi yazılırsa (örn. barcode) olmayan kolon sorguyu 400 ile düşürür ve ürün listesi boş kalır
      if (u.data) setUrunler(u.data);
      if (c.data) setCariler(c.data);
      if (d.data) {
        setDepolar(d.data as Depo[]);
        const varsayilan = (d.data as Depo[]).find((w) => w.is_default) ?? (d.data as Depo[])[0];
        if (varsayilan) setFDepo(varsayilan.id);
      }
    })();
  }, []);

  const barkodVar = useMemo(() => urunler.some((u) => u.barcode), [urunler]);
  const cariAd = useMemo(() => new Map(cariler.map((c) => [c.id, c.name])), [cariler]);
  const urunAd = useMemo(() => new Map(urunler.map((u) => [u.id, u.name])), [urunler]);

  // Aynı fatura grubundaki satırlar tek faturada toplanır
  const faturalar = useMemo<Fatura[]>(() => {
    const m = new Map<string, Fatura>();
    for (const s of satirlar) {
      const g = (s as unknown as Record<string, string>)[cfg.grup];
      let f = m.get(g);
      if (!f) {
        f = { grup: g, tarih: s.date, cariId: s.customer_id, faturaNo: s.invoice_no?.trim() || g.slice(0, 8).toUpperCase(),
          odeme: s.payment_method ?? null, notlar: s.notes, satirlar: [], toplam: 0, olusturma: s.created_at };
        m.set(g, f);
      }
      f.satirlar.push(s);
      f.toplam = r2(f.toplam + Number(s.total));
    }
    return [...m.values()];
  }, [satirlar, cfg.grup]);

  const gorunen = useMemo(() => {
    const q = ara.trim().toLocaleLowerCase("tr-TR");
    if (!q) return faturalar;
    return faturalar.filter((f) => f.faturaNo.toLocaleLowerCase("tr-TR").includes(q) || (cariAd.get(f.cariId ?? "") ?? "").toLocaleLowerCase("tr-TR").includes(q));
  }, [faturalar, ara, cariAd]);

  const genelToplam = useMemo(() => r2(gorunen.reduce((a, f) => a + f.toplam, 0)), [gorunen]);

  // ── Yeni fatura formu ────────────────────────────────────────────────────
  const yeniKalem = (): Kalem => ({ key: keyRef.current++, urun: null, arama: "", qty: "1", fiyat: "" });
  const varsayilanFiyat = (u: Urun) => (alis ? Number(u.price) : Number(u.selling_price) || Number(u.price));

  const yeniAc = () => {
    setFCariId(fCari); setFTarih(bugun()); setFNo(""); setFNot(""); setFOdeme(alis ? "veresiye" : "nakit");
    setKalemler([yeniKalem()]); setBarkod(""); setBarkodMesaj(null); setFormHata(null);
    setFormAcik(true);
  };

  const kalemGuncelle = (key: number, yama: Partial<Kalem>) =>
    setKalemler((k) => k.map((x) => (x.key === key ? { ...x, ...yama } : x)));

  const urunSec = (key: number, u: Urun) =>
    kalemGuncelle(key, { urun: u, arama: u.name, fiyat: virgul(varsayilanFiyat(u)) });

  const urunEkle = (u: Urun) =>
    setKalemler((k) => {
      const var_ = k.find((x) => x.urun?.id === u.id);
      if (var_) return k.map((x) => (x === var_ ? { ...x, qty: String((Number(x.qty) || 0) + 1) } : x));
      const bos = k.find((x) => !x.urun && !x.arama.trim());
      const satir: Kalem = { key: bos?.key ?? keyRef.current++, urun: u, arama: u.name, qty: "1", fiyat: virgul(varsayilanFiyat(u)) };
      return bos ? k.map((x) => (x === bos ? satir : x)) : [...k, satir];
    });

  const barkodEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const v = barkod.trim();
    if (!v) return;
    const u = urunler.find((x) => x.barcode === v);
    if (u) { urunEkle(u); setBarkodMesaj({ ok: true, text: `${u.name} eklendi` }); }
    else setBarkodMesaj({ ok: false, text: `Barkod bulunamadı: ${v}` });
    setBarkod("");
    setTimeout(() => setBarkodMesaj(null), 2500);
  };

  const kalemToplam = (k: Kalem) => {
    const q = Number(k.qty);
    const f = parseTutar(k.fiyat);
    return Number.isInteger(q) && q > 0 && f >= 0 ? r2(q * f) : 0;
  };
  const formToplam = useMemo(() => r2(kalemler.reduce((a, k) => a + kalemToplam(k), 0)), [kalemler]);

  const kaydet = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormHata(null);
    if (!fTarih) return setFormHata("Tarih zorunludur.");
    if (!fDepo) return setFormHata("Depo seçiniz.");
    if (alis && !fCariId) return setFormHata("Alış faturası için tedarikçi (cari) seçiniz.");
    if (!alis && fOdeme === "veresiye" && !fCariId) return setFormHata("Veresiye satış için müşteri (cari) seçiniz.");

    const dolu = kalemler.filter((k) => k.urun || k.arama.trim());
    if (dolu.length === 0) return setFormHata("En az bir ürün satırı ekleyiniz.");
    const items: Record<string, unknown>[] = [];
    for (const [i, k] of dolu.entries()) {
      const no = i + 1;
      if (!k.urun) return setFormHata(`${no}. satır: listeden bir ürün seçiniz.`);
      const q = Number(k.qty);
      if (!Number.isInteger(q) || q <= 0) return setFormHata(`${no}. satır: miktar sıfırdan büyük tam sayı olmalıdır.`);
      const f = parseTutar(k.fiyat);
      if (!(f > 0)) return setFormHata(`${no}. satır: birim fiyat sıfırdan büyük olmalıdır (örn. 1.234,56).`);
      items.push(alis
        ? { product_id: k.urun.id, quantity: q, price: r2(f) }
        : { product_id: k.urun.id, quantity: q, price: r2(f), cost: Number(k.urun.price) || 0 });
    }

    setKaydediyor(true);
    const no = fNo.trim();
    let hataObj: { code?: string; message?: string } | null = null;
    if (alis) {
      const { error } = await supabase.rpc("record_purchase_invoice", {
        p_warehouse: fDepo, p_customer: fCariId, p_items: items, p_date: fTarih, p_invoice_no: no || null, p_notes: fNot.trim() || null,
      });
      hataObj = error;
    } else {
      const { data: grup, error } = await supabase.rpc("record_sale", {
        p_warehouse: fDepo, p_payment_method: fOdeme, p_items: items, p_customer: fCariId || null, p_date: fTarih,
        p_notes: fNot.trim() || null, p_reference: "satis_faturasi",
      });
      hataObj = error;
      if (!error && no && grup) {
        const { error: e2 } = await supabase.from("sales").update({ invoice_no: no }).eq("sale_group_id", grup);
        if (e2) hataObj = { message: `Fatura kaydedildi ancak fatura no yazılamadı: ${e2.message}` };
      }
    }
    setKaydediyor(false);
    if (hataObj) return setFormHata(hataMesaji(hataObj));
    setFormAcik(false);
    yukle();
  };

  const sil = async () => {
    if (!silinecek) return;
    setSiliniyor(true);
    const { error } = await supabase.from(cfg.tablo).delete().eq(cfg.grup, silinecek.grup);
    setSiliniyor(false);
    setSilinecek(null);
    if (error) setHata(hataMesaji(error)); else yukle();
  };

  const kolon = alis ? 7 : 8;

  return (
    <DashboardLayout>
      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 12 }}>
          <h1 style={{ fontSize: 28, fontWeight: "bold", margin: 0 }}>{cfg.baslik}</h1>
          <button onClick={yeniAc} style={btnPrimary}>+ {cfg.yeni}</button>
        </div>

        <div style={{ ...kart, padding: 16, marginBottom: 16, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
          <Alan etiket="Başlangıç"><input type="date" value={bas} onChange={(e) => setBas(e.target.value)} style={inputStyle} /></Alan>
          <Alan etiket="Bitiş"><input type="date" value={bit} onChange={(e) => setBit(e.target.value)} style={inputStyle} /></Alan>
          <Alan etiket={cfg.cari}>
            <select value={fCari} onChange={(e) => setFCari(e.target.value)} style={inputStyle}>
              <option value="">Tümü</option>
              {cariler.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Alan>
          <Alan etiket="Ara"><input placeholder="Fatura no veya cari" value={ara} onChange={(e) => setAra(e.target.value)} style={inputStyle} /></Alan>
        </div>

        <HataKutusu mesaj={hata} />

        <div className="table-scroll" style={kart}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 760 }}>
            <thead>
              <tr>
                <th style={th}>Tarih</th><th style={th}>Fatura no</th><th style={th}>{cfg.cari}</th><th style={th}>Kalemler</th>
                {!alis && <th style={th}>Ödeme</th>}
                <th style={thSag}>Toplam</th><th style={th}>İşlem</th>
              </tr>
            </thead>
            <tbody>
              {yukleniyor && <BosListe mesaj="Yükleniyor…" colSpan={kolon} />}
              {!yukleniyor && gorunen.length === 0 && <BosListe mesaj={cfg.bos} colSpan={kolon} />}
              {!yukleniyor && gorunen.map((f) => (
                <tr key={f.grup}>
                  <td style={td}>{tarihFmt(f.tarih)}</td>
                  <td style={{ ...td, fontWeight: 600 }}>{f.faturaNo}</td>
                  <td style={td}>{f.cariId ? (cariAd.get(f.cariId) ?? "—") : <span style={{ color: "#9ca3af" }}>Carisiz</span>}</td>
                  <td style={{ ...td, maxWidth: 300, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                    title={f.satirlar.map((s) => `${urunAd.get(s.product_id ?? "") ?? "Ürün"} ×${s.quantity}`).join(", ")}>
                    {f.satirlar.map((s) => `${urunAd.get(s.product_id ?? "") ?? "Ürün"} ×${s.quantity}`).join(", ")}
                  </td>
                  {!alis && <td style={td}>{odemeEtiket(f.odeme)}</td>}
                  <td style={{ ...tdSag, fontWeight: 700, color: cfg.renk }}>{paraFmt(f.toplam)}</td>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>
                    <button onClick={() => setDetay(f)} style={{ ...btnSmall("#2563eb"), marginRight: 6 }}>Detay</button>
                    <button onClick={() => setSilinecek(f)} style={btnSmall("#dc2626")}>Sil</button>
                  </td>
                </tr>
              ))}
            </tbody>
            {!yukleniyor && gorunen.length > 0 && (
              <tfoot>
                <tr>
                  <td colSpan={alis ? 4 : 5} style={{ ...td, fontWeight: 700, textAlign: "right" }}>Toplam ({gorunen.length} fatura)</td>
                  <td style={{ ...tdSag, fontWeight: 700, color: cfg.renk }}>{paraFmt(genelToplam)}</td>
                  <td style={td} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {formAcik && (
        <Modal baslik={cfg.yeni} onClose={() => setFormAcik(false)} genislik={980}>
          <form onSubmit={kaydet}>
            <HataKutusu mesaj={formHata} />
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 12, marginBottom: 14 }}>
              <Alan etiket={`${cfg.cari}${alis || fOdeme === "veresiye" ? " *" : " (opsiyonel)"}`}>
                <select value={fCariId} onChange={(e) => setFCariId(e.target.value)} style={inputStyle}>
                  <option value="">{alis ? "Seçiniz" : "Cari seçilmedi"}</option>
                  {cariler.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </Alan>
              <Alan etiket="Fatura tarihi *"><input type="date" value={fTarih} onChange={(e) => setFTarih(e.target.value)} style={inputStyle} required /></Alan>
              <Alan etiket="Fatura no"><input value={fNo} onChange={(e) => setFNo(e.target.value)} style={inputStyle} placeholder="Boşsa otomatik" /></Alan>
              <Alan etiket="Depo *">
                <select value={fDepo} onChange={(e) => setFDepo(e.target.value)} style={inputStyle}>
                  <option value="">Seçiniz</option>
                  {depolar.map((w) => <option key={w.id} value={w.id}>{w.name}{w.is_default ? " (varsayılan)" : ""}</option>)}
                </select>
              </Alan>
              {!alis && (
                <Alan etiket="Ödeme">
                  <select value={fOdeme} onChange={(e) => setFOdeme(e.target.value)} style={inputStyle}>
                    {ODEME.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
                  </select>
                </Alan>
              )}
            </div>

            {barkodVar && <div style={{ background: "#f9fafb", borderRadius: 10, padding: 12, marginBottom: 10, border: "1px dashed #c7d2fe" }}>
              <input value={barkod} onChange={(e) => setBarkod(e.target.value)} onKeyDown={barkodEnter} autoComplete="off"
                placeholder="🔖 Barkodu okutun ve Enter'a basın (ürün satıra eklenir)" aria-label="Barkod"
                style={{ ...inputStyle, borderColor: "#6366f1" }} />
              {barkodMesaj && <p style={{ margin: "6px 0 0", fontSize: 12, fontWeight: 600, color: barkodMesaj.ok ? "#059669" : "#dc2626" }}>{barkodMesaj.ok ? "✓" : "✗"} {barkodMesaj.text}</p>}
            </div>}

            <div className="table-scroll" style={{ border: "1px solid #e5e7eb", borderRadius: 8, overflow: "visible" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 640 }}>
                <thead>
                  <tr><th style={th}>Ürün</th><th style={{ ...thSag, width: 90 }}>Miktar</th><th style={{ ...thSag, width: 130 }}>Birim fiyat (₺)</th><th style={{ ...thSag, width: 130 }}>Tutar</th><th style={{ ...th, width: 40 }} /></tr>
                </thead>
                <tbody>
                  {kalemler.map((k) => (
                    <tr key={k.key}>
                      <td style={td}>
                        <UrunSecici urunler={urunler} kalem={k} onSec={(u) => urunSec(k.key, u)}
                          onAra={(v) => kalemGuncelle(k.key, { arama: v, ...(k.urun && v !== k.urun.name ? { urun: null } : {}) })} />
                      </td>
                      <td style={td}><input type="number" min={1} step={1} value={k.qty} onChange={(e) => kalemGuncelle(k.key, { qty: e.target.value })} style={{ ...inputStyle, textAlign: "right" }} aria-label="Miktar" /></td>
                      <td style={td}><input inputMode="decimal" value={k.fiyat} placeholder="0,00" onChange={(e) => kalemGuncelle(k.key, { fiyat: e.target.value })} style={{ ...inputStyle, textAlign: "right" }} aria-label="Birim fiyat" /></td>
                      <td style={{ ...tdSag, fontWeight: 600 }}>{paraFmt(kalemToplam(k))}</td>
                      <td style={td}>
                        <button type="button" aria-label="Satırı sil" onClick={() => setKalemler((l) => (l.length > 1 ? l.filter((x) => x.key !== k.key) : [yeniKalem()]))}
                          style={{ background: "none", border: "none", color: "#ef4444", cursor: "pointer", fontSize: 16 }}>✕</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap", marginTop: 12 }}>
              <button type="button" onClick={() => setKalemler((k) => [...k, yeniKalem()])} style={btnGhost}>+ Satır ekle</button>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: 13, color: "#6b7280" }}>Genel toplam</div>
                <div style={{ fontSize: 26, fontWeight: 800, color: cfg.renk, fontVariantNumeric: "tabular-nums" }}>{paraFmt(formToplam)}</div>
              </div>
            </div>

            <div style={{ marginTop: 12 }}>
              <Alan etiket="Açıklama"><input value={fNot} onChange={(e) => setFNot(e.target.value)} style={inputStyle} /></Alan>
            </div>

            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 16 }}>
              <button type="button" onClick={() => setFormAcik(false)} style={btnGhost}>Vazgeç</button>
              <button type="submit" disabled={kaydediyor} style={{ ...btnPrimary, opacity: kaydediyor ? 0.6 : 1 }}>{kaydediyor ? "Kaydediliyor…" : "Faturayı Kaydet"}</button>
            </div>
          </form>
        </Modal>
      )}

      {detay && (
        <Modal baslik={`${alis ? "Alış" : "Satış"} Faturası — ${detay.faturaNo}`} onClose={() => setDetay(null)} genislik={720}>
          <div style={{ fontSize: 13, color: "#374151", marginBottom: 12, lineHeight: 1.7 }}>
            <div>{cfg.cari}: <strong>{detay.cariId ? (cariAd.get(detay.cariId) ?? "—") : "Carisiz"}</strong></div>
            <div>Tarih: {tarihFmt(detay.tarih)}{!alis ? ` · Ödeme: ${odemeEtiket(detay.odeme)}` : ""}</div>
            {detay.notlar && <div>Açıklama: {detay.notlar}</div>}
          </div>
          <div className="table-scroll" style={{ border: "1px solid #e5e7eb", borderRadius: 8 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 480 }}>
              <thead><tr><th style={th}>Ürün</th><th style={thSag}>Miktar</th><th style={thSag}>Birim fiyat</th><th style={thSag}>Tutar</th></tr></thead>
              <tbody>
                {detay.satirlar.map((s) => (
                  <tr key={s.id}>
                    <td style={td}>{urunAd.get(s.product_id ?? "") ?? "Ürün"}</td>
                    <td style={tdSag}>{s.quantity}</td>
                    <td style={tdSag}>{paraFmt(s.price)}</td>
                    <td style={{ ...tdSag, fontWeight: 600 }}>{paraFmt(s.total)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={3} style={{ ...td, textAlign: "right", fontWeight: 700 }}>Genel toplam</td><td style={{ ...tdSag, fontWeight: 800, color: cfg.renk }}>{paraFmt(detay.toplam)}</td></tr></tfoot>
            </table>
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 14 }}>
            {!alis && <Link href={`/stok/fis/${detay.grup}`} style={{ ...btnGhost, textDecoration: "none" }}>🧾 Fiş</Link>}
            {detay.cariId && <Link href={`/on-muhasebe/cariler/${detay.cariId}`} style={{ ...btnGhost, textDecoration: "none" }}>Cari hesap</Link>}
            <button onClick={() => setDetay(null)} style={btnPrimary}>Kapat</button>
          </div>
        </Modal>
      )}

      {silinecek && <OnayModal mesaj={cfg.silOnay} onEvet={sil} onHayir={() => setSilinecek(null)} mesgul={siliniyor} />}
    </DashboardLayout>
  );
}
