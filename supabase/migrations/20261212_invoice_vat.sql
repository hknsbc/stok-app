-- ============================================================================
-- FATURA KDV HESABI
-- ============================================================================
-- Müşteriden KDV DAHİL tahsil edilir, tedarikçiye KDV DAHİL ödenir. Bu yüzden:
--   sales / purchases:  total      = KDV HARİÇ tutar (matrah) — raporlar/ciro bu alanı kullanır
--                       vat_rate   = satır KDV oranı (%)
--                       vat_amount = satır KDV tutarı = round(matrah × oran / 100, 2)
--   KDV dahil tutar = total + vat_amount
-- Cari bakiye (borç/alacak), peşin satışın kasa girişi ve faturanın "kalan" tutarı
-- KDV dahil toplam üzerinden hesaplanır. Mevcut kayıtlarda KDV 0'dır → bakiyeler değişmez.
--
-- record_sale ve record_purchase_invoice: kalemlerde isteğe bağlı "vat_rate" alanı
-- (yoksa 0). Fonksiyon imzaları aynı kalır.
--
-- Nasıl çalıştırılır: Supabase Dashboard → SQL Editor → yapıştır → Run.
-- Önkoşul: 20261207, 20261210, 20261211 çalıştırılmış olmalı. Tekrar çalıştırılabilir.
-- ============================================================================

-- ── 1) Kolonlar ────────────────────────────────────────────────────────────
alter table public.sales add column if not exists vat_rate numeric(5,2) not null default 0;
alter table public.sales add column if not exists vat_amount numeric(14,2) not null default 0;
alter table public.purchases add column if not exists vat_rate numeric(5,2) not null default 0;
alter table public.purchases add column if not exists vat_amount numeric(14,2) not null default 0;

-- ── 2) record_sale: kalemde KDV ────────────────────────────────────────────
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
  v_vat numeric;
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
    v_vat := coalesce((v_item->>'vat_rate')::numeric, 0);
    if v_qty is null or v_qty <= 0 then raise exception 'Geçersiz miktar'; end if;
    if v_price is null or v_price < 0 then raise exception 'Geçersiz fiyat'; end if;
    if v_vat < 0 or v_vat > 100 then raise exception 'Geçersiz KDV oranı'; end if;

    perform apply_stock_change(
      v_tenant, (v_item->>'product_id')::uuid, p_warehouse, -v_qty, 'satis', p_reference
    );

    insert into sales (
      tenant_id, product_id, customer_id, warehouse_id, quantity, price, total, cost,
      date, notes, payment_method, sale_group_id, vat_rate, vat_amount
    ) values (
      v_tenant, (v_item->>'product_id')::uuid, p_customer, p_warehouse, v_qty, v_price,
      v_price * v_qty, v_cost * v_qty, p_date, p_notes, p_payment_method, v_group,
      v_vat, round(v_price * v_qty * v_vat / 100, 2)
    );
  end loop;

  return v_group;
end;
$$;

-- ── 3) record_purchase_invoice: kalemde KDV ────────────────────────────────
create or replace function public.record_purchase_invoice(
  p_warehouse uuid,
  p_customer uuid,
  p_items jsonb,
  p_date date default current_date,
  p_invoice_no text default null,
  p_notes text default null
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
  v_vat numeric;
begin
  if v_tenant is null then raise exception 'Tenant bulunamadı'; end if;
  if p_customer is null then raise exception 'Alış faturası için tedarikçi (cari) seçilmelidir'; end if;
  if not exists (select 1 from customers where id = p_customer and tenant_id = v_tenant) then
    raise exception 'Cari hesap bulunamadı';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Fatura kalemi yok';
  end if;

  for v_item in
    select value from jsonb_array_elements(p_items) order by value->>'product_id'
  loop
    v_qty := (v_item->>'quantity')::integer;
    v_price := (v_item->>'price')::numeric;
    v_vat := coalesce((v_item->>'vat_rate')::numeric, 0);
    if v_qty is null or v_qty <= 0 then raise exception 'Geçersiz miktar'; end if;
    if v_price is null or v_price < 0 then raise exception 'Geçersiz fiyat'; end if;
    if v_vat < 0 or v_vat > 100 then raise exception 'Geçersiz KDV oranı'; end if;

    perform apply_stock_change(
      v_tenant, (v_item->>'product_id')::uuid, p_warehouse, v_qty, 'alis', 'alis_faturasi'
    );

    insert into purchases (
      tenant_id, product_id, customer_id, warehouse_id, quantity, price, total,
      date, notes, purchase_group_id, invoice_no, vat_rate, vat_amount
    ) values (
      v_tenant, (v_item->>'product_id')::uuid, p_customer, p_warehouse, v_qty, v_price,
      v_price * v_qty, p_date, p_notes, v_group, nullif(btrim(p_invoice_no), ''),
      v_vat, round(v_price * v_qty * v_vat / 100, 2)
    );

    -- Ürünün alış fiyatı = faturadaki KDV HARİÇ birim fiyat
    update products set price = v_price
    where id = (v_item->>'product_id')::uuid and tenant_id = v_tenant;
  end loop;

  return v_group;
end;
$$;

revoke execute on function public.record_purchase_invoice(uuid, uuid, jsonb, date, text, text) from public, anon;
grant execute on function public.record_purchase_invoice(uuid, uuid, jsonb, date, text, text) to authenticated;

-- ── 4) cari_hareketler: KDV DAHİL tutar ────────────────────────────────────
drop view if exists public.cari_hareketler_bakiyeli;
drop view if exists public.cari_bakiyeleri;
drop view if exists public.cari_hareketler;

create view public.cari_hareketler
with (security_invoker = true) as
with satis as (
  select
    s.tenant_id, s.customer_id as cari_id, s.sale_group_id as kaynak_id, s.date as tarih,
    coalesce(s.payment_method, 'nakit') as odeme,
    sum(s.total + s.vat_amount)::numeric as toplam,
    min(s.created_at) as olusturma,
    max(nullif(btrim(s.invoice_no), '')) as fatura_no,
    string_agg(coalesce(p.name, 'Ürün') || ' ×' || s.quantity::text, ', ') as ozet
  from public.sales s
  left join public.products p on p.id = s.product_id
  where s.customer_id is not null
  group by s.tenant_id, s.customer_id, s.sale_group_id, s.date, coalesce(s.payment_method, 'nakit')
),
alis as (
  select
    pu.tenant_id, pu.customer_id as cari_id, pu.purchase_group_id as kaynak_id, pu.date as tarih,
    sum(pu.total + pu.vat_amount)::numeric as toplam,
    min(pu.created_at) as olusturma,
    max(nullif(btrim(pu.invoice_no), '')) as fatura_no,
    string_agg(coalesce(p.name, 'Ürün') || ' ×' || pu.quantity::text, ', ') as ozet
  from public.purchases pu
  left join public.products p on p.id = pu.product_id
  where pu.customer_id is not null
  group by pu.tenant_id, pu.customer_id, pu.purchase_group_id, pu.date
)
-- Satış → BORÇ (KDV dahil)
select tenant_id, cari_id, tarih, 'Satış'::text as islem_turu, 'satis'::text as kaynak_tablo, kaynak_id,
       coalesce(fatura_no, upper(left(kaynak_id::text, 8))) as belge_no, ozet as aciklama,
       toplam as borc, 0::numeric as alacak, olusturma, 0 as sira_no
from satis
union all
-- Peşin satış → otomatik tahsilat (bakiyeyi etkilemez)
select tenant_id, cari_id, tarih, 'Peşin tahsilat', 'satis', kaynak_id,
       coalesce(fatura_no, upper(left(kaynak_id::text, 8))),
       'Peşin ödeme (' || case odeme when 'nakit' then 'Nakit' when 'banka' then 'Banka' when 'kredi_kart' then 'Kredi kartı' else odeme end || ')',
       0::numeric, toplam, olusturma, 1
from satis
where odeme <> 'veresiye'
union all
-- Alış faturası → ALACAK (KDV dahil)
select tenant_id, cari_id, tarih, 'Alış', 'alis', kaynak_id,
       coalesce(fatura_no, upper(left(kaynak_id::text, 8))), ozet,
       0::numeric, toplam, olusturma, 0
from alis
union all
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
select g.tenant_id, g.cari_id, g.tarih, 'Gider', 'gider', g.id,
       g.belge_no,
       concat_ws(' · ', k.ad, nullif(g.aciklama, '')),
       0::numeric, g.tutar, g.created_at, 0
from public.giderler g
left join public.gider_kategorileri k on k.id = g.kategori_id
where g.deleted_at is null and g.cari_id is not null;

create view public.cari_hareketler_bakiyeli
with (security_invoker = true) as
select h.*,
       sum(h.borc - h.alacak) over (
         partition by h.tenant_id, h.cari_id
         order by h.tarih, h.olusturma, h.kaynak_id, h.sira_no
         rows between unbounded preceding and current row
       ) as bakiye
from public.cari_hareketler h;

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

revoke all on public.cari_hareketler, public.cari_hareketler_bakiyeli, public.cari_bakiyeleri from anon;
grant select on public.cari_hareketler, public.cari_hareketler_bakiyeli, public.cari_bakiyeleri to authenticated;

-- ── 5) kasa_hareketleri: peşin satış KDV DAHİL tahsil edilir ───────────────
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
where g.deleted_at is null and g.kasa_banka_id is not null
union all
select s.tenant_id, s.kasa_banka_id, s.date, 'Satış (peşin)', s.sale_group_id,
       coalesce(max(nullif(btrim(s.invoice_no), '')), upper(left(s.sale_group_id::text, 8))),
       'Peşin satış (' || case coalesce(s.payment_method, 'nakit') when 'nakit' then 'Nakit' when 'banka' then 'Banka' else 'Kredi kartı' end || ')',
       sum(s.total + s.vat_amount)::numeric, 0::numeric, min(s.created_at)
from public.sales s
where s.kasa_banka_id is not null and coalesce(s.payment_method, 'nakit') <> 'veresiye'
group by s.tenant_id, s.kasa_banka_id, s.sale_group_id, s.date, coalesce(s.payment_method, 'nakit');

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

revoke all on public.kasa_hareketleri, public.kasa_bakiyeleri from anon;
grant select on public.kasa_hareketleri, public.kasa_bakiyeleri to authenticated;

notify pgrst, 'reload schema';
