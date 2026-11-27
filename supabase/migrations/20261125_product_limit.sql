-- ============================================================================
-- ÜRÜN LİMİTİ (stok Pro planı: 100 ürün)
-- ============================================================================
-- Uygulama ürünleri tarayıcıdan doğrudan Supabase'e yazdığı için istemci
-- kontrolü API'den atlatılabilir. Limit burada, veritabanında zorlanır.
--
-- Veritabanı hangi modda (stok/pet/vet/marine) çalıştığını bilmediği için limit
-- tenant bazında tutulur: tenant_limits'te satırı olan tenant sınırlıdır,
-- satırı olmayan (pet/vet/marine, Enterprise) sınırsızdır.
--   Enterprise'a geçirmek için: delete from tenant_limits where tenant_id = '...';
--   Limiti değiştirmek için:    update tenant_limits set max_products = 250 where tenant_id = '...';
--
-- tenant_limits'e client yazamaz (yalnızca select policy'si var); kayıt API'si
-- ve admin işlemleri service role ile yazar. Service role (auth.uid() boş)
-- ürün eklerken limite takılmaz: yedekten geri yükleme bölünmesin.
--
-- Nasıl çalıştırılır: Supabase Dashboard → SQL Editor → yapıştır → Run.
-- Script tekrar çalıştırılabilir (idempotent).
-- ============================================================================

create table if not exists public.tenant_limits (
  tenant_id    uuid primary key references public.tenants(id) on delete cascade,
  max_products integer not null check (max_products > 0)
);

alter table public.tenant_limits enable row level security;

drop policy if exists "tenant_limits_select_own" on public.tenant_limits;
create policy "tenant_limits_select_own" on public.tenant_limits
  for select using (tenant_id = public.current_tenant_id());

revoke insert, update, delete on public.tenant_limits from authenticated, anon;

create or replace function public.enforce_product_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_max integer;
  v_count bigint;
begin
  -- Service role (kayıt, geri yükleme, admin) limite takılmaz.
  if auth.uid() is null then
    return new;
  end if;

  select max_products into v_max from public.tenant_limits where tenant_id = new.tenant_id;
  if v_max is null then
    return new;
  end if;

  -- Aynı tenant'ın eşzamanlı eklemeleri sıraya girsin (limit aşılmasın).
  perform pg_advisory_xact_lock(hashtext('product_limit:' || new.tenant_id::text));

  select count(*) into v_count from public.products where tenant_id = new.tenant_id;
  if v_count >= v_max then
    raise exception 'Pro planda en fazla % ürün eklenebilir. Daha fazlası için Enterprise plana geçin.', v_max
      using errcode = 'P0001';
  end if;

  return new;
end $$;

drop trigger if exists products_enforce_limit on public.products;
create trigger products_enforce_limit
  before insert on public.products
  for each row execute function public.enforce_product_limit();

-- MEVCUT STOK MÜŞTERİLERİ: tenant'ın hangi modda olduğu veritabanında yok, bu
-- yüzden otomatik doldurulmaz (pet/vet/marine müşterisi yanlışlıkla
-- sınırlanmasın). Sınırlanacak stok tenant'larını elle ekleyin:
--   insert into public.tenant_limits (tenant_id, max_products)
--   select id, 100 from public.tenants where id in ('...', '...')
--   on conflict (tenant_id) do nothing;
