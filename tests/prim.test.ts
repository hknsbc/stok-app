import { describe, expect, it } from "vitest";
import { personelPrimleri, satirPrimi } from "@/lib/prim";

describe("personel primi", () => {
  it("satır primi = matrah x oran / 100, kuruşa yuvarlanır", () => {
    expect(satirPrimi({ total: 1000, commission_rate: 2.5 })).toBe(25);
    expect(satirPrimi({ total: 33.33, commission_rate: 3 })).toBe(1);
    expect(satirPrimi({ total: "250", commission_rate: null })).toBe(0);
  });

  it("personel bazında benzersiz sipariş, matrah ve prim toplar; personelsiz satırlar atlanır", () => {
    const sonuc = personelPrimleri([
      { staff_id: "a", sale_group_id: "g1", total: 100, commission_rate: 5 },
      { staff_id: "a", sale_group_id: "g1", total: 200, commission_rate: 5 }, // aynı sipariş, 2. kalem
      { staff_id: "a", sale_group_id: "g2", total: 500, commission_rate: 2 }, // oran sonradan değişmiş sipariş
      { staff_id: "b", sale_group_id: "g3", total: 1000, commission_rate: 10 },
      { staff_id: null, sale_group_id: "g4", total: 999, commission_rate: 50 },
    ]);
    const a = sonuc.find((x) => x.staffId === "a")!;
    expect(a).toEqual({ staffId: "a", siparis: 2, matrah: 800, prim: 25 }); // 15 + 10
    expect(sonuc.find((x) => x.staffId === "b")).toEqual({ staffId: "b", siparis: 1, matrah: 1000, prim: 100 });
    expect(sonuc).toHaveLength(2);
  });
});
