// Stok modu Pro plan: en fazla 100 ürün. Enterprise/kurumsal planlar sınırsızdır.
export const STOK_PRO_PRODUCT_LIMIT = 100;

const UNLIMITED_PLANS = ["enterprise", "kurumsal"];

export function stokProductLimit(plan: string | null | undefined): number | null {
  return UNLIMITED_PLANS.includes((plan ?? "").toLowerCase()) ? null : STOK_PRO_PRODUCT_LIMIT;
}
