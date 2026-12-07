-- ============================================================================
-- FATURA → STOK + MUHASEBE OTOMASYONU
-- ============================================================================
-- 1) products: uygulamanın beklediği kolonlar (eksik olanlar eklenir; var olana dokunulmaz).
--    Canlı veritabanında Stok sayfasının ürün sorgusu 400 dönüyordu.
--    Ayrıca stock_no (stok numarası) ve vat_rate (KDV %, varsayılan 20) eklenir.
-- 2) Alış faturası: ürünün alış fiyatı (products.price) faturadaki birim fiyata güncellenir
--    ("son alış fiyatı"). Stok girişi zaten record_purchase_invoice içinde yapılır.
-- 3) Satış faturası: peşin ödemede seçilen kasa/banka hesabına otomatik giriş.
--    sales.kasa_banka_id eklenir; kasa_hareketleri ve kasa_bakiyeleri bunu içerir.
--    Cari hesapta peşin satış zaten borç + otomatik tahsilat (net 0) olarak görünür.
--
-- Nasıl çalıştırılır: Supabase Dashboard → SQL Editor → yapıştır → Run.
-- Önkoşul: 20261207_on_muhasebe.sql ve 20261210_invoices.sql çalıştırılmış olmalı.
-- Tekrar çalıştırılabilir (idempotent).
-- ============================================================================

-- ── 1) products kolonları ──────────────────────────────────────────────────
alter table public.products add column if not exists barcode text;
alter table public.products add column if not exists selling_price numeric not null default 0;
alter table public.products add column if not exists category text;
alter table public.products add column if not exists unit text not null default 'adet';
alter table public.products add column if not exists min_stock integer not null default 5;

-- Stok numarası ve KDV oranı (Stok ekranı: stok no, stok adı, adet, fiyat, KDV)
alter table public.products add column if not exists stock_no text;
alter table public.products add column if not exists vat_rate numeric(5,2) not null default 20;
alter table public.products drop constraint if exists products_vat_rate_check;
alter table public.products add constraint products_vat_rate_check check (vat_rate >= 0 and vat_rate <= 100);
-- Aynı tenant'ta aynı stok numarası iki üründe olamaz (boş olabilir)
create unique index if not exists products_stock_no_uq
  on public.products (tenant_id, lower(stock_no)) where stock_no is not null and stock_no <> '';

-- ── 2) Alış faturası: alış fiyatı güncellenir ──────────────────────────────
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
    if v_qty is null or v_qty <= 0 then raise exception 'Geçersiz miktar'; end if;
    if v_price is null or v_price < 0 then raise exception 'Geçersiz fiyat'; end if;

    -- Stok girişi (depo bazlı) + stok hareketi
    perform apply_stock_change(
      v_tenant, (v_item->>'product_id')::uuid, p_warehouse, v_qty, 'alis', 'alis_faturasi'
    );

    insert into purchases (
      tenant_id, product_id, customer_id, warehouse_id, quantity, price, total,
      date, notes, purchase_group_id, invoice_no
    ) values (
      v_tenant, (v_item->>'product_id')::uuid, p_customer, p_warehouse, v_qty, v_price,
      v_price * v_qty, p_date, p_notes, v_group, nullif(btrim(p_invoice_no), '')
    );

    -- Ürünün alış fiyatı = faturadaki birim fiyat (stok değeri ve satış maliyeti buna göre)
    update products set price = v_price
    where id = (v_item->>'product_id')::uuid and tenant_id = v_tenant;
  end loop;

  return v_group;
end;
$$;

revoke execute on function public.record_purchase_invoice(uuid, uuid, jsonb, date, text, text) from public, anon;
grant execute on function public.record_purchase_invoice(uuid, uuid, jsonb, date, text, text) to authenticated;

-- ── 3) Satış: peşin ödeme kasa/banka hesabına işlenir ──────────────────────
alter table public.sales add column if not exists kasa_banka_id uuid references public.kasa_banka_hesaplari(id) on delete restrict;

-- Başka tenant'ın kasa hesabı yazılamasın (FK kontrolü RLS'i atlar)
drop trigger if exists sales_ref_check on public.sales;
create trigger sales_ref_check before insert or update on public.sales
  for each row execute function public.on_muhasebe_ref_check();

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
-- Peşin satış faturası (fatura başına tek satır)
select s.tenant_id, s.kasa_banka_id, s.date, 'Satış (peşin)', s.sale_group_id,
       coalesce(max(nullif(btrim(s.invoice_no), '')), upper(left(s.sale_group_id::text, 8))),
       'Peşin satış (' || case coalesce(s.payment_method, 'nakit') when 'nakit' then 'Nakit' when 'banka' then 'Banka' else 'Kredi kartı' end || ')',
       sum(s.total)::numeric, 0::numeric, min(s.created_at)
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
