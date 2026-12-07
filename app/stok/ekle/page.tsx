"use client";
import { useMode } from "@/lib/ModeContext";
import StokForm from "@/components/stok/StokForm";
import UrunEkleKlasik from "@/components/stok/UrunEkleKlasik";

export default function UrunEkleSayfasi() {
  const { mode } = useMode();
  return mode === "stok" ? <StokForm /> : <UrunEkleKlasik />;
}
