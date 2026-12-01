-- ============================================================================
-- ÖDEMELER (iyzico)
-- ============================================================================
-- Ödeme kayıtlarını yalnızca sunucu (service role) okur/yazar; istemci erişemez.
-- Nasıl çalıştırılır: Supabase Dashboard → SQL Editor → yapıştır → Run. (idempotent)
-- ============================================================================

create table if not exists public.payments (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants(id) on delete cascade,
  user_id           uuid not null references auth.users(id) on delete cascade,
  plan              text not null,
  amount            numeric(12,2) not null,
  currency          text not null default 'TRY',
  status            text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  conversation_id   text not null unique,
  token             text not null unique,
  iyzico_payment_id text,
  error_message     text,
  created_at        timestamptz not null default now(),
  paid_at           timestamptz
);

create index if not exists payments_tenant_idx on public.payments (tenant_id, created_at desc);

-- RLS açık, policy yok: istemci (anon/authenticated) hiçbir şeye erişemez;
-- tabloyu yalnızca service role (API route) okur/yazar.
alter table public.payments enable row level security;

revoke all on public.payments from authenticated, anon;
