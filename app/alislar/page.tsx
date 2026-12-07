"use client";
import { useMode } from "@/lib/ModeContext";
import FaturaSayfasi from "@/components/muhasebe/FaturaSayfasi";
import AlislarKlasik from "@/components/alislar/AlislarKlasik";

// Stok panelinde alışlar çok kalemli "Alış Faturaları" olarak girilir; diğer paneller eski ekranı kullanır.
export default function Alislar() {
  const { mode } = useMode();
  return mode === "stok" ? <FaturaSayfasi tur="alis" /> : <AlislarKlasik />;
}
