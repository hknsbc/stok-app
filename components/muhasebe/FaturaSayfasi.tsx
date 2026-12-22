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
import { satirPrimi } from "@/lib/prim";
import { ayBaslangici, aySonu, bugun, hataMesaji, paraFmt, parseTutar, r2, tarihFmt, varsayilanDepoyuGaranti } from "@/lib/on-muhasebe";

export type FaturaTuru = "alis" | "satis";

const CFG = {
  alis: {
    tablo: "purchases", grup: "purchase_group_id", baslik: "Alış Faturaları", yeni: "Yeni Alış Faturası",
    cari: "Tedarikçi", bos: "Bu dönemde alış faturası yok.", renk: "#d97706",
    odemeTablo: "odemeler", odemeKolon: "alis_id", odemeSayfa: "odemeler", odemeBtn: "Ödeme Yap",
    silOnay: "Bu alış faturası silinecek: tedarikçi bakiyesi güncellenir ve faturadaki adetler stoktan geri düşülür. Ürünler zaten satıldıysa (stok yetmezse) silinemez.",
    iptalRpc: "cancel_purchase_invoice",
  },
  satis: {
    tablo: "sales", grup: "sale_group_id", baslik: "Satış Siparişleri", yeni: "Sipariş Oluştur",
    cari: "Müşteri", bos: "Bu dönemde satış siparişi yok.", renk: "#059669",
    odemeTablo: "tahsilatlar", odemeKolon: "satis_group_id", odemeSayfa: "tahsilatlar", odemeBtn: "Tahsilat Al",
    silOnay: "Bu satış siparişi silinecek: müşteri bakiyesi güncellenir ve siparişteki adetler stoğa geri eklenir. E-faturası kesilmiş sipariş silinemez.",
    iptalRpc: "cancel_sale_order",
  },
} as const;

const ODEME = [
  { v: "nakit", l: "Nakit" }, { v: "banka", l: "Banka" }, { v: "kredi_kart", l: "Kredi kartı" }, { v: "veresiye", l: "Veresiye (cariye yaz)" },
];
const odemeEtiket = (v: string | null | undefined) => ODEME.find((o) => o.v === v)?.l.replace(" (cariye yaz)", "") ?? "—";
// Peşin ödeme türüne uygun hesap türü: nakit → kasa, banka → banka, kredi kartı → pos
const HESAP_TURU: Record<string, string> = { nakit: "kasa", banka: "banka", kredi_kart: "pos" };

type Urun = { id: string; stock_no?: string | null; name: string; price: number; selling_price: number; stock?: number | null; vat_rate?: number | null; barcode?: string | null; is_active?: boolean | null };
type Cari = { id: string; name: string };
type Depo = { id: string; name: string; is_default: boolean; address?: string | null; district?: string | null; city?: string | null };
type Personel = { id: string; name: string; commission_rate: number; is_active: boolean };
const depoAdresi = (d?: Depo) => (d ? [d.address, [d.district, d.city].filter(Boolean).join(" / ")].filter(Boolean).join(", ") : "");
type Kasa = { id: string; ad: string; tur: string };
type Satir = {
  id: string; product_id: string | null; customer_id: string | null; quantity: number; price: number; total: number;
  date: string; notes: string | null; invoice_no?: string | null; payment_method?: string | null; created_at: string;
  vat_rate?: number | null; vat_amount?: number | null;
  einvoice_status?: string | null; einvoice_no?: string | null; einvoice_error?: string | null;
  staff_id?: string | null; commission_rate?: number | null;
};
type Fatura = {
  grup: string; tarih: string; cariId: string | null; faturaNo: string; odeme: string | null; notlar: string | null;
  satirlar: Satir[]; matrah: number; kdv: number; toplam: number; odenen: number; kalan: number; olusturma: string;
  eFatura: string; eFaturaNo: string | null; eFaturaHata: string | null;
  personelId: string | null; prim: number;
};
type Kalem = { key: number; urun: Urun | null; arama: string; qty: string; fiyat: string; kdv: string };
const KDV_ORANLARI = ["0", "1", "10", "20"];

const virgul = (n: number) => String(n).replace(".", ",");
const durumOf = (f: Fatura) => (f.kalan <= 0 ? "Ödendi" : f.odenen > 0 ? "Kısmi" : "Açık");
const DURUM_RENK = { Ödendi: "#059669", Kısmi: "#d97706", Açık: "#dc2626" } as const;

const EFATURA_RENK: Record<string, [string, string]> = {
  yok: ["#6b7280", "Kesilmedi"], gonderildi: ["#7c3aed", "Gönderildi"], hata: ["#dc2626", "Hata"],
};
function EFaturaRozet({ f }: { f: Fatura }) {
  const [renk, etiket] = EFATURA_RENK[f.eFatura] ?? EFATURA_RENK.yok;
  return (
    <span title={f.eFatura === "hata" ? (f.eFaturaHata ?? "") : (f.eFaturaNo ?? "")}
      style={{ background: `${renk}1a`, color: renk, padding: "2px 10px", borderRadius: 20, fontSize: 11, fontWeight: 700, whiteSpace: "nowrap" }}>
      {etiket}{f.eFatura === "gonderildi" && f.eFaturaNo ? ` · ${f.eFaturaNo}` : ""}
    </span>
  );
}

function UrunSecici({ urunler, kalem, onSec, onAra }: {
  urunler: Urun[]; kalem: Kalem; onSec: (u: Urun) => void; onAra: (v: string) => void;
}) {
  const [acik, setAcik] = useState(false);
  const sonuc = useMemo(() => {
    const q = kalem.arama.trim().toLocaleLowerCase("tr-TR");
    const liste = q
      ? urunler.filter((u) => u.name.toLocaleLowerCase("tr-TR").includes(q) || (u.stock_no ?? "").toLocaleLowerCase("tr-TR").includes(q) || (u.barcode ?? "").toLocaleLowerCase("tr-TR").includes(q))
      : urunler;
    return liste.slice(0, 8);
  }, [urunler, kalem.arama]);

  return (
    <div style={{ position: "relative", minWidth: 220 }}>
      <input
        value={kalem.arama} placeholder="Stok no, barkod veya ürün adı ara" aria-label="Ürün"
        onChange={(e) => { onAra(e.target.value); setAcik(true); }}
        onFocus={() => setAcik(true)} onBlur={() => setTimeout(() => setAcik(false), 150)}
        style={{ ...inputStyle, borderColor: kalem.urun ? "#10b981" : "#ccc" }}
      />
      {acik && sonuc.length > 0 && (
        <div style={{ position: "absolute", zIndex: 20, top: "100%", left: 0, right: 0, background: "white", border: "1px solid #ddd", borderRadius: 6, maxHeight: 240, overflowY: "auto", boxShadow: "0 8px 24px rgba(0,0,0,0.15)" }}>
          {sonuc.map((u) => (
            <div key={u.id} onMouseDown={(e) => { e.preventDefault(); onSec(u); setAcik(false); }}
              style={{ padding: "8px 10px", cursor: "pointer", fontSize: 13, display: "flex", justifyContent: "space-between", gap: 8 }}>
              <span>{u.stock_no ? <span style={{ color: "#6b7280", fontFamily: "monospace" }}>{u.stock_no} · </span> : null}{u.name}</span>
              <span style={{ color: "#9ca3af", whiteSpace: "nowrap" }}>Stok: {Number(u.stock ?? 0)}</span>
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
  const [personeller, setPersoneller] = useState<Personel[]>([]);
  const [fPersonel, setFPersonel] = useState("");
  const [kasalar, setKasalar] = useState<Kasa[]>([]);
  const [odemeToplamlari, setOdemeToplamlari] = useState<Map<string, number>>(new Map());
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState<string | null>(null);
  const [basari, setBasari] = useState<string | null>(null);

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
  const [fKasa, setFKasa] = useState("");
  const [fNot, setFNot] = useState("");
  const [kalemler, setKalemler] = useState<Kalem[]>([]);
  const [formHata, setFormHata] = useState<string | null>(null);
  const [kaydediyor, setKaydediyor] = useState(false);
  const keyRef = useRef(1);

  const [detay, setDetay] = useState<Fatura | null>(null);
  const [silinecek, setSilinecek] = useState<Fatura | null>(null);
  const [eFaturaGrup, setEFaturaGrup] = useState<string | null>(null); // e-fatura kesilen sipariş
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

  // Faturaya bağlı tahsilat / ödemeler (karşılıksız çek/senet sayılmaz): kalan tutar otomatik düşer
  const odemeleriYukle = useCallback(async () => {
    const { data } = await fetchAllRows<Record<string, unknown>>((f, t) =>
      supabase.from(cfg.odemeTablo).select(`${cfg.odemeKolon}, tutar, cek_durumu`).is("deleted_at", null)
        .not(cfg.odemeKolon, "is", null).order("id").range(f, t));
    const m = new Map<string, number>();
    for (const r of data ?? []) {
      if (r.cek_durumu === "karsiliksiz") continue;
      const g = String(r[cfg.odemeKolon]);
      m.set(g, r2((m.get(g) ?? 0) + Number(r.tutar)));
    }
    setOdemeToplamlari(m);
  }, [cfg.odemeTablo, cfg.odemeKolon]);

  const urunleriYukle = useCallback(async () => {
    // "*": olmayan bir kolon istenirse sorgu 400 döner ve ürün listesi boş kalır
    const { data } = await fetchAllRows<Urun>((f, t) => supabase.from("products").select("*").order("name").order("id").range(f, t));
    if (data) setUrunler(data);
  }, []);

  useEffect(() => {
    (async () => {
      const [c, d, k] = await Promise.all([
        fetchAllRows<Cari>((f, t) => supabase.from("customers").select("id, name").order("name").order("id").range(f, t)),
        supabase.from("warehouses").select("*").order("name"),
        supabase.from("kasa_banka_hesaplari").select("id, ad, tur").is("deleted_at", null).order("ad"),
      ]);
      // Personel tablosu yoksa (migration çalışmadıysa) liste boş kalır ve personel alanı gizlenir
      if (!alis) {
        const pr = await supabase.from("staff").select("id, name, commission_rate, is_active").order("name");
        setPersoneller((pr.data ?? []) as Personel[]);
      }
      if (c.data) setCariler(c.data);
      if (k.data) setKasalar(k.data as Kasa[]);
      if (d.data) {
        setDepolar(d.data as Depo[]);
        const varsayilan = (d.data as Depo[]).find((w) => w.is_default) ?? (d.data as Depo[])[0];
        if (varsayilan) setFDepo(varsayilan.id);
      }
    })();
    urunleriYukle();
    odemeleriYukle();
  }, [urunleriYukle, odemeleriYukle]);

  // Pasif stok kartları yeni fatura/siparişte seçilemez (eski kayıtlarda adları görünmeye devam eder)
  const aktifUrunler = useMemo(() => urunler.filter((u) => u.is_active !== false), [urunler]);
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
          odeme: s.payment_method ?? null, notlar: s.notes, satirlar: [], matrah: 0, kdv: 0, toplam: 0, odenen: 0, kalan: 0, olusturma: s.created_at,
          eFatura: s.einvoice_status ?? "yok", eFaturaNo: s.einvoice_no ?? null, eFaturaHata: s.einvoice_error ?? null,
          personelId: s.staff_id ?? null, prim: 0 };
        m.set(g, f);
      }
      f.satirlar.push(s);
      f.matrah = r2(f.matrah + Number(s.total));
      f.prim = r2(f.prim + satirPrimi(s));
      f.kdv = r2(f.kdv + Number(s.vat_amount ?? 0));
      f.toplam = r2(f.matrah + f.kdv); // KDV dahil: müşteriden tahsil / tedarikçiye ödenecek tutar
    }
    for (const f of m.values()) {
      const pesin = !alis && f.odeme !== "veresiye"; // peşin satış satış anında tahsil edilmiş sayılır
      f.odenen = r2(Math.min(f.toplam, pesin ? f.toplam : (odemeToplamlari.get(f.grup) ?? 0)));
      f.kalan = r2(f.toplam - f.odenen);
    }
    return [...m.values()];
  }, [satirlar, cfg.grup, alis, odemeToplamlari]);

  const gorunen = useMemo(() => {
    const q = ara.trim().toLocaleLowerCase("tr-TR");
    if (!q) return faturalar;
    return faturalar.filter((f) => f.faturaNo.toLocaleLowerCase("tr-TR").includes(q) || (cariAd.get(f.cariId ?? "") ?? "").toLocaleLowerCase("tr-TR").includes(q));
  }, [faturalar, ara, cariAd]);

  const toplamlar = useMemo(() => ({
    matrah: r2(gorunen.reduce((a, f) => a + f.matrah, 0)),
    kdv: r2(gorunen.reduce((a, f) => a + f.kdv, 0)),
    toplam: r2(gorunen.reduce((a, f) => a + f.toplam, 0)),
    odenen: r2(gorunen.reduce((a, f) => a + f.odenen, 0)),
    kalan: r2(gorunen.reduce((a, f) => a + f.kalan, 0)),
  }), [gorunen]);

  // ── Yeni fatura formu ────────────────────────────────────────────────────
  const yeniKalem = (): Kalem => ({ key: keyRef.current++, urun: null, arama: "", qty: "1", fiyat: "", kdv: "20" });
  const varsayilanFiyat = (u: Urun) => (alis ? Number(u.price) : Number(u.selling_price) || Number(u.price));

  const varsayilanKasa = (odeme: string) => {
    const tr = HESAP_TURU[odeme];
    return (kasalar.find((k) => k.tur === tr) ?? kasalar[0])?.id ?? "";
  };

  const yeniAc = () => {
    const odeme = alis ? "veresiye" : "nakit";
    setFCariId(fCari); setFTarih(bugun()); setFNo(""); setFNot(""); setFOdeme(odeme); setFPersonel("");
    setFKasa(alis ? "" : varsayilanKasa(odeme));
    setKalemler([yeniKalem()]); setFormHata(null);
    setFormAcik(true);
  };

  const odemeDegisti = (v: string) => { setFOdeme(v); setFKasa(v === "veresiye" ? "" : varsayilanKasa(v)); };

  const kalemGuncelle = (key: number, yama: Partial<Kalem>) =>
    setKalemler((k) => k.map((x) => (x.key === key ? { ...x, ...yama } : x)));

  const urunSec = (key: number, u: Urun) =>
    kalemGuncelle(key, { urun: u, arama: u.name, fiyat: virgul(varsayilanFiyat(u)), kdv: String(Number(u.vat_rate ?? 20)) });

  // Satır: matrah (KDV hariç) = adet × birim fiyat; KDV = matrah × oran; satır toplamı KDV dahildir
  const kalemMatrah = (k: Kalem) => {
    const q = Number(k.qty);
    const f = parseTutar(k.fiyat);
    return Number.isInteger(q) && q > 0 && f >= 0 ? r2(q * f) : 0;
  };
  const kalemKdv = (k: Kalem) => r2((kalemMatrah(k) * (Number(k.kdv) || 0)) / 100);
  const kalemToplam = (k: Kalem) => r2(kalemMatrah(k) + kalemKdv(k));
  const formMatrah = useMemo(() => r2(kalemler.reduce((a, k) => a + kalemMatrah(k), 0)), [kalemler]);
  const formKdv = useMemo(() => r2(kalemler.reduce((a, k) => a + kalemKdv(k), 0)), [kalemler]);
  const formToplam = r2(formMatrah + formKdv);
  const kdvDagilimi = useMemo(() => {
    const m = new Map<number, number>();
    for (const k of kalemler) { const o = Number(k.kdv) || 0; m.set(o, r2((m.get(o) ?? 0) + kalemKdv(k))); }
    return [...m.entries()].filter(([, t]) => t > 0).sort((a, b) => a[0] - b[0]);
  }, [kalemler]);

  const kaydet = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormHata(null);
    if (!fTarih) return setFormHata("Tarih zorunludur.");
    if (alis && !fCariId) return setFormHata("Alış faturası için tedarikçi (cari) seçiniz.");
    if (!alis && fOdeme === "veresiye" && !fCariId) return setFormHata("Veresiye sipariş için müşteri (cari) seçiniz.");

    const dolu = kalemler.filter((k) => k.urun || k.arama.trim());
    if (dolu.length === 0) return setFormHata("En az bir ürün satırı ekleyiniz.");
    const items: Record<string, unknown>[] = [];
    let toplamAdet = 0;
    for (const [i, k] of dolu.entries()) {
      const no = i + 1;
      if (!k.urun) return setFormHata(`${no}. satır: listeden bir ürün seçiniz.`);
      const q = Number(k.qty);
      if (!Number.isInteger(q) || q <= 0) return setFormHata(`${no}. satır: miktar sıfırdan büyük tam sayı olmalıdır.`);
      const f = parseTutar(k.fiyat);
      if (!(f > 0)) return setFormHata(`${no}. satır: birim fiyat sıfırdan büyük olmalıdır (örn. 1.234,56).`);
      const kdvOrani = Number(k.kdv);
      if (!(kdvOrani >= 0 && kdvOrani <= 100)) return setFormHata(`${no}. satır: KDV oranı 0 ile 100 arasında olmalıdır.`);
      toplamAdet += q;
      items.push(alis
        ? { product_id: k.urun.id, quantity: q, price: r2(f), vat_rate: kdvOrani }
        : { product_id: k.urun.id, quantity: q, price: r2(f), cost: Number(k.urun.price) || 0, vat_rate: kdvOrani });
    }

    setKaydediyor(true);
    // Depo yoksa "Merkez Depo" otomatik oluşturulur
    const depo = fDepo || (await varsayilanDepoyuGaranti()) || "";
    if (!depo) { setKaydediyor(false); return setFormHata("Depo oluşturulamadı. Lütfen Depolar sayfasından bir depo ekleyin."); }
    if (!fDepo) { setFDepo(depo); setDepolar([{ id: depo, name: "Merkez Depo", is_default: true }]); }
    const no = fNo.trim();
    let hataObj: { code?: string; message?: string } | null = null;
    if (alis) {
      const { error } = await supabase.rpc("record_purchase_invoice", {
        p_warehouse: depo, p_customer: fCariId, p_items: items, p_date: fTarih, p_invoice_no: no || null, p_notes: fNot.trim() || null,
      });
      hataObj = error;
    } else {
      const { data: grup, error } = await supabase.rpc("record_sale", {
        p_warehouse: depo, p_payment_method: fOdeme, p_items: items, p_customer: fCariId || null, p_date: fTarih,
        p_notes: fNot.trim() || null, p_reference: "satis_faturasi",
      });
      hataObj = error;
      // Fatura no ve (peşin satışta) kasa/banka hesabı satış gruplarına yazılır
      const ek: Record<string, unknown> = {};
      if (no) ek.invoice_no = no;
      if (fOdeme !== "veresiye" && fKasa) ek.kasa_banka_id = fKasa;
      // Prim oranı sipariş anında satıra yazılır (personelin oranı sonradan değişse de geçmiş prim sabit kalır)
      const secilenPersonel = personeller.find((p) => p.id === fPersonel);
      if (secilenPersonel) { ek.staff_id = secilenPersonel.id; ek.commission_rate = Number(secilenPersonel.commission_rate) || 0; }
      if (!error && grup && Object.keys(ek).length) {
        const { error: e2 } = await supabase.from("sales").update(ek).eq("sale_group_id", grup);
        if (e2) hataObj = { message: `Fatura kaydedildi ancak fatura no / kasa bilgisi yazılamadı: ${e2.message}` };
      }
    }
    setKaydediyor(false);
    if (hataObj) return setFormHata(hataMesaji(hataObj));
    setFormAcik(false);
    setBasari(alis
      ? `Alış faturası kaydedildi. ${dolu.length} kalem, toplam ${toplamAdet} adet stoğa girdi; tedarikçiye ödenecek tutar ${paraFmt(formToplam)} (KDV dahil) cari hesabına işlendi.`
      : `Satış siparişi oluşturuldu. ${dolu.length} kalem, toplam ${toplamAdet} adet stoktan düşüldü; ${fOdeme === "veresiye" ? `müşteriden tahsil edilecek ${paraFmt(formToplam)} (KDV dahil) cari hesabına işlendi.` : fKasa ? `${paraFmt(formToplam)} (KDV dahil) seçilen kasa/banka hesabına işlendi.` : "ödeme peşin olarak kaydedildi."}`);
    setTimeout(() => setBasari(null), 9000);
    yukle(); urunleriYukle(); odemeleriYukle();
  };

  const sil = async () => {
    if (!silinecek) return;
    setSiliniyor(true);
    // Stok iadesi ve silme tek işlemde (transaction) yapılır
    const { error } = await supabase.rpc(cfg.iptalRpc, { p_group: silinecek.grup });
    setSiliniyor(false);
    setSilinecek(null);
    if (error) setHata(hataMesaji(error)); else { yukle(); odemeleriYukle(); }
  };

  // Siparişe göre e-fatura keser: entegrasyon ayarları sunucuda tutulur, istek oturum jetonuyla yapılır.
  const eFaturaKes = async (f: Fatura) => {
    setEFaturaGrup(f.grup); setHata(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { setHata("Oturum bulunamadı. Lütfen yeniden giriş yapın."); return; }
      const res = await fetch("/api/einvoice/issue", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ saleGroupId: f.grup }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setHata(json.error ?? "E-fatura kesilemedi."); }
      else { setBasari(`E-fatura entegrasyona gönderildi${json.no ? ` (fatura no: ${json.no})` : ""}.`); setTimeout(() => setBasari(null), 9000); }
      setDetay(null);
      yukle();
    } finally {
      setEFaturaGrup(null);
    }
  };

  const odemeLink = (f: Fatura) =>
    `/on-muhasebe/${cfg.odemeSayfa}?yeni=1&cari=${f.cariId}&baglanti=${f.grup}&tutar=${f.kalan}`;

  const kolon = alis ? 11 : 14;

  return (
    <DashboardLayout>
      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 12 }}>
          <h1 style={{ fontSize: 28, fontWeight: "bold", margin: 0 }}>{cfg.baslik}</h1>
          <button onClick={yeniAc} style={btnPrimary}>+ {cfg.yeni}</button>
        </div>

        {basari && (
          <div role="status" style={{ background: "#f0fdf4", border: "1px solid #bbf7d0", color: "#166534", padding: "10px 14px", borderRadius: 8, fontSize: 13, marginBottom: 12 }}>
            ✓ {basari}
          </div>
        )}

        <div style={{ ...kart, padding: 16, marginBottom: 16, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
          <Alan etiket="Başlangıç"><input type="date" value={bas} onChange={(e) => setBas(e.target.value)} style={inputStyle} /></Alan>
          <Alan etiket="Bitiş"><input type="date" value={bit} onChange={(e) => setBit(e.target.value)} style={inputStyle} /></Alan>
          <Alan etiket={cfg.cari}>
            <select value={fCari} onChange={(e) => setFCari(e.target.value)} style={inputStyle}>
              <option value="">Tümü</option>
              {cariler.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Alan>
          <Alan etiket="Ara"><input placeholder={alis ? "Fatura no veya cari" : "Sipariş no veya cari"} value={ara} onChange={(e) => setAra(e.target.value)} style={inputStyle} /></Alan>
        </div>

        <HataKutusu mesaj={hata} />

        <div className="table-scroll" style={kart}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 1460 }}>
            <thead>
              <tr>
                <th style={th}>Tarih</th><th style={th}>{alis ? "Fatura no" : "Sipariş no"}</th><th style={th}>{cfg.cari}</th><th style={th}>Kalemler</th>
                {!alis && <th style={th}>Ödeme</th>}
                <th style={thSag}>Matrah</th><th style={thSag}>KDV</th><th style={thSag}>Genel toplam</th><th style={thSag}>{alis ? "Ödenen" : "Tahsil"}</th><th style={thSag}>Kalan</th>
                <th style={th}>Durum</th>{!alis && <th style={th}>E-Fatura</th>}{!alis && <th style={th}>Personel / Prim</th>}<th style={th}>İşlem</th>
              </tr>
            </thead>
            <tbody>
              {yukleniyor && <BosListe mesaj="Yükleniyor…" colSpan={kolon} />}
              {!yukleniyor && gorunen.length === 0 && <BosListe mesaj={cfg.bos} colSpan={kolon} />}
              {!yukleniyor && gorunen.map((f) => {
                const durum = durumOf(f);
                return (
                  <tr key={f.grup}>
                    <td style={td}>{tarihFmt(f.tarih)}</td>
                    <td style={{ ...td, fontWeight: 600 }}>{f.faturaNo}</td>
                    <td style={td}>{f.cariId ? (cariAd.get(f.cariId) ?? "—") : <span style={{ color: "#9ca3af" }}>Carisiz</span>}</td>
                    <td style={{ ...td, maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                      title={f.satirlar.map((s) => `${urunAd.get(s.product_id ?? "") ?? "Ürün"} ×${s.quantity}`).join(", ")}>
                      {f.satirlar.map((s) => `${urunAd.get(s.product_id ?? "") ?? "Ürün"} ×${s.quantity}`).join(", ")}
                    </td>
                    {!alis && <td style={td}>{odemeEtiket(f.odeme)}</td>}
                    <td style={tdSag}>{paraFmt(f.matrah)}</td>
                    <td style={tdSag}>{paraFmt(f.kdv)}</td>
                    <td style={{ ...tdSag, fontWeight: 700, color: cfg.renk }}>{paraFmt(f.toplam)}</td>
                    <td style={tdSag}>{paraFmt(f.odenen)}</td>
                    <td style={{ ...tdSag, fontWeight: 600, color: f.kalan > 0 ? "#dc2626" : "#6b7280" }}>{paraFmt(f.kalan)}</td>
                    <td style={td}>
                      <span style={{ background: `${DURUM_RENK[durum]}1a`, color: DURUM_RENK[durum], padding: "2px 10px", borderRadius: 20, fontSize: 11, fontWeight: 700 }}>{durum}</span>
                    </td>
                    {!alis && <td style={td}><EFaturaRozet f={f} /></td>}
                    {!alis && (
                      <td style={td}>
                        {f.personelId ? (
                          <>
                            <div style={{ fontSize: 13 }}>{personeller.find((p) => p.id === f.personelId)?.name ?? "Personel"}</div>
                            <div style={{ fontSize: 11, color: "#059669" }}>Prim {paraFmt(f.prim)}</div>
                          </>
                        ) : <span style={{ color: "#d1d5db" }}>—</span>}
                      </td>
                    )}
                    <td style={{ ...td, whiteSpace: "nowrap" }}>
                      <button onClick={() => setDetay(f)} style={{ ...btnSmall("#2563eb"), marginRight: 6 }}>Detay</button>
                      {!alis && f.eFatura !== "gonderildi" && f.cariId && (
                        <button onClick={() => eFaturaKes(f)} disabled={eFaturaGrup === f.grup} style={{ ...btnSmall("#7c3aed"), marginRight: 6, opacity: eFaturaGrup === f.grup ? 0.6 : 1 }}>
                          {eFaturaGrup === f.grup ? "Gönderiliyor…" : "E-Fatura Kes"}
                        </button>
                      )}
                      {f.kalan > 0 && f.cariId && (
                        <Link href={odemeLink(f)} style={{ ...btnSmall(alis ? "#d97706" : "#059669"), textDecoration: "none", display: "inline-block", marginRight: 6 }}>{cfg.odemeBtn}</Link>
                      )}
                      <button onClick={() => setSilinecek(f)} style={btnSmall("#dc2626")}>Sil</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            {!yukleniyor && gorunen.length > 0 && (
              <tfoot>
                <tr>
                  <td colSpan={alis ? 4 : 5} style={{ ...td, fontWeight: 700, textAlign: "right" }}>Toplam ({gorunen.length} {alis ? "fatura" : "sipariş"})</td>
                  <td style={{ ...tdSag, fontWeight: 700 }}>{paraFmt(toplamlar.matrah)}</td>
                  <td style={{ ...tdSag, fontWeight: 700 }}>{paraFmt(toplamlar.kdv)}</td>
                  <td style={{ ...tdSag, fontWeight: 700, color: cfg.renk }}>{paraFmt(toplamlar.toplam)}</td>
                  <td style={{ ...tdSag, fontWeight: 700 }}>{paraFmt(toplamlar.odenen)}</td>
                  <td style={{ ...tdSag, fontWeight: 700, color: toplamlar.kalan > 0 ? "#dc2626" : "#6b7280" }}>{paraFmt(toplamlar.kalan)}</td>
                  <td style={td} colSpan={alis ? 2 : 4} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        <p style={{ fontSize: 12, color: "#9ca3af", marginTop: 10 }}>
          {alis
            ? "Fatura kaydedilince ürünler ve adetler stoğa girer, ürünün alış fiyatı güncellenir, tedarikçi cari hesabına KDV dahil tutar alacak yazılır (tedarikçiye KDV dahil ödenir). Ödemeler Muhasebe → Ödemeler'den girilir; faturaya bağlanan ödemeler kalan tutardan otomatik düşer."
            : "Sipariş oluşturulunca adetler stoktan düşer, müşteri cari hesabına KDV dahil tutar borç yazılır (peşin ödemede seçilen kasa/banka hesabına girer). E-fatura entegrasyonu Ayarlar'dan tanımlanınca “E-Fatura Kes” ile bu siparişe göre e-fatura düzenlenir (müşteri carisinde vergi no gerekir). Tahsilatlar Muhasebe → Tahsilatlar'dan girilir; siparişe bağlanan tahsilatlar kalan tutardan otomatik düşer."}
        </p>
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
              <Alan etiket={alis ? "Fatura tarihi *" : "Sipariş tarihi *"}><input type="date" value={fTarih} onChange={(e) => setFTarih(e.target.value)} style={inputStyle} required /></Alan>
              <Alan etiket={alis ? "Fatura no" : "Sipariş no"}><input value={fNo} onChange={(e) => setFNo(e.target.value)} style={inputStyle} placeholder="Boşsa otomatik" /></Alan>
              <Alan etiket={depolar.length ? "Depo *" : "Depo"}>
                <select value={fDepo} onChange={(e) => setFDepo(e.target.value)} style={inputStyle}>
                  <option value="">{depolar.length ? "Seçiniz" : "Merkez Depo (otomatik oluşturulur)"}</option>
                  {depolar.map((w) => <option key={w.id} value={w.id}>{w.name}{w.is_default ? " (varsayılan)" : ""}</option>)}
                </select>
                {fDepo && (
                  <span style={{ fontSize: 11, fontWeight: 400, color: depoAdresi(depolar.find((w) => w.id === fDepo)) ? "#6b7280" : "#b45309" }}>
                    {depoAdresi(depolar.find((w) => w.id === fDepo)) || "Bu depoda adres girilmemiş (Depolar sayfasından ekleyin)"}
                  </span>
                )}
              </Alan>
              {!alis && personeller.length > 0 && (
                <Alan etiket="Personel (opsiyonel)">
                  <select value={fPersonel} onChange={(e) => setFPersonel(e.target.value)} style={inputStyle}>
                    <option value="">Personel seçilmedi</option>
                    {personeller.filter((p) => p.is_active).map((p) => <option key={p.id} value={p.id}>{p.name} (%{Number(p.commission_rate)} prim)</option>)}
                  </select>
                  {fPersonel && (
                    <span style={{ fontSize: 11, fontWeight: 400, color: "#059669" }}>
                      Tahmini prim: {paraFmt(r2((formMatrah * Number(personeller.find((p) => p.id === fPersonel)?.commission_rate ?? 0)) / 100))} (KDV hariç tutar üzerinden)
                    </span>
                  )}
                </Alan>
              )}
              {!alis && (
                <Alan etiket="Ödeme">
                  <select value={fOdeme} onChange={(e) => odemeDegisti(e.target.value)} style={inputStyle}>
                    {ODEME.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
                  </select>
                </Alan>
              )}
              {!alis && fOdeme !== "veresiye" && (
                <Alan etiket="Kasa / Banka hesabı">
                  <select value={fKasa} onChange={(e) => setFKasa(e.target.value)} style={inputStyle}>
                    <option value="">Seçilmedi (kasaya işlenmez)</option>
                    {kasalar.map((k) => <option key={k.id} value={k.id}>{k.ad}</option>)}
                  </select>
                </Alan>
              )}
            </div>
            {!alis && fOdeme !== "veresiye" && kasalar.length === 0 && (
              <p style={{ fontSize: 12, color: "#b45309", margin: "0 0 10px" }}>
                Henüz kasa/banka hesabı yok. Peşin satışların kasaya otomatik işlenmesi için önce <Link href="/on-muhasebe/kasa-banka" style={{ color: "#4f46e5" }}>Kasa &amp; Banka</Link> sayfasından bir hesap ekleyin.
              </p>
            )}

            <div className="table-scroll" style={{ border: "1px solid #e5e7eb", borderRadius: 8, overflow: "visible" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 820 }}>
                <thead>
                  <tr><th style={th}>Ürün</th><th style={{ ...thSag, width: 80 }}>Miktar</th><th style={{ ...thSag, width: 130 }}>Birim fiyat (KDV hariç ₺)</th><th style={{ ...thSag, width: 90 }}>KDV %</th><th style={{ ...thSag, width: 140 }}>Tutar (KDV dahil)</th><th style={{ ...th, width: 40 }} /></tr>
                </thead>
                <tbody>
                  {kalemler.map((k) => {
                    const mevcut = k.urun ? Number(k.urun.stock ?? 0) : null;
                    const yetersiz = !alis && mevcut !== null && Number(k.qty) > mevcut;
                    return (
                      <tr key={k.key}>
                        <td style={td}>
                          <UrunSecici urunler={aktifUrunler} kalem={k} onSec={(u) => urunSec(k.key, u)}
                            onAra={(v) => kalemGuncelle(k.key, { arama: v, ...(k.urun && v !== k.urun.name ? { urun: null } : {}) })} />
                          {mevcut !== null && (
                            <div style={{ fontSize: 11, marginTop: 3, color: yetersiz ? "#dc2626" : "#6b7280" }}>
                              Mevcut stok: {mevcut}{yetersiz ? " — yetersiz!" : alis && Number(k.qty) > 0 ? ` → fatura sonrası ${mevcut + Number(k.qty)}` : Number(k.qty) > 0 ? ` → satış sonrası ${mevcut - Number(k.qty)}` : ""}
                            </div>
                          )}
                        </td>
                        <td style={td}><input type="number" min={1} step={1} value={k.qty} onChange={(e) => kalemGuncelle(k.key, { qty: e.target.value })} style={{ ...inputStyle, textAlign: "right" }} aria-label="Miktar" /></td>
                        <td style={td}><input inputMode="decimal" value={k.fiyat} placeholder="0,00" onChange={(e) => kalemGuncelle(k.key, { fiyat: e.target.value })} style={{ ...inputStyle, textAlign: "right" }} aria-label="Birim fiyat" /></td>
                        <td style={td}>
                          <select value={k.kdv} onChange={(e) => kalemGuncelle(k.key, { kdv: e.target.value })} style={{ ...inputStyle, textAlign: "right" }} aria-label="KDV oranı">
                            {(KDV_ORANLARI.includes(k.kdv) ? KDV_ORANLARI : [...KDV_ORANLARI, k.kdv]).map((o) => <option key={o} value={o}>%{o}</option>)}
                          </select>
                        </td>
                        <td style={{ ...tdSag, fontWeight: 600 }}>
                          {paraFmt(kalemToplam(k))}
                          {kalemKdv(k) > 0 && <div style={{ fontSize: 11, fontWeight: 400, color: "#9ca3af" }}>KDV {paraFmt(kalemKdv(k))}</div>}
                        </td>
                        <td style={td}>
                          <button type="button" aria-label="Satırı sil" onClick={() => setKalemler((l) => (l.length > 1 ? l.filter((x) => x.key !== k.key) : [yeniKalem()]))}
                            style={{ background: "none", border: "none", color: "#ef4444", cursor: "pointer", fontSize: 16 }}>✕</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap", marginTop: 12 }}>
              <button type="button" onClick={() => setKalemler((k) => [...k, yeniKalem()])} style={btnGhost}>+ Satır ekle</button>
              <div style={{ textAlign: "right", minWidth: 260, fontVariantNumeric: "tabular-nums" }}>
                <div style={{ fontSize: 13, color: "#6b7280", display: "flex", justifyContent: "space-between", gap: 16 }}><span>Ara toplam (KDV hariç)</span><span>{paraFmt(formMatrah)}</span></div>
                {kdvDagilimi.map(([oran, tutar]) => (
                  <div key={oran} style={{ fontSize: 13, color: "#6b7280", display: "flex", justifyContent: "space-between", gap: 16 }}><span>KDV %{oran}</span><span>{paraFmt(tutar)}</span></div>
                ))}
                <div style={{ fontSize: 13, color: "#6b7280", display: "flex", justifyContent: "space-between", gap: 16, borderTop: "1px solid #e5e7eb", marginTop: 4, paddingTop: 4 }}><span>Toplam KDV</span><span>{paraFmt(formKdv)}</span></div>
                <div style={{ fontSize: 13, color: "#374151", marginTop: 8, fontWeight: 600 }}>{alis ? "Tedarikçiye ödenecek tutar (KDV dahil)" : "Müşteriden alınacak tutar (KDV dahil)"}</div>
                <div style={{ fontSize: 28, fontWeight: 800, color: cfg.renk }}>{paraFmt(formToplam)}</div>
              </div>
            </div>

            <div style={{ marginTop: 12 }}>
              <Alan etiket="Açıklama"><input value={fNot} onChange={(e) => setFNot(e.target.value)} style={inputStyle} /></Alan>
            </div>

            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 16 }}>
              <button type="button" onClick={() => setFormAcik(false)} style={btnGhost}>Vazgeç</button>
              <button type="submit" disabled={kaydediyor} style={{ ...btnPrimary, opacity: kaydediyor ? 0.6 : 1 }}>{kaydediyor ? "Kaydediliyor…" : alis ? "Faturayı Kaydet" : "Siparişi Oluştur"}</button>
            </div>
          </form>
        </Modal>
      )}

      {detay && (
        <Modal baslik={`${alis ? "Alış Faturası" : "Satış Siparişi"} — ${detay.faturaNo}`} onClose={() => setDetay(null)} genislik={720}>
          <div style={{ fontSize: 13, color: "#374151", marginBottom: 12, lineHeight: 1.7 }}>
            <div>{cfg.cari}: <strong>{detay.cariId ? (cariAd.get(detay.cariId) ?? "—") : "Carisiz"}</strong></div>
            <div>Tarih: {tarihFmt(detay.tarih)}{!alis ? ` · Ödeme: ${odemeEtiket(detay.odeme)}` : ""}</div>
            <div>{alis ? "Ödenen" : "Tahsil edilen"}: <strong>{paraFmt(detay.odenen)}</strong> · Kalan: <strong style={{ color: detay.kalan > 0 ? "#dc2626" : "#059669" }}>{paraFmt(detay.kalan)}</strong></div>
            {detay.notlar && <div>Açıklama: {detay.notlar}</div>}
            {!alis && detay.personelId && <div>Personel: <strong>{personeller.find((p) => p.id === detay.personelId)?.name ?? "—"}</strong> · Prim: <strong style={{ color: "#059669" }}>{paraFmt(detay.prim)}</strong></div>}
            {!alis && <div>E-Fatura: <EFaturaRozet f={detay} />{detay.eFatura === "hata" && detay.eFaturaHata ? <span style={{ color: "#dc2626" }}> — {detay.eFaturaHata}</span> : null}</div>}
          </div>
          <div className="table-scroll" style={{ border: "1px solid #e5e7eb", borderRadius: 8 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 640 }}>
              <thead><tr><th style={th}>Ürün</th><th style={thSag}>Miktar</th><th style={thSag}>Birim fiyat</th><th style={thSag}>KDV %</th><th style={thSag}>Matrah</th><th style={thSag}>KDV</th><th style={thSag}>Toplam</th></tr></thead>
              <tbody>
                {detay.satirlar.map((s) => (
                  <tr key={s.id}>
                    <td style={td}>{urunAd.get(s.product_id ?? "") ?? "Ürün"}</td>
                    <td style={tdSag}>{s.quantity}</td>
                    <td style={tdSag}>{paraFmt(s.price)}</td>
                    <td style={tdSag}>%{Number(s.vat_rate ?? 0)}</td>
                    <td style={tdSag}>{paraFmt(s.total)}</td>
                    <td style={tdSag}>{paraFmt(s.vat_amount ?? 0)}</td>
                    <td style={{ ...tdSag, fontWeight: 600 }}>{paraFmt(Number(s.total) + Number(s.vat_amount ?? 0))}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={4} style={{ ...td, textAlign: "right", fontWeight: 700 }}>Genel toplam (KDV dahil)</td><td style={{ ...tdSag, fontWeight: 700 }}>{paraFmt(detay.matrah)}</td><td style={{ ...tdSag, fontWeight: 700 }}>{paraFmt(detay.kdv)}</td><td style={{ ...tdSag, fontWeight: 800, color: cfg.renk }}>{paraFmt(detay.toplam)}</td></tr></tfoot>
            </table>
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 14, flexWrap: "wrap" }}>
            {!alis && <Link href={`/stok/fis/${detay.grup}`} style={{ ...btnGhost, textDecoration: "none" }}>🧾 Fiş</Link>}
            {detay.cariId && <Link href={`/on-muhasebe/cariler/${detay.cariId}`} style={{ ...btnGhost, textDecoration: "none" }}>Cari hesap</Link>}
            {!alis && detay.eFatura !== "gonderildi" && detay.cariId && (
              <button onClick={() => eFaturaKes(detay)} disabled={eFaturaGrup === detay.grup} style={{ ...btnPrimary, background: "#7c3aed", opacity: eFaturaGrup === detay.grup ? 0.6 : 1 }}>
                {eFaturaGrup === detay.grup ? "Gönderiliyor…" : "E-Fatura Kes"}
              </button>
            )}
            {detay.kalan > 0 && detay.cariId && <Link href={odemeLink(detay)} style={{ ...btnPrimary, background: alis ? "#d97706" : "#059669", textDecoration: "none" }}>{cfg.odemeBtn}</Link>}
            <button onClick={() => setDetay(null)} style={btnPrimary}>Kapat</button>
          </div>
        </Modal>
      )}

      {silinecek && <OnayModal mesaj={cfg.silOnay} onEvet={sil} onHayir={() => setSilinecek(null)} mesgul={siliniyor} />}
    </DashboardLayout>
  );
}
