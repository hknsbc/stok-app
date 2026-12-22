"use client";
import { useMode } from "@/lib/ModeContext";
import FaturaSayfasi from "@/components/muhasebe/FaturaSayfasi";
import SatislarKlasik from "@/components/satislar/SatislarKlasik";

// Stok panelinde satışlar çok kalemli "Satış Siparişleri" olarak girilir; diğer paneller eski ekranı kullanır.
export default function Satislar() {
  const { mode } = useMode();
  return mode === "stok" ? <FaturaSayfasi tur="satis" /> : <SatislarKlasik />;
}
