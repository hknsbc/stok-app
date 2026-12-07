// Gerçek migration dosyasını (supabase/migrations/20261207_on_muhasebe.sql) bellek içi bir
// Postgres'te (PGlite) çalıştırır; bakiye mantığını, kısıtları, soft delete'i ve RLS'i sınar.
import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

type Row = Record<string, unknown>;
let db: PGlite;

const TENANT_A = "aaaaaaaa-0000-0000-0000-000000000001";
const TENANT_B = "bbbbbbbb-0000-0000-0000-000000000002";
const ids = {} as Record<"wh" | "prod" | "musteri" | "tedarikci" | "kasa" | "kat" | "musteriB", string>;
let grpNakit = "";
let tahId = "";

const q = async (sql: string, params: unknown[] = []): Promise<Row[]> => (await db.query(sql, params)).rows as Row[];
const num = async (sql: string, params: unknown[] = []) => Number((await q(sql, params))[0]?.v);

// Supabase'deki gibi: kullanıcı bağlamı (tenant) + authenticated rolü (RLS devrede)
async function como<T>(tenant: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`select set_config('app.tenant', '${tenant}', false)`);
  await db.exec("set role authenticated");
  try { return await fn(); } finally { await db.exec("reset role"); }
}

const bakiye = (cari: string) => num("select bakiye as v from cari_bakiyeleri where cari_id = $1", [cari]);
const kasaBakiye = () => num("select bakiye as v from kasa_bakiyeleri where kasa_banka_id = $1", [ids.kasa]);
const kalem = (qty: number, price: number) => JSON.stringify([{ product_id: ids.prod, quantity: qty, price, cost: 5 }]);

const STUB = `
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
  create role authenticated; create role anon;
  grant usage on schema public to authenticated, anon;
  alter default privileges in schema public grant all on tables to authenticated;
  alter default privileges in schema public grant all on functions to authenticated;

  create table tenants (id uuid primary key default gen_random_uuid(), name text);
  create function current_tenant_id() returns uuid language sql stable as $$ select nullif(current_setting('app.tenant', true), '')::uuid $$;
  create table profiles (id uuid primary key, tenant_id uuid);
  create table customers (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id),
    name text not null, type text not null default 'musteri', phone text, email text, address text, created_at timestamptz default now());
  create table products (id uuid primary key default gen_random_uuid(), tenant_id uuid not null, name text, price numeric default 0, selling_price numeric default 0, stock integer default 0);
  create table warehouses (id uuid primary key default gen_random_uuid(), tenant_id uuid not null, name text);
  create table sales (id uuid primary key default gen_random_uuid(), tenant_id uuid not null, product_id uuid, customer_id uuid references customers(id),
    warehouse_id uuid, quantity integer, price numeric, total numeric, cost numeric, date date, notes text, payment_method text,
    sale_group_id uuid not null default gen_random_uuid(), created_at timestamptz not null default now());
  create table purchases (id uuid primary key default gen_random_uuid(), tenant_id uuid not null, product_id uuid, customer_id uuid references customers(id),
    warehouse_id uuid, quantity integer, price numeric, total numeric, date date, notes text, created_at timestamptz not null default now());
  create function apply_stock_change(uuid, uuid, uuid, integer, text, text, text default null) returns void language sql as $$ select $$;
  create function record_purchase(p_warehouse uuid, p_product uuid, p_quantity integer, p_price numeric, p_customer uuid default null, p_date date default current_date, p_notes text default null)
    returns uuid language plpgsql as $$ declare v uuid; begin
      insert into purchases (tenant_id, product_id, customer_id, warehouse_id, quantity, price, total, date, notes)
      values (current_tenant_id(), p_product, p_customer, p_warehouse, p_quantity, p_price, p_price * p_quantity, p_date, p_notes) returning id into v;
      return v; end $$;

  do $$ declare t text; begin
    foreach t in array array['customers', 'sales', 'purchases', 'products', 'warehouses'] loop
      execute format('alter table %I enable row level security', t);
      execute format('create policy %I on %I for all using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id())', t || '_t', t);
    end loop;
  end $$;
`;

const MIGRATION = readFileSync(path.join(process.cwd(), "supabase/migrations/20261207_on_muhasebe.sql"), "utf8");
const FATURALAR = readFileSync(path.join(process.cwd(), "supabase/migrations/20261210_invoices.sql"), "utf8");
const OTOMASYON = readFileSync(path.join(process.cwd(), "supabase/migrations/20261211_invoice_accounting.sql"), "utf8");
const KDV = readFileSync(path.join(process.cwd(), "supabase/migrations/20261212_invoice_vat.sql"), "utf8");

beforeAll(async () => {
  db = new PGlite();
  await db.exec(STUB);
  await db.exec(`insert into tenants (id, name) values ('${TENANT_A}', 'A'), ('${TENANT_B}', 'B')`);
  await db.exec(MIGRATION);
  await db.exec(FATURALAR);
  await db.exec(OTOMASYON);
  await db.exec(KDV);

  await como(TENANT_A, async () => {
    ids.wh = (await q("insert into warehouses (tenant_id, name) values ($1, 'D') returning id", [TENANT_A]))[0].id as string;
    ids.prod = (await q("insert into products (tenant_id, name, price, selling_price) values ($1, 'URUN', 5, 100) returning id", [TENANT_A]))[0].id as string;
    ids.musteri = (await q("insert into customers (tenant_id, name, type) values ($1, 'MUSTERI', 'musteri') returning id", [TENANT_A]))[0].id as string;
    ids.tedarikci = (await q("insert into customers (tenant_id, name, type) values ($1, 'TEDARIKCI', 'tedarikci') returning id", [TENANT_A]))[0].id as string;
    ids.kasa = (await q("insert into kasa_banka_hesaplari (tenant_id, ad, tur, acilis_bakiyesi) values ($1, 'KASA', 'kasa', 1000) returning id", [TENANT_A]))[0].id as string;
    ids.kat = (await q("select id from gider_kategorileri where tenant_id = $1 and deleted_at is null order by ad limit 1", [TENANT_A]))[0].id as string;

    // Spec senaryosu
    await q("select record_sale($1, 'veresiye', $2::jsonb, $3)", [ids.wh, kalem(10, 100), ids.musteri]); // 1000 veresiye
    grpNakit = (await q("select record_sale($1, 'nakit', $2::jsonb, $3) as g", [ids.wh, kalem(3, 100), ids.musteri]))[0].g as string; // 300 peşin
    tahId = (await q(
      "insert into tahsilatlar (tenant_id, cari_id, tarih, tutar, odeme_yontemi, kasa_banka_id) values ($1, $2, current_date, 400, 'nakit', $3) returning id",
      [TENANT_A, ids.musteri, ids.kasa]))[0].id as string; // kısmi tahsilat
    await q("select record_purchase($1, $2, 20, 100, $3)", [ids.wh, ids.prod, ids.tedarikci]); // alış 2000
    await q("insert into odemeler (tenant_id, cari_id, tarih, tutar, odeme_yontemi, kasa_banka_id) values ($1, $2, current_date, 750, 'nakit', $3)",
      [TENANT_A, ids.tedarikci, ids.kasa]); // ödeme 750
    await q("insert into giderler (tenant_id, tarih, kategori_id, tutar, cari_id) values ($1, current_date, $2, 500, $3)",
      [TENANT_A, ids.kat, ids.tedarikci]); // cariye bağlı gider 500
    await q("insert into giderler (tenant_id, tarih, kategori_id, tutar, kdv_orani, odeme_yontemi, kasa_banka_id) values ($1, current_date, $2, 200, 20, 'nakit', $3)",
      [TENANT_A, ids.kat, ids.kasa]); // kasa gideri 200
  });
  await db.exec(`insert into customers (id, tenant_id, name) values ('bbbbbbbb-0000-0000-0000-0000000000c1', '${TENANT_B}', 'B-MUSTERI')`);
  ids.musteriB = "bbbbbbbb-0000-0000-0000-0000000000c1";
}, 120_000);

afterAll(async () => { await db?.close(); });

describe("migration", () => {
  it("tekrar çalıştırılabilir (idempotent) ve veriyi bozmaz", async () => {
    const once = await como(TENANT_A, () => bakiye(ids.musteri));
    await db.exec(MIGRATION);
    await db.exec(FATURALAR); // 20261207 görünümleri eski haline getirir; sonraki migration'lar yeniden uygulanır
    await db.exec(FATURALAR);
    await db.exec(OTOMASYON);
    await db.exec(OTOMASYON);
    await db.exec(KDV);
    await db.exec(KDV);
    expect(await como(TENANT_A, () => bakiye(ids.musteri))).toBe(once);
  });

  it("5 tabloda RLS açık, view'lar security_invoker", async () => {
    const t = await q(`select count(*)::int as n from pg_tables where schemaname='public' and rowsecurity
      and tablename in ('kasa_banka_hesaplari','gider_kategorileri','tahsilatlar','odemeler','giderler')`);
    expect(t[0].n).toBe(5);
    const v = await q(`select relname, reloptions::text as o from pg_class where relname in
      ('cari_hareketler','cari_hareketler_bakiyeli','cari_bakiyeleri','kasa_hareketleri','kasa_bakiyeleri')`);
    expect(v).toHaveLength(5);
    for (const r of v) expect(r.o).toContain("security_invoker=true");
  });

  it("her tenant'a 13 varsayılan gider kategorisi yazıldı; yeni tenant'a trigger ile gelir", async () => {
    expect(await num("select count(*)::int as v from gider_kategorileri where tenant_id = $1", [TENANT_A])).toBe(13);
    await db.exec("insert into tenants (id, name) values ('cccccccc-0000-0000-0000-000000000003', 'C')");
    expect(await num("select count(*)::int as v from gider_kategorileri where tenant_id = 'cccccccc-0000-0000-0000-000000000003'")).toBe(13);
  });
});

describe("cari bakiyeleri (spec senaryosu)", () => {
  it("müşteri: borç 1300, alacak 700, bakiye +600 Borçlu", async () => {
    await como(TENANT_A, async () => {
      const r = (await q("select * from cari_bakiyeleri where cari_id = $1", [ids.musteri]))[0];
      expect(Number(r.toplam_borc)).toBe(1300);
      expect(Number(r.toplam_alacak)).toBe(700);
      expect(Number(r.bakiye)).toBe(600);
      expect(r.durum).toBe("Borçlu");
    });
  });

  it("tedarikçi: borç 750, alacak 2500, bakiye −1750 Alacaklı", async () => {
    await como(TENANT_A, async () => {
      const r = (await q("select * from cari_bakiyeleri where cari_id = $1", [ids.tedarikci]))[0];
      expect(Number(r.toplam_borc)).toBe(750);
      expect(Number(r.toplam_alacak)).toBe(2500);
      expect(Number(r.bakiye)).toBe(-1750);
      expect(r.durum).toBe("Alacaklı");
    });
  });

  it("hareketsiz cari Kapalı görünür", async () => {
    await db.exec(`insert into customers (id, tenant_id, name) values ('aaaaaaaa-0000-0000-0000-0000000000c9', '${TENANT_A}', 'BOS')`);
    await como(TENANT_A, async () => {
      const r = (await q("select durum, bakiye from cari_bakiyeleri where cari_id = 'aaaaaaaa-0000-0000-0000-0000000000c9'"))[0];
      expect(r.durum).toBe("Kapalı");
      expect(Number(r.bakiye)).toBe(0);
    });
  });

  it("satış grubu tek borç satırıdır; peşin satış otomatik tahsilat satırı üretir, veresiye üretmez", async () => {
    await como(TENANT_A, async () => {
      expect(await num("select count(*)::int as v from cari_hareketler where cari_id = $1 and islem_turu = 'Satış'", [ids.musteri])).toBe(2);
      expect(await num("select count(*)::int as v from cari_hareketler where cari_id = $1 and islem_turu = 'Peşin tahsilat'", [ids.musteri])).toBe(1);
    });
  });

  it("alış tedarikçiye ALACAK, ödeme BORÇ, cariye bağlı gider ALACAK yazar", async () => {
    await como(TENANT_A, async () => {
      const r = await q("select islem_turu, borc, alacak from cari_hareketler where cari_id = $1 order by islem_turu", [ids.tedarikci]);
      const byTur = Object.fromEntries(r.map((x) => [x.islem_turu as string, [Number(x.borc), Number(x.alacak)]]));
      expect(byTur["Alış"]).toEqual([0, 2000]);
      expect(byTur["Ödeme"]).toEqual([750, 0]);
      expect(byTur["Gider"]).toEqual([0, 500]);
    });
  });

  it("payment_method boş eski satış peşin sayılır (bakiye değişmez)", async () => {
    await como(TENANT_A, async () => {
      await q("update sales set payment_method = null where sale_group_id = $1", [grpNakit]);
      expect(await bakiye(ids.musteri)).toBe(600);
      await q("update sales set payment_method = 'nakit' where sale_group_id = $1", [grpNakit]);
    });
  });

  it("satışı olmayan (carisiz) kayıtlar cari hareketlerine girmez", async () => {
    await como(TENANT_A, async () => {
      const once = await num("select count(*)::int as v from cari_hareketler");
      await q("select record_sale($1, 'nakit', $2::jsonb)", [ids.wh, kalem(1, 100)]);
      expect(await num("select count(*)::int as v from cari_hareketler")).toBe(once);
    });
  });
});

describe("kasa ve gider", () => {
  it("kasa: 1000 + 400 − 750 − 200 = 450", async () => {
    await como(TENANT_A, async () => expect(await kasaBakiye()).toBe(450));
  });

  it("cariye bağlı gider kasayı etkilemez, KDV dahil tutardan hesaplanır", async () => {
    await como(TENANT_A, async () => {
      expect(await num("select kdv_tutari as v from giderler where tutar = 200 and kdv_orani = 20")).toBe(33.33);
      expect(await num("select kdv_tutari as v from giderler where tutar = 500")).toBe(0);
    });
  });
});

describe("ekstre", () => {
  it("devir satırı en üstte; devir + dönem = dönem sonu", async () => {
    await como(TENANT_A, async () => {
      const gelecek = await q("select * from cari_ekstre($1, current_date + 1, current_date + 30)", [ids.musteri]);
      expect(gelecek).toHaveLength(1);
      expect(gelecek[0].islem_turu).toBe("Devir");
      expect(Number(gelecek[0].bakiye)).toBe(600);
      expect(Number(gelecek[0].borc)).toBe(600); // pozitif devir borç sütununda

      const bugun = await q("select * from cari_ekstre($1, current_date, current_date) order by sira", [ids.musteri]);
      expect(bugun).toHaveLength(5);
      expect(bugun[0].islem_turu).toBe("Devir");
      expect(Number(bugun[0].bakiye)).toBe(0);
      expect(Number(bugun[4].bakiye)).toBe(600);
      const borc = bugun.slice(1).reduce((a, r) => a + Number(r.borc), 0);
      const alacak = bugun.slice(1).reduce((a, r) => a + Number(r.alacak), 0);
      expect(borc).toBe(1300);
      expect(alacak).toBe(700);
    });
  });

  it("negatif devir alacak sütununa yazılır (tedarikçi)", async () => {
    await como(TENANT_A, async () => {
      const r = await q("select * from cari_ekstre($1, current_date + 1, current_date + 30)", [ids.tedarikci]);
      expect(Number(r[0].alacak)).toBe(1750);
      expect(Number(r[0].bakiye)).toBe(-1750);
    });
  });

  it("yürüyen bakiye hareket listesiyle ekstrede aynıdır", async () => {
    await como(TENANT_A, async () => {
      const liste = await q("select bakiye from cari_hareketler_bakiyeli where cari_id = $1 order by tarih, olusturma, kaynak_id, sira_no", [ids.musteri]);
      const ekstre = await q("select bakiye from cari_ekstre($1, current_date, current_date) order by sira", [ids.musteri]);
      expect(liste.map((r) => Number(r.bakiye))).toEqual(ekstre.slice(1).map((r) => Number(r.bakiye)));
    });
  });

  it("geçmiş tarihli hareket devire girer", async () => {
    await como(TENANT_A, async () => {
      await q("insert into tahsilatlar (tenant_id, cari_id, tarih, tutar, odeme_yontemi, kasa_banka_id) values ($1, $2, current_date - 60, 100, 'nakit', $3)", [TENANT_A, ids.musteri, ids.kasa]);
      const r = await q("select * from cari_ekstre($1, current_date - 30, current_date) order by sira", [ids.musteri]);
      expect(r[0].islem_turu).toBe("Devir");
      expect(Number(r[0].alacak)).toBe(100); // 100 TL alacak devri
      expect(Number(r[r.length - 1].bakiye)).toBe(500);
      await q("delete from tahsilatlar where cari_id = $1 and tutar = 100", [ids.musteri]).catch(() => undefined);
      await q("update tahsilatlar set deleted_at = now() where cari_id = $1 and tutar = 100", [ids.musteri]);
    });
  });
});

describe("soft delete ve çek/senet", () => {
  it("silinen tahsilat bakiyeden ve kasadan düşer; istemci DELETE yapamaz", async () => {
    await como(TENANT_A, async () => {
      await q("update tahsilatlar set deleted_at = now() where id = $1", [tahId]);
      expect(await bakiye(ids.musteri)).toBe(1000);
      expect(await kasaBakiye()).toBe(50);
      await expect(q("delete from tahsilatlar where id = $1", [tahId])).rejects.toThrow(/permission denied/i);
    });
  });

  it("çek portföyde: cariye hemen, kasaya tahsil edilince; karşılıksız ikisinden de düşer", async () => {
    await como(TENANT_A, async () => {
      const id = (await q(
        `insert into tahsilatlar (tenant_id, cari_id, tarih, tutar, odeme_yontemi, kasa_banka_id, vade_tarihi, cek_durumu)
         values ($1, $2, current_date, 250, 'cek', $3, current_date + 30, 'portfoyde') returning id`,
        [TENANT_A, ids.musteri, ids.kasa]))[0].id as string;
      expect(await bakiye(ids.musteri)).toBe(750);
      expect(await kasaBakiye()).toBe(50);
      await q("update tahsilatlar set cek_durumu = 'tahsil_edildi' where id = $1", [id]);
      expect(await kasaBakiye()).toBe(300);
      await q("update tahsilatlar set cek_durumu = 'karsiliksiz' where id = $1", [id]);
      expect(await bakiye(ids.musteri)).toBe(1000);
      expect(await kasaBakiye()).toBe(50);
    });
  });
});

describe("kısıtlar", () => {
  const ekle = (sql: string, params: unknown[]) => como(TENANT_A, () => q(sql, params));

  it("tutar 0 veya negatif olamaz", async () => {
    await expect(ekle("insert into tahsilatlar (tenant_id, cari_id, tarih, tutar, odeme_yontemi, kasa_banka_id) values ($1,$2,current_date,0,'nakit',$3)", [TENANT_A, ids.musteri, ids.kasa])).rejects.toThrow(/check constraint/i);
    await expect(ekle("insert into odemeler (tenant_id, cari_id, tarih, tutar, odeme_yontemi, kasa_banka_id) values ($1,$2,current_date,-5,'nakit',$3)", [TENANT_A, ids.tedarikci, ids.kasa])).rejects.toThrow(/check constraint/i);
    await expect(ekle("insert into giderler (tenant_id, tarih, tutar) values ($1,current_date,0)", [TENANT_A])).rejects.toThrow(/check constraint/i);
  });

  it("tarih zorunlu", async () => {
    await expect(ekle("insert into tahsilatlar (tenant_id, cari_id, tarih, tutar, odeme_yontemi) values ($1,$2,null,10,'nakit')", [TENANT_A, ids.musteri])).rejects.toThrow(/null value/i);
    await expect(ekle("insert into giderler (tenant_id, tarih, tutar) values ($1,null,10)", [TENANT_A])).rejects.toThrow(/null value/i);
  });

  it("çek/senet vadesiz olamaz; çek dışı yöntemde çek durumu olamaz", async () => {
    await expect(ekle("insert into tahsilatlar (tenant_id, cari_id, tarih, tutar, odeme_yontemi, cek_durumu) values ($1,$2,current_date,10,'cek','portfoyde')", [TENANT_A, ids.musteri])).rejects.toThrow(/check constraint/i);
    await expect(ekle("insert into tahsilatlar (tenant_id, cari_id, tarih, tutar, odeme_yontemi, cek_durumu) values ($1,$2,current_date,10,'nakit','portfoyde')", [TENANT_A, ids.musteri])).rejects.toThrow(/check constraint/i);
  });

  it("cariye bağlı gider kasa/banka ile birlikte olamaz", async () => {
    await expect(ekle("insert into giderler (tenant_id, tarih, tutar, cari_id, kasa_banka_id) values ($1,current_date,10,$2,$3)", [TENANT_A, ids.tedarikci, ids.kasa])).rejects.toThrow(/check constraint/i);
  });

  it("geçersiz ödeme yöntemi ve KDV oranı reddedilir", async () => {
    await expect(ekle("insert into tahsilatlar (tenant_id, cari_id, tarih, tutar, odeme_yontemi) values ($1,$2,current_date,10,'bitcoin')", [TENANT_A, ids.musteri])).rejects.toThrow(/check constraint/i);
    await expect(ekle("insert into giderler (tenant_id, tarih, tutar, kdv_orani) values ($1,current_date,10,150)", [TENANT_A])).rejects.toThrow(/check constraint/i);
  });

  it("record_sale: veresiye için cari zorunlu, geçersiz yöntem reddedilir, veresiye bakiye oluşturur", async () => {
    await expect(ekle("select record_sale($1, 'veresiye', $2::jsonb)", [ids.wh, kalem(1, 10)])).rejects.toThrow(/cari seçilmelidir/i);
    await expect(ekle("select record_sale($1, 'bitcoin', $2::jsonb, $3)", [ids.wh, kalem(1, 10), ids.musteri])).rejects.toThrow(/Geçersiz ödeme yöntemi/i);
    const once = await como(TENANT_A, () => bakiye(ids.musteri));
    await ekle("select record_sale($1, 'veresiye', $2::jsonb, $3)", [ids.wh, kalem(2, 50), ids.musteri]);
    expect(await como(TENANT_A, () => bakiye(ids.musteri))).toBe(once + 100);
  });
});

describe("tenant izolasyonu (B kullanıcısı)", () => {
  it("A'nın tablo ve view verisini görmez", async () => {
    await como(TENANT_B, async () => {
      for (const tbl of ["tahsilatlar", "odemeler", "giderler", "kasa_banka_hesaplari", "cari_hareketler", "cari_bakiyeleri", "kasa_bakiyeleri", "kasa_hareketleri"]) {
        const n = await num(`select count(*)::int as v from ${tbl} where tenant_id = $1`, [TENANT_A]);
        expect(n, `${tbl} A verisini sızdırıyor`).toBe(0);
      }
      expect(await num("select count(*)::int as v from gider_kategorileri where tenant_id = $1", [TENANT_A])).toBe(0);
    });
  });

  it("A tenant'ına kayıt yazamaz", async () => {
    await expect(como(TENANT_B, () => q(
      "insert into tahsilatlar (tenant_id, cari_id, tarih, tutar, odeme_yontemi, kasa_banka_id) values ($1,$2,current_date,10,'nakit',$3)",
      [TENANT_A, ids.musteri, ids.kasa]))).rejects.toThrow(/row-level security|Cari hesap bulunamadı/i);
    // Referans da kendi tenant'ında olsa bile tenant_id=A yazılamaz (RLS WITH CHECK)
    await expect(como(TENANT_B, () => q(
      "insert into giderler (tenant_id, tarih, tutar) values ($1,current_date,10)", [TENANT_A]))).rejects.toThrow(/row-level security/i);
  });

  it("kendi tenant'ına ama A'nın cari/kasa/kategorisine bağlı kayıt yazamaz", async () => {
    await expect(como(TENANT_B, () => q(
      "insert into tahsilatlar (tenant_id, cari_id, tarih, tutar, odeme_yontemi) values ($1,$2,current_date,10,'nakit')",
      [TENANT_B, ids.musteri]))).rejects.toThrow(/Cari hesap bulunamadı/);
    await expect(como(TENANT_B, () => q(
      "insert into odemeler (tenant_id, cari_id, tarih, tutar, odeme_yontemi, kasa_banka_id) values ($1,$2,current_date,10,'nakit',$3)",
      [TENANT_B, ids.musteriB, ids.kasa]))).rejects.toThrow(/Kasa\/banka hesabı bulunamadı/);
    await expect(como(TENANT_B, () => q(
      "insert into giderler (tenant_id, tarih, tutar, kategori_id) values ($1,current_date,10,$2)",
      [TENANT_B, ids.kat]))).rejects.toThrow(/Gider kategorisi bulunamadı/);
  });

  it("A'nın kaydını güncelleyemez / silemez", async () => {
    await como(TENANT_B, async () => {
      await q("update tahsilatlar set tutar = 1 where cari_id = $1", [ids.musteri]); // RLS: 0 satır
    });
    await como(TENANT_A, async () => expect(await bakiye(ids.musteri)).toBeGreaterThan(900));
  });

  it("A carisinin ekstresinde veri sızmaz (yalnız boş Devir satırı)", async () => {
    await como(TENANT_B, async () => {
      const r = await q("select * from cari_ekstre($1, current_date - 365, current_date)", [ids.musteri]);
      expect(r).toHaveLength(1);
      expect(Number(r[0].bakiye)).toBe(0);
    });
  });

  it("anon rolü hiçbir muhasebe tablosunu okuyamaz", async () => {
    await db.exec("set role anon");
    try {
      await expect(q("select * from tahsilatlar")).rejects.toThrow(/permission denied/i);
      await expect(q("select * from cari_hareketler")).rejects.toThrow(/permission denied/i);
    } finally { await db.exec("reset role"); }
  });
});

describe("cari fatura bilgileri migration'ı", () => {
  const FATURA = readFileSync(path.join(process.cwd(), "supabase/migrations/20261209_customers_invoice_info.sql"), "utf8");
  const ekle = (vergiNo: string | null) => como(TENANT_A, () => q(
    "insert into customers (tenant_id, name, company_name, tax_office, tax_number, billing_address) values ($1, 'F', 'Firma A.Ş.', 'Çankaya', $2, 'Adres') returning id",
    [TENANT_A, vergiNo]));

  it("kolonlar eklenir, tekrar çalıştırılabilir, mevcut kayıtlar bozulmaz", async () => {
    const once = await num("select count(*)::int as v from customers");
    await db.exec(FATURA);
    await db.exec(FATURA);
    expect(await num("select count(*)::int as v from customers")).toBe(once);
    const cols = await q("select column_name from information_schema.columns where table_name = 'customers' and column_name in ('company_name','tax_office','tax_number','billing_address')");
    expect(cols).toHaveLength(4);
    expect(await num("select count(*)::int as v from customers where company_name is not null")).toBe(0);
  });

  it("vergi no 10 veya 11 haneli rakam olmalı, boş olabilir", async () => {
    await expect(ekle("1234567890")).resolves.toHaveLength(1); // vergi no
    await expect(ekle("12345678901")).resolves.toHaveLength(1); // TC kimlik no
    await expect(ekle(null)).resolves.toHaveLength(1);
    for (const kotu of ["123456789", "123456789012", "12345abcde", "1234 567890"]) {
      await expect(ekle(kotu), kotu).rejects.toThrow(/check constraint/i);
    }
  });

  it("başka tenant'ın cari fatura bilgisi görünmez (RLS)", async () => {
    await como(TENANT_B, async () => {
      expect(await num("select count(*)::int as v from customers where company_name = 'Firma A.Ş.'")).toBe(0);
    });
  });
});

describe("alış / satış faturaları", () => {
  const kalemler = (...k: [number, number][]) => JSON.stringify(k.map(([qty, price]) => ({ product_id: ids.prod, quantity: qty, price })));
  let urun2 = "";

  it("kolonlar ve fonksiyon eklenir; mevcut alış satırları ayrı grup alır", async () => {
    const cols = await q("select column_name from information_schema.columns where table_name in ('purchases','sales') and column_name in ('purchase_group_id','invoice_no')");
    expect(cols).toHaveLength(3); // purchases: 2, sales: 1
    expect(await num("select count(distinct purchase_group_id)::int as v from purchases")).toBe(await num("select count(*)::int as v from purchases"));
  });

  it("çok kalemli alış faturası cari borcunda TEK satır, belge no = fatura no", async () => {
    await como(TENANT_A, async () => {
      urun2 = (await q("insert into products (tenant_id, name, price, selling_price) values ($1, 'URUN-2', 7, 20) returning id", [TENANT_A]))[0].id as string;
      const once = await num("select bakiye as v from cari_bakiyeleri where cari_id = $1", [ids.tedarikci]);
      await q("select record_purchase_invoice($1, $2, $3::jsonb, current_date, ' ALF-001 ')", [
        ids.wh, ids.tedarikci,
        JSON.stringify([{ product_id: ids.prod, quantity: 10, price: 12.5 }, { product_id: urun2, quantity: 4, price: 30 }]),
      ]);
      // 10×12,5 + 4×30 = 245 → tedarikçi ALACAK
      expect(await num("select bakiye as v from cari_bakiyeleri where cari_id = $1", [ids.tedarikci])).toBe(once - 245);
      const r = await q("select * from cari_hareketler where cari_id = $1 and belge_no = 'ALF-001'", [ids.tedarikci]);
      expect(r).toHaveLength(1);
      expect(r[0].islem_turu).toBe("Alış");
      expect(Number(r[0].alacak)).toBe(245);
      expect(String(r[0].aciklama)).toContain("URUN-2 ×4");
      expect(await num("select count(*)::int as v from purchases where invoice_no = 'ALF-001'")).toBe(2); // boşluklar kırpıldı
    });
  });

  it("fatura no yoksa belge no grup kimliğinden türetilir", async () => {
    await como(TENANT_A, async () => {
      const g = (await q("select record_purchase_invoice($1, $2, $3::jsonb) as g", [ids.wh, ids.tedarikci, kalemler([1, 10])]))[0].g as string;
      const r = await q("select belge_no from cari_hareketler where kaynak_id = $1", [g]);
      expect(r[0].belge_no).toBe(g.slice(0, 8).toUpperCase());
    });
  });

  it("alış faturası: tedarikçi zorunlu, kalem zorunlu, geçersiz miktar/fiyat reddedilir; hiçbir şey yazılmaz", async () => {
    await como(TENANT_A, async () => {
      const once = await num("select count(*)::int as v from purchases");
      await expect(q("select record_purchase_invoice($1, null, $2::jsonb)", [ids.wh, kalemler([1, 10])])).rejects.toThrow(/tedarikçi/i);
      await expect(q("select record_purchase_invoice($1, $2, '[]'::jsonb)", [ids.wh, ids.tedarikci])).rejects.toThrow(/kalemi yok/i);
      await expect(q("select record_purchase_invoice($1, $2, $3::jsonb)", [ids.wh, ids.tedarikci, kalemler([0, 10])])).rejects.toThrow(/miktar/i);
      await expect(q("select record_purchase_invoice($1, $2, $3::jsonb)", [ids.wh, ids.tedarikci, kalemler([1, -5])])).rejects.toThrow(/fiyat/i);
      // ikinci kalem hatalıysa birinci kalem de yazılmamalı (tek transaction)
      await expect(q("select record_purchase_invoice($1, $2, $3::jsonb)", [ids.wh, ids.tedarikci, kalemler([1, 10], [2, -1])])).rejects.toThrow(/fiyat/i);
      expect(await num("select count(*)::int as v from purchases")).toBe(once);
    });
  });

  it("başka tenant'ın carisiyle fatura yazılamaz", async () => {
    await expect(como(TENANT_B, () => q("select record_purchase_invoice($1, $2, $3::jsonb)", [ids.wh, ids.musteri, kalemler([1, 10])]))).rejects.toThrow(/Cari hesap bulunamadı/);
  });

  it("satış faturası no'su cari hareketinde belge no olur; peşin tahsilat satırı da aynı no'yu taşır", async () => {
    await como(TENANT_A, async () => {
      const g = (await q("select record_sale($1, 'veresiye', $2::jsonb, $3) as g", [ids.wh, kalem(2, 100), ids.musteri]))[0].g as string;
      await q("update sales set invoice_no = 'SF-2026-001' where sale_group_id = $1", [g]);
      const r = await q("select islem_turu, belge_no, borc from cari_hareketler where kaynak_id = $1", [g]);
      expect(r).toHaveLength(1); // veresiye: yalnız borç satırı
      expect(r[0].belge_no).toBe("SF-2026-001");

      const g2 = (await q("select record_sale($1, 'nakit', $2::jsonb, $3) as g", [ids.wh, kalem(1, 100), ids.musteri]))[0].g as string;
      await q("update sales set invoice_no = 'SF-2026-002' where sale_group_id = $1", [g2]);
      const r2 = await q("select islem_turu, belge_no from cari_hareketler where kaynak_id = $1 order by sira_no", [g2]);
      expect(r2.map((x) => x.islem_turu)).toEqual(["Satış", "Peşin tahsilat"]);
      expect(r2.every((x) => x.belge_no === "SF-2026-002")).toBe(true);
    });
  });

  it("bakiye hesabı fatura sonrası tutarlı: devir + hareketler = son bakiye", async () => {
    await como(TENANT_A, async () => {
      const r = await q("select * from cari_ekstre($1, current_date, current_date) order by sira", [ids.tedarikci]);
      const borc = r.slice(1).reduce((a, x) => a + Number(x.borc), 0);
      const alacak = r.slice(1).reduce((a, x) => a + Number(x.alacak), 0);
      expect(Number(r[r.length - 1].bakiye)).toBe(Number(r[0].borc) - Number(r[0].alacak) + borc - alacak);
      expect(Number(r[r.length - 1].bakiye)).toBe(await num("select bakiye as v from cari_bakiyeleri where cari_id = $1", [ids.tedarikci]));
    });
  });
});

describe("fatura → stok ve muhasebe otomasyonu (20261211)", () => {
  const kalem = (qty: number, price: number) => JSON.stringify([{ product_id: ids.prod, quantity: qty, price, cost: 5 }]);

  it("ürün kolonları: stok no, KDV (varsayılan %20), barkod vb. eklenir", async () => {
    const cols = await q("select column_name from information_schema.columns where table_name = 'products' and column_name in ('stock_no','vat_rate','barcode','selling_price','category','unit','min_stock')");
    expect(cols).toHaveLength(7);
    await como(TENANT_A, async () => {
      expect(await num("select vat_rate as v from products where id = $1", [ids.prod])).toBe(20);
    });
  });

  it("stok numarası tenant içinde benzersiz (büyük/küçük harf duyarsız), boş olabilir, başka tenant'ta tekrar edebilir", async () => {
    const ekle = (tenant: string, no: string | null) => como(tenant, () => q("insert into products (tenant_id, name, stock_no) values ($1, 'X', $2)", [tenant, no]));
    await ekle(TENANT_A, "0001");
    await expect(ekle(TENANT_A, "0001")).rejects.toThrow(/unique|duplicate/i);
    await ekle(TENANT_A, "ABC-1");
    await expect(ekle(TENANT_A, "abc-1")).rejects.toThrow(/unique|duplicate/i);
    await ekle(TENANT_A, null);
    await ekle(TENANT_A, null);
    await ekle(TENANT_B, "0001");
  });

  it("KDV oranı 0-100 arasında olmalı", async () => {
    await expect(como(TENANT_A, () => q("insert into products (tenant_id, name, vat_rate) values ($1, 'K', 150)", [TENANT_A]))).rejects.toThrow(/check constraint/i);
    await como(TENANT_A, () => q("insert into products (tenant_id, name, vat_rate) values ($1, 'K0', 0)", [TENANT_A]));
  });

  it("alış faturası ürünün alış fiyatını faturadaki birim fiyata günceller", async () => {
    await como(TENANT_A, async () => {
      const p2 = (await q("insert into products (tenant_id, name, price) values ($1, 'FIYATLI', 5) returning id", [TENANT_A]))[0].id as string;
      await q("select record_purchase_invoice($1, $2, $3::jsonb)", [ids.wh, ids.tedarikci, JSON.stringify([{ product_id: p2, quantity: 3, price: 17.5 }])]);
      expect(await num("select price as v from products where id = $1", [p2])).toBe(17.5);
    });
  });

  it("peşin satış faturası seçilen kasaya otomatik girer; cari bakiyesi değişmez", async () => {
    await como(TENANT_A, async () => {
      const kasaOnce = await kasaBakiye();
      const cariOnce = await bakiye(ids.musteri);
      const g = (await q("select record_sale($1, 'nakit', $2::jsonb, $3) as g", [ids.wh, kalem(4, 100), ids.musteri]))[0].g as string;
      await q("update sales set invoice_no = 'PS-1', kasa_banka_id = $2 where sale_group_id = $1", [g, ids.kasa]);
      expect(await kasaBakiye()).toBe(kasaOnce + 400);
      expect(await bakiye(ids.musteri)).toBe(cariOnce); // borç + otomatik peşin tahsilat = net 0
      const h = await q("select islem_turu, belge_no, giris, cikis from kasa_hareketleri where kaynak_id = $1", [g]);
      expect(h).toHaveLength(1);
      expect(h[0].islem_turu).toBe("Satış (peşin)");
      expect(h[0].belge_no).toBe("PS-1");
      expect(Number(h[0].giris)).toBe(400);
    });
  });

  it("çok kalemli peşin satış kasada tek satır olur", async () => {
    await como(TENANT_A, async () => {
      const g = (await q("select record_sale($1, 'banka', $2::jsonb) as g", [ids.wh, JSON.stringify([
        { product_id: ids.prod, quantity: 1, price: 100 }, { product_id: ids.prod, quantity: 2, price: 50 }])]))[0].g as string;
      await q("update sales set kasa_banka_id = $2 where sale_group_id = $1", [g, ids.kasa]);
      const h = await q("select giris from kasa_hareketleri where kaynak_id = $1", [g]);
      expect(h).toHaveLength(1);
      expect(Number(h[0].giris)).toBe(200);
    });
  });

  it("veresiye satış ve hesapsız peşin satış kasaya girmez", async () => {
    await como(TENANT_A, async () => {
      const once = await kasaBakiye();
      const g1 = (await q("select record_sale($1, 'veresiye', $2::jsonb, $3) as g", [ids.wh, kalem(1, 100), ids.musteri]))[0].g as string;
      await q("update sales set kasa_banka_id = $2 where sale_group_id = $1", [g1, ids.kasa]); // veresiyede kasa yok sayılır
      await q("select record_sale($1, 'nakit', $2::jsonb) as g", [ids.wh, kalem(1, 100)]); // hesap seçilmedi
      expect(await kasaBakiye()).toBe(once);
    });
  });

  it("başka tenant'ın kasa hesabı satışa bağlanamaz", async () => {
    await db.exec(`insert into kasa_banka_hesaplari (id, tenant_id, ad, tur) values ('bbbbbbbb-0000-0000-0000-0000000000b1', '${TENANT_B}', 'B-KASA', 'kasa')`);
    await como(TENANT_A, async () => {
      const g = (await q("select record_sale($1, 'nakit', $2::jsonb) as g", [ids.wh, kalem(1, 100)]))[0].g as string;
      await expect(q("update sales set kasa_banka_id = 'bbbbbbbb-0000-0000-0000-0000000000b1' where sale_group_id = $1", [g])).rejects.toThrow(/Kasa.banka hesabı bulunamadı/);
    });
  });

  it("kasa bakiyesi = açılış + girişler − çıkışlar (peşin satış, tahsilat, ödeme, gider birlikte)", async () => {
    await como(TENANT_A, async () => {
      const r = (await q("select acilis_bakiyesi, toplam_giris, toplam_cikis, bakiye from kasa_bakiyeleri where kasa_banka_id = $1", [ids.kasa]))[0];
      expect(Number(r.bakiye)).toBe(Number(r.acilis_bakiyesi) + Number(r.toplam_giris) - Number(r.toplam_cikis));
    });
  });
});

describe("fatura KDV hesabı (20261212)", () => {
  const sat = (odeme: string, items: unknown[], cari: string | null = ids.musteri) =>
    q("select record_sale($1, $2, $3::jsonb, $4) as g", [ids.wh, odeme, JSON.stringify(items), cari]).then((r) => r[0].g as string);

  it("kolonlar eklenir; KDV verilmeyen kalem %0 sayılır (eski davranış)", async () => {
    const cols = await q("select column_name from information_schema.columns where table_name in ('sales','purchases') and column_name in ('vat_rate','vat_amount')");
    expect(cols).toHaveLength(4);
    await como(TENANT_A, async () => {
      const g = await sat("veresiye", [{ product_id: ids.prod, quantity: 1, price: 100 }]);
      const r = (await q("select total, vat_rate, vat_amount from sales where sale_group_id = $1", [g]))[0];
      expect([Number(r.total), Number(r.vat_rate), Number(r.vat_amount)]).toEqual([100, 0, 0]);
    });
  });

  it("satış faturası: matrah KDV hariç saklanır, KDV ayrı, cari borcu KDV DAHİL", async () => {
    await como(TENANT_A, async () => {
      const once = await bakiye(ids.musteri);
      const g = await sat("veresiye", [{ product_id: ids.prod, quantity: 2, price: 100, vat_rate: 20 }]);
      const r = (await q("select total, vat_rate, vat_amount from sales where sale_group_id = $1", [g]))[0];
      expect([Number(r.total), Number(r.vat_rate), Number(r.vat_amount)]).toEqual([200, 20, 40]);
      expect(await bakiye(ids.musteri)).toBe(once + 240);
      const h = (await q("select borc from cari_hareketler where kaynak_id = $1", [g]))[0];
      expect(Number(h.borc)).toBe(240);
    });
  });

  it("çok kalemli, farklı oranlı fatura: satır KDV'leri yuvarlanıp toplanır", async () => {
    await como(TENANT_A, async () => {
      const p2 = (await q("insert into products (tenant_id, name) values ($1, 'KDV-2') returning id", [TENANT_A]))[0].id as string;
      const g = await sat("veresiye", [
        { product_id: ids.prod, quantity: 3, price: 33.33, vat_rate: 20 }, // 99,99 → KDV 20,00 (19,998)
        { product_id: p2, quantity: 1, price: 10, vat_rate: 10 }, // 10,00 → KDV 1,00
      ]);
      const t = (await q("select sum(total) as m, sum(vat_amount) as k from sales where sale_group_id = $1", [g]))[0];
      expect([Number(t.m), Number(t.k)]).toEqual([109.99, 21]);
      expect(Number((await q("select borc from cari_hareketler where kaynak_id = $1", [g]))[0].borc)).toBe(130.99);
    });
  });

  it("peşin satış KDV dahil tutarla kasaya girer; cari net 0", async () => {
    await como(TENANT_A, async () => {
      const kasaOnce = await kasaBakiye();
      const cariOnce = await bakiye(ids.musteri);
      const g = await sat("nakit", [{ product_id: ids.prod, quantity: 2, price: 100, vat_rate: 20 }]);
      await q("update sales set kasa_banka_id = $2 where sale_group_id = $1", [g, ids.kasa]);
      expect(await kasaBakiye()).toBe(kasaOnce + 240);
      expect(await bakiye(ids.musteri)).toBe(cariOnce);
      const h = await q("select islem_turu, borc, alacak from cari_hareketler where kaynak_id = $1 order by sira_no", [g]);
      expect(h.map((x) => [x.islem_turu, Number(x.borc), Number(x.alacak)])).toEqual([["Satış", 240, 0], ["Peşin tahsilat", 0, 240]]);
    });
  });

  it("alış faturası: tedarikçiye KDV DAHİL alacak yazılır, ürün alış fiyatı KDV HARİÇ kalır", async () => {
    await como(TENANT_A, async () => {
      const p3 = (await q("insert into products (tenant_id, name, price) values ($1, 'ALIS-KDV', 1) returning id", [TENANT_A]))[0].id as string;
      const once = await bakiye(ids.tedarikci);
      const g = (await q("select record_purchase_invoice($1, $2, $3::jsonb) as g", [ids.wh, ids.tedarikci, JSON.stringify([{ product_id: p3, quantity: 10, price: 50, vat_rate: 20 }])]))[0].g as string;
      expect(await bakiye(ids.tedarikci)).toBe(once - 600); // 500 + 100 KDV
      const r = (await q("select total, vat_amount from purchases where purchase_group_id = $1", [g]))[0];
      expect([Number(r.total), Number(r.vat_amount)]).toEqual([500, 100]);
      expect(await num("select price as v from products where id = $1", [p3])).toBe(50);
      expect(Number((await q("select alacak from cari_hareketler where kaynak_id = $1", [g]))[0].alacak)).toBe(600);
    });
  });

  it("geçersiz KDV oranı reddedilir ve hiçbir şey yazılmaz (stok dahil tek transaction)", async () => {
    await como(TENANT_A, async () => {
      const once = await num("select count(*)::int as v from sales");
      await expect(sat("veresiye", [{ product_id: ids.prod, quantity: 1, price: 10, vat_rate: -1 }])).rejects.toThrow(/KDV/);
      await expect(sat("veresiye", [{ product_id: ids.prod, quantity: 1, price: 10, vat_rate: 101 }])).rejects.toThrow(/KDV/);
      expect(await num("select count(*)::int as v from sales")).toBe(once);
      await expect(q("select record_purchase_invoice($1, $2, $3::jsonb)", [ids.wh, ids.tedarikci, JSON.stringify([{ product_id: ids.prod, quantity: 1, price: 10, vat_rate: 200 }])])).rejects.toThrow(/KDV/);
    });
  });

  it("ekstre KDV dahil tutarları taşır ve devir + hareketler = son bakiye", async () => {
    await como(TENANT_A, async () => {
      const r = await q("select * from cari_ekstre($1, current_date, current_date) order by sira", [ids.musteri]);
      const borc = r.slice(1).reduce((a, x) => a + Number(x.borc), 0);
      const alacak = r.slice(1).reduce((a, x) => a + Number(x.alacak), 0);
      expect(Number(r[r.length - 1].bakiye)).toBeCloseTo(Number(r[0].borc) - Number(r[0].alacak) + borc - alacak, 2);
      expect(Number(r[r.length - 1].bakiye)).toBeCloseTo(await bakiye(ids.musteri), 2);
    });
  });
});
