"use client";
import { use } from "react";
import { useMode } from "@/lib/ModeContext";
import StokForm from "@/components/stok/StokForm";
import UrunDuzenleKlasik from "@/components/stok/UrunDuzenleKlasik";

export default function UrunDuzenleSayfasi({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { mode } = useMode();
  return mode === "stok" ? <StokForm id={id} /> : <UrunDuzenleKlasik params={params} />;
}
