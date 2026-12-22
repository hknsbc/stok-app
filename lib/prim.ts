// Personel satış primi: prim tabanı sipariş matrahıdır (KDV hariç satır toplamı). Oran sipariş anında satıra yazılır.
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export type PrimSatiri = {
  staff_id: string | null; sale_group_id: string; total: number | string; commission_rate?: number | string | null;
};
export type PersonelPrim = { staffId: string; siparis: number; matrah: number; prim: number };

export const satirPrimi = (s: Pick<PrimSatiri, "total" | "commission_rate">) =>
  r2((Number(s.total) * Number(s.commission_rate ?? 0)) / 100);

// Personel bazında: sipariş sayısı (benzersiz sale_group_id), matrah ve hesaplanan prim toplamı.
export function personelPrimleri(satirlar: PrimSatiri[]): PersonelPrim[] {
  const m = new Map<string, { gruplar: Set<string>; matrah: number; prim: number }>();
  for (const s of satirlar) {
    if (!s.staff_id) continue;
    const k = m.get(s.staff_id) ?? { gruplar: new Set<string>(), matrah: 0, prim: 0 };
    k.gruplar.add(s.sale_group_id);
    k.matrah = r2(k.matrah + Number(s.total));
    k.prim = r2(k.prim + satirPrimi(s));
    m.set(s.staff_id, k);
  }
  return [...m.entries()].map(([staffId, k]) => ({ staffId, siparis: k.gruplar.size, matrah: k.matrah, prim: k.prim }));
}
