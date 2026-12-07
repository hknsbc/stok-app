-- ============================================================================
-- ÖN MUHASEBE — kasa/banka, tahsilat, ödeme, gider + cari hareket view'ları
-- ============================================================================
-- Cari hesap = mevcut public.customers (musteri / tedarikci / her_ikisi).
-- Bakiye HİÇBİR tabloda saklanmaz; cari_hareketler view'ından hesaplanır:
--   Bakiye = Toplam Borç − Toplam Alacak
--   > 0  → cari "Borçlu"   (bizim alacağımız)
--   < 0  → cari "Alacaklı" (bizim borcumuz)
--   = 0  → "Kapalı"
-- Yönler: satış → BORÇ | tahsilat → ALACAK | alış → ALACAK | ödeme → BORÇ
--         cariye bağlı gider → ALACAK (tedarikçiye borcumuz artar)
--
-- Satış ödeme yöntemi: nakit/banka/kredi_kart (peşin) satış, ekstrede borç
-- satırının yanında aynı tutarda otomatik "Peşin tahsilat" alacağı üretir
-- (bakiye değişmez). Yalnızca 'veresiye' satış bakiye oluşturur. payment_method
-- boş eski satırlar peşin sayılır.
--
-- View'lar security_invoker = true: RLS çağıran kullanıcıyla işler, tenantlar
-- birbirinin verisini göremez. (Postgres 15+; Supabase'de varsayılan.)
--
-- Nasıl çalıştırılır: Supabase Dashboard → SQL Editor → yapıştır → Run.
-- Tekrar çalıştırılabilir (idempotent). Önkoşul: current_tenant_id(),
-- account_can_read(), account_can_write() (önceki migration'lar).
-- ============================================================================

-- ── 1) Tablolar ─────────────────────────────────────────────────────────────

create table if not exists public.kasa_banka_hesaplari (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  ad text not null,
  tur text not null check (tur in ('kasa', 'banka', 'pos')),
  iban text,
  acilis_bakiyesi numeric(14,2) not null default 0,
  para_birimi text not null default 'TRY',
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  deleted_at timestamptz
);

create table if not exists public.gider_kategorileri (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  ad text not null,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  deleted_at timestamptz
);
create unique index if not exists gider_kategorileri_ad_uq
  on public.gider_kategorileri (tenant_id, lower(ad)) where deleted_at is null;

create table if not exists public.tahsilatlar (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  cari_id uuid not null references public.customers(id) on delete restrict,
  tarih date not null,
  tutar numeric(14,2) not null check (tutar > 0),
  odeme_yontemi text not null check (odeme_yontemi in ('nakit', 'havale_eft', 'kredi_karti', 'cek', 'senet')),
  kasa_banka_id uuid references public.kasa_banka_hesaplari(id) on delete restrict,
  vade_tarihi date,
  cek_durumu text check (cek_durumu in ('portfoyde', 'tahsil_edildi', 'karsiliksiz')),
  belge_no text,
  aciklama text,
  satis_group_id uuid,           -- ilişkili satış/fatura (opsiyonel, sales.sale_group_id)
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  deleted_at timestamptz,
  constraint tahsilat_cek_vade check (odeme_yontemi not in ('cek', 'senet') or vade_tarihi is not null),
  constraint tahsilat_cek_durum check ((odeme_yontemi in ('cek', 'senet')) = (cek_durumu is not null))
);

create table if not exists public.odemeler (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  cari_id uuid not null references public.customers(id) on delete restrict,
  tarih date not null,
  tutar numeric(14,2) not null check (tutar > 0),
  odeme_yontemi text not null check (odeme_yontemi in ('nakit', 'havale_eft', 'kredi_karti', 'cek', 'senet')),
  kasa_banka_id uuid references public.kasa_banka_hesaplari(id) on delete restrict,
  vade_tarihi date,
  cek_durumu text check (cek_durumu in ('beklemede', 'odendi', 'karsiliksiz')),
  belge_no text,
  aciklama text,
  alis_id uuid,                  -- ilişkili alış (opsiyonel, purchases.id)
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  deleted_at timestamptz,
  constraint odeme_cek_vade check (odeme_yontemi not in ('cek', 'senet') or vade_tarihi is not null),
  constraint odeme_cek_durum check ((odeme_yontemi in ('cek', 'senet')) = (cek_durumu is not null))
);

-- tutar KDV DAHİL toplamdır; kdv_tutari orandan türetilir.
create table if not exists public.giderler (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  tarih date not null,
  kategori_id uuid references public.gider_kategorileri(id) on delete restrict,
  tutar numeric(14,2) not null check (tutar > 0),
  kdv_orani numeric(5,2) not null default 0 check (kdv_orani >= 0 and kdv_orani <= 100),
  kdv_tutari numeric(14,2) generated always as (round(tutar - tutar / (1 + kdv_orani / 100), 2)) stored,
  odeme_yontemi text check (odeme_yontemi in ('nakit', 'havale_eft', 'kredi_karti', 'cek', 'senet')),
  kasa_banka_id uuid references public.kasa_banka_hesaplari(id) on delete restrict,
  cari_id uuid references public.customers(id) on delete restrict,
  belge_no text,
  aciklama text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  deleted_at timestamptz,
  -- Cariye bağlı giderin kasaya etkisi Ödemeler kaydından gelir (çift sayım olmasın).
  constraint gider_cari_kasa check (cari_id is null or kasa_banka_id is null)
);

create index if not exists tahsilatlar_cari_idx on public.tahsilatlar (tenant_id, cari_id, tarih) where deleted_at is null;
create index if not exists tahsilatlar_tarih_idx on public.tahsilatlar (tenant_id, tarih) where deleted_at is null;
create index if not exists tahsilatlar_vade_idx on public.tahsilatlar (tenant_id, vade_tarihi) where deleted_at is null and cek_durumu = 'portfoyde';
create index if not exists odemeler_cari_idx on public.odemeler (tenant_id, cari_id, tarih) where deleted_at is null;
create index if not exists odemeler_tarih_idx on public.odemeler (tenant_id, tarih) where deleted_at is null;
create index if not exists odemeler_vade_idx on public.odemeler (tenant_id, vade_tarihi) where deleted_at is null and cek_durumu = 'beklemede';
create index if not exists giderler_tarih_idx on public.giderler (tenant_id, tarih) where deleted_at is null;
create index if not exists giderler_cari_idx on public.giderler (tenant_id, cari_id) where deleted_at is null and cari_id is not null;

-- ── 2) Tenantlar arası referans koruması ────────────────────────────────────
-- FK kontrolü RLS'i atlar; başka tenant'ın cari/kasa/kategori id'si yazılamasın.
-- SECURITY INVOKER: RLS devrede, yani yalnızca kendi tenant'ının satırları görünür.
create or replace function public.on_muhasebe_ref_check()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare r jsonb := to_jsonb(new);
begin
  if r->>'cari_id' is not null and not exists (
    select 1 from customers where id = (r->>'cari_id')::uuid and tenant_id = new.tenant_id) then
    raise exception 'Cari hesap bulunamadı';
  end if;
  if r->>'kasa_banka_id' is not null and not exists (
    select 1 from kasa_banka_hesaplari where id = (r->>'kasa_banka_id')::uuid and tenant_id = new.tenant_id) then
    raise exception 'Kasa/banka hesabı bulunamadı';
  end if;
  if r->>'kategori_id' is not null and not exists (
    select 1 from gider_kategorileri where id = (r->>'kategori_id')::uuid and tenant_id = new.tenant_id) then
    raise exception 'Gider kategorisi bulunamadı';
  end if;
  return new;
end;
$$;

drop trigger if exists tahsilatlar_ref_check on public.tahsilatlar;
create trigger tahsilatlar_ref_check before insert or update on public.tahsilatlar
  for each row execute function public.on_muhasebe_ref_check();
drop trigger if exists odemeler_ref_check on public.odemeler;
create trigger odemeler_ref_check before insert or update on public.odemeler
  for each row execute function public.on_muhasebe_ref_check();
drop trigger if exists giderler_ref_check on public.giderler;
create trigger giderler_ref_check before insert or update on public.giderler
  for each row execute function public.on_muhasebe_ref_check();

-- ── 3) RLS ─────────────────────────────────────────────────────────────────
-- Client'a DELETE policy'si verilmez: silme = deleted_at güncellemesi (soft delete).
do $$
declare
  t text;
  tables text[] := array['kasa_banka_hesaplari', 'gider_kategorileri', 'tahsilatlar', 'odemeler', 'giderler'];
begin
  foreach t in array tables loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke delete on public.%I from authenticated', t);

    execute format('drop policy if exists %I on public.%I', t || '_tenant_select', t);
    execute format('create policy %I on public.%I for select using (tenant_id = public.current_tenant_id())', t || '_tenant_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_tenant_insert', t);
    execute format('create policy %I on public.%I for insert with check (tenant_id = public.current_tenant_id())', t || '_tenant_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_tenant_update', t);
    execute format('create policy %I on public.%I for update using (tenant_id = public.current_tenant_id()) with check (tenant_id = public.current_tenant_id())', t || '_tenant_update', t);

    -- Abonelik/aktiflik kilidi (20261023b ile aynı desen)
    -- Abonelik/aktiflik kilidi: yalnızca 20261023b uygulanmışsa (fonksiyonlar varsa) eklenir.
    if to_regprocedure('public.account_can_read()') is not null
       and to_regprocedure('public.account_can_write()') is not null then
      execute format('drop policy if exists %I on public.%I', t || '_account_read', t);
      execute format('create policy %I on public.%I as restrictive for select using (public.account_can_read())', t || '_account_read', t);
      execute format('drop policy if exists %I on public.%I', t || '_account_write_ins', t);
      execute format('create policy %I on public.%I as restrictive for insert with check (public.account_can_write())', t || '_account_write_ins', t);
      execute format('drop policy if exists %I on public.%I', t || '_account_write_upd', t);
      execute format('create policy %I on public.%I as restrictive for update using (public.account_can_write()) with check (public.account_can_write())', t || '_account_write_upd', t);
    else
      raise notice 'account_can_read/write yok (20261023b uygulanmamış): % için abonelik kilidi atlandı', t;
    end if;
  end loop;
end $$;

-- ── 4) Varsayılan gider kategorileri ───────────────────────────────────────
create or replace function public.seed_gider_kategorileri(p_tenant uuid)
returns void
language sql
security definer
set search_path = public
as $$
  insert into gider_kategorileri (tenant_id, ad)
  select p_tenant, k
  from unnest(array['Kira', 'Elektrik', 'Su', 'Doğalgaz', 'İnternet / Telefon', 'Maaş', 'Kargo / Nakliye',
                    'Vergi / SGK', 'Yakıt', 'Bakım / Onarım', 'Ofis / Kırtasiye', 'Reklam / Pazarlama', 'Diğer']) as k
  where not exists (select 1 from gider_kategorileri g where g.tenant_id = p_tenant and lower(g.ad) = lower(k) and g.deleted_at is null);
$$;
revoke execute on function public.seed_gider_kategorileri(uuid) from public, anon, authenticated;

create or replace function public.tenants_seed_gider_kategorileri()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.seed_gider_kategorileri(new.id);
  return new;
end;
$$;
drop trigger if exists tenants_seed_gider_kategorileri on public.tenants;
create trigger tenants_seed_gider_kategorileri after insert on public.tenants
  for each row execute function public.tenants_seed_gider_kategorileri();

-- Mevcut tenantlar için tek seferlik seed
select public.seed_gider_kategorileri(id) from public.tenants;

-- ── 5) Satışta 'veresiye' yöntemi (record_sale, tek fark: izinli liste) ─────
create or replace function public.record_sale(
  p_warehouse uuid,
  p_payment_method text,
  p_items jsonb,
  p_customer uuid default null,
  p_date date default current_date,
  p_notes text default null,
  p_reference text default 'yeni_satis'
) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_tenant uuid := current_tenant_id();
  v_group uuid := gen_random_uuid();
  v_item jsonb;
  v_qty integer;
  v_price numeric;
  v_cost numeric;
begin
  if v_tenant is null then raise exception 'Tenant bulunamadı'; end if;
  if p_payment_method is not null and p_payment_method not in ('nakit', 'banka', 'kredi_kart', 'veresiye') then
    raise exception 'Geçersiz ödeme yöntemi';
  end if;
  if p_payment_method = 'veresiye' and p_customer is null then
    raise exception 'Veresiye satış için cari seçilmelidir';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Satış kalemi yok';
  end if;

  for v_item in
    select value from jsonb_array_elements(p_items) order by value->>'product_id'
  loop
    v_qty := (v_item->>'quantity')::integer;
    v_price := (v_item->>'price')::numeric;
    v_cost := coalesce((v_item->>'cost')::numeric, 0);
    if v_qty is null or v_qty <= 0 then raise exception 'Geçersiz miktar'; end if;
    if v_price is null or v_price < 0 then raise exception 'Geçersiz fiyat'; end if;

    perform apply_stock_change(
      v_tenant, (v_item->>'product_id')::uuid, p_warehouse, -v_qty, 'satis', p_reference
    );

    insert into sales (
      tenant_id, product_id, customer_id, warehouse_id, quantity, price, total, cost,
      date, notes, payment_method, sale_group_id
    ) values (
      v_tenant, (v_item->>'product_id')::uuid, p_customer, p_warehouse, v_qty, v_price,
      v_price * v_qty, v_cost * v_qty, p_date, p_notes, p_payment_method, v_group
    );
  end loop;

  return v_group;
end;
$$;

-- ── 6) cari_hareketler: tek doğru kaynak ───────────────────────────────────
-- sira_no: aynı kaynağın alt satırları için (satış=0, peşin tahsilat=1).
drop view if exists public.cari_hareketler_bakiyeli;
drop view if exists public.cari_bakiyeleri;
drop view if exists public.cari_hareketler;

create view public.cari_hareketler
with (security_invoker = true) as
with satis as (
  select
    s.tenant_id, s.customer_id as cari_id, s.sale_group_id as kaynak_id, s.date as tarih,
    coalesce(s.payment_method, 'nakit') as odeme,
    sum(s.total)::numeric as toplam,
    min(s.created_at) as olusturma,
    string_agg(coalesce(p.name, 'Ürün') || ' ×' || s.quantity::text, ', ') as ozet
  from public.sales s
  left join public.products p on p.id = s.product_id
  where s.customer_id is not null
  group by s.tenant_id, s.customer_id, s.sale_group_id, s.date, coalesce(s.payment_method, 'nakit')
)
-- Satış → BORÇ
select tenant_id, cari_id, tarih, 'Satış'::text as islem_turu, 'satis'::text as kaynak_tablo, kaynak_id,
       upper(left(kaynak_id::text, 8)) as belge_no, ozet as aciklama,
       toplam as borc, 0::numeric as alacak, olusturma, 0 as sira_no
from satis
union all
-- Peşin satış → otomatik tahsilat (bakiyeyi etkilemez)
select tenant_id, cari_id, tarih, 'Peşin tahsilat', 'satis', kaynak_id,
       upper(left(kaynak_id::text, 8)),
       'Peşin ödeme (' || case odeme when 'nakit' then 'Nakit' when 'banka' then 'Banka' when 'kredi_kart' then 'Kredi kartı' else odeme end || ')',
       0::numeric, toplam, olusturma, 1
from satis
where odeme <> 'veresiye'
union all
-- Alış → ALACAK
select pu.tenant_id, pu.customer_id, pu.date, 'Alış', 'alis', pu.id,
       upper(left(pu.id::text, 8)),
       coalesce(p.name, 'Ürün') || ' ×' || pu.quantity::text,
       0::numeric, pu.total::numeric, pu.created_at, 0
from public.purchases pu
left join public.products p on p.id = pu.product_id
where pu.customer_id is not null
union all
-- Tahsilat → ALACAK (karşılıksız çek/senet hariç)
select t.tenant_id, t.cari_id, t.tarih, 'Tahsilat', 'tahsilat', t.id,
       t.belge_no,
       concat_ws(' · ',
         case t.odeme_yontemi when 'nakit' then 'Nakit' when 'havale_eft' then 'Havale/EFT'
           when 'kredi_karti' then 'Kredi kartı' when 'cek' then 'Çek' else 'Senet' end,
         nullif(t.aciklama, '')),
       0::numeric, t.tutar, t.created_at, 0
from public.tahsilatlar t
where t.deleted_at is null and t.cek_durumu is distinct from 'karsiliksiz'
union all
-- Ödeme → BORÇ
select o.tenant_id, o.cari_id, o.tarih, 'Ödeme', 'odeme', o.id,
       o.belge_no,
       concat_ws(' · ',
         case o.odeme_yontemi when 'nakit' then 'Nakit' when 'havale_eft' then 'Havale/EFT'
           when 'kredi_karti' then 'Kredi kartı' when 'cek' then 'Çek' else 'Senet' end,
         nullif(o.aciklama, '')),
       o.tutar, 0::numeric, o.created_at, 0
from public.odemeler o
where o.deleted_at is null and o.cek_durumu is distinct from 'karsiliksiz'
union all
-- Cariye bağlı gider → ALACAK
select g.tenant_id, g.cari_id, g.tarih, 'Gider', 'gider', g.id,
       g.belge_no,
       concat_ws(' · ', k.ad, nullif(g.aciklama, '')),
       0::numeric, g.tutar, g.created_at, 0
from public.giderler g
left join public.gider_kategorileri k on k.id = g.kategori_id
where g.deleted_at is null and g.cari_id is not null;

-- Yürüyen bakiye (cari başına, kronolojik)
create view public.cari_hareketler_bakiyeli
with (security_invoker = true) as
select h.*,
       sum(h.borc - h.alacak) over (
         partition by h.tenant_id, h.cari_id
         order by h.tarih, h.olusturma, h.kaynak_id, h.sira_no
         rows between unbounded preceding and current row
       ) as bakiye
from public.cari_hareketler h;

-- Cari başına toplamlar: hiçbir yerde saklanmaz
create view public.cari_bakiyeleri
with (security_invoker = true) as
select c.tenant_id, c.id as cari_id, c.name as ad, c.type as tip, c.phone as telefon,
       coalesce(h.toplam_borc, 0) as toplam_borc,
       coalesce(h.toplam_alacak, 0) as toplam_alacak,
       coalesce(h.toplam_borc, 0) - coalesce(h.toplam_alacak, 0) as bakiye,
       case
         when coalesce(h.toplam_borc, 0) - coalesce(h.toplam_alacak, 0) > 0 then 'Borçlu'
         when coalesce(h.toplam_borc, 0) - coalesce(h.toplam_alacak, 0) < 0 then 'Alacaklı'
         else 'Kapalı'
       end as durum
from public.customers c
left join (
  select cari_id, sum(borc) as toplam_borc, sum(alacak) as toplam_alacak
  from public.cari_hareketler group by cari_id
) h on h.cari_id = c.id;

-- Ekstre: p_bas'tan önceki bakiye "Devir" satırı olarak en üstte
create or replace function public.cari_ekstre(p_cari uuid, p_bas date, p_bit date)
returns table (
  sira bigint, tarih date, islem_turu text, belge_no text, aciklama text,
  borc numeric, alacak numeric, bakiye numeric
)
language sql
stable
security invoker
set search_path = public
as $$
  with devir as (
    select coalesce(sum(borc - alacak), 0) as b
    from cari_hareketler where cari_id = p_cari and tarih < p_bas
  ),
  satirlar as (
    select 0 as ord, p_bas as tarih, 'Devir'::text as islem_turu, null::text as belge_no,
           'Önceki dönemden devir'::text as aciklama,
           greatest(d.b, 0) as borc, greatest(-d.b, 0) as alacak,
           null::timestamptz as olusturma, null::uuid as kaynak_id, 0 as sira_no
    from devir d
    union all
    select 1, h.tarih, h.islem_turu, h.belge_no, h.aciklama, h.borc, h.alacak,
           h.olusturma, h.kaynak_id, h.sira_no
    from cari_hareketler h
    where h.cari_id = p_cari and h.tarih between p_bas and p_bit
  )
  select row_number() over (order by ord, tarih, olusturma, kaynak_id, sira_no) as sira,
         tarih, islem_turu, belge_no, aciklama, borc, alacak,
         sum(borc - alacak) over (order by ord, tarih, olusturma, kaynak_id, sira_no
                                  rows between unbounded preceding and current row) as bakiye
  from satirlar
  order by ord, tarih, olusturma, kaynak_id, sira_no;
$$;
revoke execute on function public.cari_ekstre(uuid, date, date) from public, anon;
grant execute on function public.cari_ekstre(uuid, date, date) to authenticated;

-- ── 7) Kasa & banka ────────────────────────────────────────────────────────
-- Çek/senet yalnızca tahsil/ödendi olunca kasaya yansır.
-- Not: satış ekranındaki peşin ödemeler bir kasa hesabına bağlı değildir, buraya girmez.
drop view if exists public.kasa_bakiyeleri;
drop view if exists public.kasa_hareketleri;

create view public.kasa_hareketleri
with (security_invoker = true) as
select t.tenant_id, t.kasa_banka_id, t.tarih, 'Tahsilat'::text as islem_turu, t.id as kaynak_id,
       t.belge_no, t.aciklama, t.tutar as giris, 0::numeric as cikis, t.created_at
from public.tahsilatlar t
where t.deleted_at is null and t.kasa_banka_id is not null
  and (t.odeme_yontemi not in ('cek', 'senet') or t.cek_durumu = 'tahsil_edildi')
union all
select o.tenant_id, o.kasa_banka_id, o.tarih, 'Ödeme', o.id, o.belge_no, o.aciklama,
       0::numeric, o.tutar, o.created_at
from public.odemeler o
where o.deleted_at is null and o.kasa_banka_id is not null
  and (o.odeme_yontemi not in ('cek', 'senet') or o.cek_durumu = 'odendi')
union all
select g.tenant_id, g.kasa_banka_id, g.tarih, 'Gider', g.id, g.belge_no, g.aciklama,
       0::numeric, g.tutar, g.created_at
from public.giderler g
where g.deleted_at is null and g.kasa_banka_id is not null;

create view public.kasa_bakiyeleri
with (security_invoker = true) as
select k.tenant_id, k.id as kasa_banka_id, k.ad, k.tur, k.iban, k.para_birimi, k.acilis_bakiyesi,
       coalesce(h.giris, 0) as toplam_giris,
       coalesce(h.cikis, 0) as toplam_cikis,
       k.acilis_bakiyesi + coalesce(h.giris, 0) - coalesce(h.cikis, 0) as bakiye
from public.kasa_banka_hesaplari k
left join (
  select kasa_banka_id, sum(giris) as giris, sum(cikis) as cikis
  from public.kasa_hareketleri group by kasa_banka_id
) h on h.kasa_banka_id = k.id
where k.deleted_at is null;

revoke all on public.cari_hareketler, public.cari_hareketler_bakiyeli, public.cari_bakiyeleri,
              public.kasa_hareketleri, public.kasa_bakiyeleri from anon;
grant select on public.cari_hareketler, public.cari_hareketler_bakiyeli, public.cari_bakiyeleri,
                public.kasa_hareketleri, public.kasa_bakiyeleri to authenticated;

-- ============================================================================
-- Doğrulama (SQL Editor'de ayrıca çalıştırın):
--   select tablename, rowsecurity from pg_tables
--   where schemaname = 'public' and tablename in
--     ('kasa_banka_hesaplari','gider_kategorileri','tahsilatlar','odemeler','giderler');
--   select relname, reloptions from pg_class
--   where relname in ('cari_hareketler','cari_bakiyeleri','kasa_bakiyeleri');  -- security_invoker=true
-- ============================================================================
