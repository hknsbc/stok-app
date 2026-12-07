import { Suspense } from "react";
import CariIslemSayfasi from "@/components/muhasebe/CariIslemSayfasi";

export default function TahsilatlarSayfasi() {
  return (
    <Suspense fallback={null}>
      <CariIslemSayfasi tur="tahsilat" />
    </Suspense>
  );
}
