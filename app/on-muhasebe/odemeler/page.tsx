import { Suspense } from "react";
import CariIslemSayfasi from "@/components/muhasebe/CariIslemSayfasi";

export default function OdemelerSayfasi() {
  return (
    <Suspense fallback={null}>
      <CariIslemSayfasi tur="odeme" />
    </Suspense>
  );
}
