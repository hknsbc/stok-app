-- ============================================================================
-- TEMEL ERP: stok kartı alanları, şubeler, satış siparişi → e-fatura
-- ============================================================================
-- 1) products: stok kartı (marka, açıklama, aktif/pasif, raf/konum). barcode, category,
--    unit, min_stock, stock_no, vat_rate önceki migration'larda var.
-- 2) branches: şube adresleri. warehouses.branch_id ile depo bir şubeye bağlanabilir.
-- 3) sales: satış siparişi → e-fatura durumu (sipariş satır bazlı tutulur, sale_group_id = sipariş).
--    einvoice_status: 'yok' (sadece sipariş) | 'gonderildi' (entegratör kabul etti) | 'hata'
-- 4) einvoice_integrations: tenant'ın e-fatura entegrasyon ayarı. Anahtar şifreli saklanır ve
--    istemciye ASLA okutulmaz: RLS açık, politika yok → yalnızca service role (API route) erişir.
--
-- Nasıl çalıştırılır: Supabase Dashboard → SQL Editor → yapıştır → Run.
-- Önkoşul: 20261211_invoice_accounting.sql çalıştırılmış olmalı. Tekrar çalıştırılabilir.
-- ============================================================================

-- ── 1) products ────────────────────────────────────────────────────────────
alter table public.products add column if not exists brand text;
alter table public.products add column if not exists description text;
alter table public.products add column if not exists location text;
alter table public.products add column if not exists is_active boolean not null default true;
-- Barkod: aynı tenant'ta tekrar edemez (boş olabilir)
create unique index if not exists products_barcode_uq
  on public.products (tenant_id, lower(barcode)) where barcode is not null and barcode <> '';

-- ── 2) branches ────────────────────────────────────────────────────────────
create table if not exists public.branches (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  code text,
  address text,
  district text,
  city text,
  postal_code text,
  phone text,
  email text,
  is_main boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists branches_tenant_idx on public.branches (tenant_id);
-- Tenant başına en fazla bir merkez şube
create unique index if not exists branches_main_uq on public.branches (tenant_id) where is_main;

alter table public.branches enable row level security;
drop policy if exists "branches_tenant_all" on public.branches;
create policy "branches_tenant_all" on public.branches
  for all using (tenant_id = public.current_tenant_id())
  with check (tenant_id = public.current_tenant_id());

alter table public.warehouses add column if not exists branch_id uuid references public.branches(id) on delete set null;

-- ── 3) sales: e-fatura alanları ────────────────────────────────────────────
alter table public.sales add column if not exists einvoice_status text not null default 'yok';
alter table public.sales add column if not exists einvoice_uuid text;
alter table public.sales add column if not exists einvoice_no text;
alter table public.sales add column if not exists einvoice_at timestamptz;
alter table public.sales add column if not exists einvoice_error text;
alter table public.sales drop constraint if exists sales_einvoice_status_check;
alter table public.sales add constraint sales_einvoice_status_check
  check (einvoice_status in ('yok', 'gonderildi', 'hata'));

-- ── 4) einvoice_integrations ───────────────────────────────────────────────
create table if not exists public.einvoice_integrations (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  provider text not null default 'genel',
  endpoint_url text not null,
  api_key_enc text not null,
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.einvoice_integrations enable row level security;
revoke all on public.einvoice_integrations from anon, authenticated;

notify pgrst, 'reload schema';
