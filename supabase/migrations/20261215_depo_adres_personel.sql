-- ============================================================================
-- DEPO ADRESİ + PERSONEL (satış primi / hakediş)
-- ============================================================================
-- 1) warehouses: adres, ilçe, il, telefon.
-- 2) staff: personel kartı (ad, görev, telefon, prim oranı %, aktif). Prim tabanı satış tutarı KDV HARİÇ (matrah).
-- 3) sales: staff_id + commission_rate. Prim oranı sipariş anında satıra yazılır; personelin oranı sonradan
--    değişse bile geçmiş siparişlerin primi değişmez. Sipariş silinirse (iptal) prim de kendiliğinden düşer.
-- 4) Başka firmanın personeli siparişe bağlanamasın diye tetikleyici (FK kontrolü RLS'i atlar).
--
-- Nasıl çalıştırılır: Supabase Dashboard → SQL Editor → yapıştır → Run. Tekrar çalıştırılabilir.
-- Önkoşul: 20261213_erp_temel.sql
-- ============================================================================

alter table public.warehouses add column if not exists address text;
alter table public.warehouses add column if not exists district text;
alter table public.warehouses add column if not exists city text;
alter table public.warehouses add column if not exists phone text;

create table if not exists public.staff (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  title text,
  phone text,
  commission_rate numeric(5,2) not null default 0 check (commission_rate >= 0 and commission_rate <= 100),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists staff_tenant_idx on public.staff (tenant_id);

alter table public.staff enable row level security;
drop policy if exists "staff_tenant_all" on public.staff;
create policy "staff_tenant_all" on public.staff
  for all using (tenant_id = public.current_tenant_id())
  with check (tenant_id = public.current_tenant_id());

alter table public.sales add column if not exists staff_id uuid references public.staff(id) on delete set null;
alter table public.sales add column if not exists commission_rate numeric(5,2) not null default 0;
create index if not exists sales_staff_idx on public.sales (tenant_id, staff_id) where staff_id is not null;

create or replace function public.sales_staff_check()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if new.staff_id is not null
     and not exists (select 1 from staff where id = new.staff_id and tenant_id = new.tenant_id) then
    raise exception 'Personel bulunamadı';
  end if;
  return new;
end;
$$;
drop trigger if exists sales_staff_check on public.sales;
create trigger sales_staff_check before insert or update of staff_id on public.sales
  for each row execute function public.sales_staff_check();

notify pgrst, 'reload schema';
