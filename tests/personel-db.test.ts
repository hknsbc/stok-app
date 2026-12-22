// 20261215_depo_adres_personel.sql'i bellek içi Postgres'te (PGlite) çalıştırır: personel kısıtları, başka firmanın
// personelinin siparişe bağlanamaması ve silinen personelin siparişte boşa düşmesi.
import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let db: PGlite;
const A = "aaaaaaaa-0000-0000-0000-000000000001";
const B = "bbbbbbbb-0000-0000-0000-000000000002";
const q = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows as Record<string, unknown>[];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create table tenants (id uuid primary key);
    create function current_tenant_id() returns uuid language sql stable as $$ select '${A}'::uuid $$;
    create table warehouses (id uuid primary key default gen_random_uuid(), tenant_id uuid not null, name text);
    create table sales (id uuid primary key default gen_random_uuid(), tenant_id uuid not null, total numeric default 0);
    insert into tenants values ('${A}'), ('${B}');
  `);
  await db.exec(readFileSync(path.join(process.cwd(), "supabase/migrations/20261215_depo_adres_personel.sql"), "utf8"));
});
afterAll(async () => { await db.close(); });

describe("personel ve depo adresi migration", () => {
  it("depoya adres yazılır", async () => {
    await q("insert into warehouses (tenant_id, name, address, city, phone) values ($1,'Merkez','Atatürk Cd. 5','İstanbul','0212')", [A]);
    expect((await q("select address, city from warehouses"))[0]).toEqual({ address: "Atatürk Cd. 5", city: "İstanbul" });
  });

  it("prim oranı 0-100 dışında reddedilir", async () => {
    await expect(q("insert into staff (tenant_id, name, commission_rate) values ($1,'X',101)", [A])).rejects.toThrow();
    await expect(q("insert into staff (tenant_id, name, commission_rate) values ($1,'X',-1)", [A])).rejects.toThrow();
  });

  it("aynı firmanın personeli siparişe bağlanır, başka firmanınki bağlanamaz", async () => {
    const pa = String((await q("insert into staff (tenant_id, name, commission_rate) values ($1,'Ali',2.5) returning id", [A]))[0].id);
    const pb = String((await q("insert into staff (tenant_id, name, commission_rate) values ($1,'Veli',5) returning id", [B]))[0].id);
    await q("insert into sales (tenant_id, total, staff_id, commission_rate) values ($1,1000,$2,2.5)", [A, pa]);
    await expect(q("insert into sales (tenant_id, total, staff_id, commission_rate) values ($1,1000,$2,5)", [A, pb])).rejects.toThrow(/Personel bulunamadı/);
  });

  it("personel silinince sipariş kalır, personel boşalır ve oran korunur", async () => {
    const p = String((await q("insert into staff (tenant_id, name, commission_rate) values ($1,'Geçici',3) returning id", [A]))[0].id);
    const s = String((await q("insert into sales (tenant_id, total, staff_id, commission_rate) values ($1,500,$2,3) returning id", [A, p]))[0].id);
    await q("delete from staff where id = $1", [p]);
    const r = (await q("select staff_id, commission_rate from sales where id = $1", [s]))[0];
    expect(r.staff_id).toBeNull();
    expect(Number(r.commission_rate)).toBe(3);
  });
});
