-- ============================================================================
-- STOK BÜTÜNLÜĞÜ: toplam stok senkronu, iptal/silmede stok iadesi, manuel stok giriş/çıkış
-- ============================================================================
-- 1) products.stock (toplam) artık product_stock (depo bazlı) toplamından HER değişimde hesaplanır.
--    Önceden transfer, sayım düzeltmesi ve iptaller products.stock'a yansımıyordu; liste, kritik stok
--    uyarısı ve ana sayfa bu alanı okuduğu için sapma oluşabiliyordu. Tetikleyici adı "zz_" ile
--    başlar: varsa eski tetikleyicilerden SONRA çalışır ve mutlak toplamı yazar (çift sayım olmaz).
-- 2) cancel_sale_order / cancel_purchase_invoice: sipariş/fatura silinirken stok geri alınır.
--    E-faturası kesilmiş sipariş silinemez. Alış faturası iptalinde stok yetmiyorsa (zaten satılmış) hata verir.
-- 3) record_stock_adjustment: manuel stok giriş/çıkış (sayım fazlası/eksiği, fire, iade, diğer) — hareket kaydıyla.
--
-- Nasıl çalıştırılır: Supabase Dashboard → SQL Editor → yapıştır → Run.
-- Önkoşul: 20261023_atomic_stock.sql ve 20261213_erp_temel.sql. Tekrar çalıştırılabilir.
-- ============================================================================

-- ── 1) Toplam stok senkronu ────────────────────────────────────────────────
create or replace function public.sync_product_stock(p_product uuid)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  if p_product is null then return; end if;
  -- Depo satırı olmayan (eski/diğer panel) ürünlere dokunma
  update products p
     set stock = s.toplam
    from (select coalesce(sum(quantity), 0)::integer as toplam from product_stock where product_id = p_product) s
   where p.id = p_product
     and exists (select 1 from product_stock where product_id = p_product)
     and p.stock is distinct from s.toplam;
end;
$$;

create or replace function public.trg_sync_product_stock()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then perform public.sync_product_stock(old.product_id); end if;
  if tg_op in ('INSERT', 'UPDATE') then perform public.sync_product_stock(new.product_id); end if;
  return null;
end;
$$;

drop trigger if exists zz_sync_stock on public.product_stock;
create trigger zz_sync_stock after insert or update or delete on public.product_stock
  for each row execute function public.trg_sync_product_stock();
drop trigger if exists zz_sync_stock on public.sales;
create trigger zz_sync_stock after insert or update or delete on public.sales
  for each row execute function public.trg_sync_product_stock();
drop trigger if exists zz_sync_stock on public.purchases;
create trigger zz_sync_stock after insert or update or delete on public.purchases
  for each row execute function public.trg_sync_product_stock();

-- Mevcut sapmaları bir kez düzelt (depo satırı olan ürünlerde toplam = depo toplamı)
update public.products p
   set stock = s.toplam
  from (select product_id, sum(quantity)::integer as toplam from public.product_stock group by product_id) s
 where p.id = s.product_id and p.stock is distinct from s.toplam;

-- ── 2) Sipariş / fatura iptali: stok geri alınır ───────────────────────────
create or replace function public.cancel_sale_order(p_group uuid)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_tenant uuid := current_tenant_id();
  v_default uuid;
  r record;
begin
  if v_tenant is null then raise exception 'Tenant bulunamadı'; end if;
  if not exists (select 1 from sales where sale_group_id = p_group and tenant_id = v_tenant) then
    raise exception 'Sipariş bulunamadı';
  end if;
  if exists (select 1 from sales where sale_group_id = p_group and tenant_id = v_tenant and einvoice_status = 'gonderildi') then
    raise exception 'E-faturası kesilmiş sipariş silinemez';
  end if;
  select id into v_default from warehouses where tenant_id = v_tenant order by is_default desc, created_at limit 1;

  for r in
    select product_id, coalesce(warehouse_id, v_default) as depo, sum(quantity)::integer as adet
    from sales where sale_group_id = p_group and tenant_id = v_tenant and product_id is not null
    group by product_id, coalesce(warehouse_id, v_default)
    order by product_id
  loop
    perform apply_stock_change(v_tenant, r.product_id, r.depo, r.adet, 'satis_iptal', 'siparis_iptal');
  end loop;

  delete from sales where sale_group_id = p_group and tenant_id = v_tenant;
end;
$$;

create or replace function public.cancel_purchase_invoice(p_group uuid)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_tenant uuid := current_tenant_id();
  v_default uuid;
  r record;
begin
  if v_tenant is null then raise exception 'Tenant bulunamadı'; end if;
  if not exists (select 1 from purchases where purchase_group_id = p_group and tenant_id = v_tenant) then
    raise exception 'Fatura bulunamadı';
  end if;
  select id into v_default from warehouses where tenant_id = v_tenant order by is_default desc, created_at limit 1;

  for r in
    select product_id, coalesce(warehouse_id, v_default) as depo, sum(quantity)::integer as adet
    from purchases where purchase_group_id = p_group and tenant_id = v_tenant and product_id is not null
    group by product_id, coalesce(warehouse_id, v_default)
    order by product_id
  loop
    -- Stok yetmezse (ürün zaten satıldı) apply_stock_change "Yetersiz stok" hatası verir ve işlem geri alınır
    perform apply_stock_change(v_tenant, r.product_id, r.depo, -r.adet, 'alis_iptal', 'fatura_iptal');
  end loop;

  delete from purchases where purchase_group_id = p_group and tenant_id = v_tenant;
end;
$$;

-- ── 3) Manuel stok giriş / çıkış ───────────────────────────────────────────
-- p_quantity her zaman pozitif; yön tipten gelir.
--   giriş: sayim_fazlasi, iade_giris, diger_giris   çıkış: sayim_eksigi, fire, iade_cikis, diger_cikis
create or replace function public.record_stock_adjustment(
  p_product uuid, p_warehouse uuid, p_type text, p_quantity integer, p_note text default null
) returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_tenant uuid := current_tenant_id();
  v_sign integer;
begin
  if v_tenant is null then raise exception 'Tenant bulunamadı'; end if;
  if p_quantity is null or p_quantity <= 0 then raise exception 'Geçersiz miktar'; end if;
  v_sign := case
    when p_type in ('sayim_fazlasi', 'iade_giris', 'diger_giris') then 1
    when p_type in ('sayim_eksigi', 'fire', 'iade_cikis', 'diger_cikis') then -1
    else null end;
  if v_sign is null then raise exception 'Geçersiz hareket tipi'; end if;

  perform apply_stock_change(v_tenant, p_product, p_warehouse, v_sign * p_quantity, p_type, 'stok_fisi', nullif(btrim(p_note), ''));
end;
$$;

revoke execute on function public.cancel_sale_order(uuid) from public, anon;
revoke execute on function public.cancel_purchase_invoice(uuid) from public, anon;
revoke execute on function public.record_stock_adjustment(uuid, uuid, text, integer, text) from public, anon;
grant execute on function public.cancel_sale_order(uuid) to authenticated;
grant execute on function public.cancel_purchase_invoice(uuid) to authenticated;
grant execute on function public.record_stock_adjustment(uuid, uuid, text, integer, text) to authenticated;

notify pgrst, 'reload schema';
