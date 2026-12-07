"use client";
import { useMode } from "@/lib/ModeContext";
import StokListesi from "@/components/stok/StokListesi";
import StokKlasik from "@/components/stok/StokKlasik";

// Stok panelinde sade stok listesi (stok no, ad, adet, fiyat, KDV); diğer paneller eski ekranı kullanır.
export default function StokSayfasi() {
  const { mode } = useMode();
  return mode === "stok" ? <StokListesi /> : <StokKlasik />;
}
