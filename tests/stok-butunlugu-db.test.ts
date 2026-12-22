// 20261214_stok_butunlugu.sql'i gerçek atomik stok migration'ının üzerinde bellek içi Postgres'te (PGlite) çalıştırır:
// toplam stok senkronu (eski tetikleyiciyle çift sayım olmaması dahil), iptalde stok iadesi ve manuel giriş/çıkış.
import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let db: PGlite;
const T = "aaaaaaaa-0000-0000-0000-000000000001";
const ids = {} as Record<"prod" | "wh1" | "wh2", string>;

const q = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows as Record<string, unknown>[];
const num = async (sql: string, params: unknown[] = []) => Number((await q(sql, params))[0]?.v);
const toplam = () => num("select stock as v from products where id = $1", [ids.prod]);
const depo = (w: string) => num("select coalesce(sum(quantity),0) as v from product_stock where product_id = $1 and warehouse_id = $2", [ids.prod, w]);
const sql = (f: string) => readFileSync(path.join(process.cwd(), "supabase/migrations", f), "utf8");

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create role authenticated; create role anon;
    create table tenants (id uuid primary key);
    create function current_tenant_id() returns uuid language sql stable as $$ select '${T}'::uuid $$;
    create table products (id uuid primary key default gen_random_uuid(), tenant_id uuid not null, name text, price numeric default 0, stock integer default 0);
    create table warehouses (id uuid primary key default gen_random_uuid(), tenant_id uuid not null, name text, is_default boolean default false, created_at timestamptz default now());
    create table product_stock (id uuid primary key default gen_random_uuid(), tenant_id uuid not null, product_id uuid not null, warehouse_id uuid not null,
      quantity integer not null default 0, updated_at timestamptz default now(), unique (product_id, warehouse_id));
    create table stock_movements (id uuid primary key default gen_random_uuid(), tenant_id uuid not null, product_id uuid not null, warehouse_id uuid,
      change_type text not null, quantity_delta integer not null, previous_quantity integer, new_quantity integer, reference_type text, note text,
      created_by uuid, created_at timestamptz default now());
    create table sales (id uuid primary key default gen_random_uuid(), tenant_id uuid not null, product_id uuid, customer_id uuid, warehouse_id uuid,
      quantity integer, price numeric, total numeric, cost numeric, date date, notes text, payment_method text,
      sale_group_id uuid not null default gen_random_uuid(), einvoice_status text not null default 'yok', created_at timestamptz not null default now());
    create table purchases (id uuid primary key default gen_random_uuid(), tenant_id uuid not null, product_id uuid, customer_id uuid, warehouse_id uuid,
      quantity integer, price numeric, total numeric, date date, notes text, purchase_group_id uuid not null default gen_random_uuid(), created_at timestamptz not null default now());
    -- Canlıda var olabilecek eski tetikleyiciyi taklit eder: satış products.stock'tan düşer, alış ekler
    create function legacy_stock() returns trigger language plpgsql as $$ begin
      if tg_table_name = 'sales' then update products set stock = stock - new.quantity where id = new.product_id;
      else update products set stock = stock + new.quantity where id = new.product_id; end if; return null; end $$;
    create trigger a_legacy after insert on sales for each row execute function legacy_stock();
    create trigger a_legacy after insert on purchases for each row execute function legacy_stock();
  `);
  await db.exec(sql("20261023_atomic_stock.sql"));
  await db.exec(sql("20261214_stok_butunlugu.sql"));

  await db.query("insert into tenants values ($1)", [T]);
  ids.wh1 = String((await q("insert into warehouses (tenant_id, name, is_default) values ($1,'Merkez',true) returning id", [T]))[0].id);
  ids.wh2 = String((await q("insert into warehouses (tenant_id, name) values ($1,'Şube') returning id", [T]))[0].id);
  ids.prod = String((await q("insert into products (tenant_id, name, stock) values ($1,'Ürün',0) returning id", [T]))[0].id);
});
afterAll(async () => { await db.close(); });

const alis = (adet: number, w = ids.wh1) => q("select record_purchase($1,$2,$3,5) as v", [w, ids.prod, adet]);
const satis = async (adet: number, w = ids.wh1) =>
  String((await q("select record_sale($1,'nakit',$2::jsonb) as v", [w, JSON.stringify([{ product_id: ids.prod, quantity: adet, price: 10, cost: 5 }])]))[0].v);

describe("stok bütünlüğü", () => {
  it("alış ve satış toplam stoğu doğru yazar (eski tetikleyici olsa da çift sayım yok)", async () => {
    await alis(10);
    expect(await toplam()).toBe(10);
    await satis(3);
    expect(await toplam()).toBe(7);
    expect(await depo(ids.wh1)).toBe(7);
  });

  it("transfer toplamı değiştirmez, depo dağılımı doğru", async () => {
    await q("select transfer_stock($1,$2,$3,2)", [ids.prod, ids.wh1, ids.wh2]);
    expect(await toplam()).toBe(7);
    expect(await depo(ids.wh1)).toBe(5);
    expect(await depo(ids.wh2)).toBe(2);
  });

  it("sayım düzeltmesi toplam stoğa yansır", async () => {
    await q("select set_stock_quantity($1,$2,6)", [ids.prod, ids.wh1]);
    expect(await toplam()).toBe(8);
  });

  it("manuel giriş/çıkış: yön tipten gelir, stok yetmezse reddeder, geçersiz tip reddedilir", async () => {
    await q("select record_stock_adjustment($1,$2,'fire',1,'bozuk')", [ids.prod, ids.wh1]);
    expect(await toplam()).toBe(7);
    await q("select record_stock_adjustment($1,$2,'iade_giris',3)", [ids.prod, ids.wh1]);
    expect(await toplam()).toBe(10);
    await expect(q("select record_stock_adjustment($1,$2,'fire',999)", [ids.prod, ids.wh1])).rejects.toThrow(/Yetersiz stok/);
    await expect(q("select record_stock_adjustment($1,$2,'xyz',1)", [ids.prod, ids.wh1])).rejects.toThrow(/Geçersiz hareket tipi/);
    const h = await q("select change_type, quantity_delta from stock_movements where change_type in ('fire','iade_giris') order by created_at");
    expect(h.map((r) => [r.change_type, Number(r.quantity_delta)])).toEqual([["fire", -1], ["iade_giris", 3]]);
  });

  it("sipariş iptali stoğu geri ekler ve satırları siler", async () => {
    const once = await toplam();
    const g = await satis(4);
    expect(await toplam()).toBe(once - 4);
    await q("select cancel_sale_order($1)", [g]);
    expect(await toplam()).toBe(once);
    expect(await num("select count(*) as v from sales where sale_group_id = $1", [g])).toBe(0);
  });

  it("e-faturası kesilmiş sipariş iptal edilemez", async () => {
    const g = await satis(1);
    await q("update sales set einvoice_status = 'gonderildi' where sale_group_id = $1", [g]);
    await expect(q("select cancel_sale_order($1)", [g])).rejects.toThrow(/E-faturası kesilmiş/);
    expect(await num("select count(*) as v from sales where sale_group_id = $1", [g])).toBe(1);
  });

  it("alış faturası iptali stoğu düşer; ürün satıldıysa reddeder ve hiçbir şeyi değiştirmez", async () => {
    const once = await toplam();
    await alis(5, ids.wh2);
    const grup = String((await q("select purchase_group_id as v from purchases order by created_at desc limit 1"))[0].v);
    await q("select cancel_purchase_invoice($1)", [grup]);
    expect(await toplam()).toBe(once);

    await alis(5, ids.wh2);
    const grup2 = String((await q("select purchase_group_id as v from purchases order by created_at desc limit 1"))[0].v);
    await satis(depoKalan(await depo(ids.wh2)), ids.wh2); // şube deposunu boşalt
    const onceToplam = await toplam();
    await expect(q("select cancel_purchase_invoice($1)", [grup2])).rejects.toThrow(/Yetersiz stok/);
    expect(await toplam()).toBe(onceToplam);
    expect(await num("select count(*) as v from purchases where purchase_group_id = $1", [grup2])).toBe(1);
  });
});

const depoKalan = (n: number) => n;
