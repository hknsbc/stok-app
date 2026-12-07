-- ============================================================================
-- CARİ — fatura bilgileri (firma adı, vergi dairesi, vergi no, fatura adresi)
-- ============================================================================
-- customers tablosuna isteğe bağlı kolonlar ekler. Mevcut kayıtlar ve RLS
-- politikaları değişmez. Tekrar çalıştırılabilir (idempotent).
--
--   company_name     → firma adı / fatura unvanı
--   tax_office       → vergi dairesi
--   tax_number       → vergi no (10 hane) veya TC kimlik no (11 hane); boş olabilir
--   billing_address  → fatura adresi
--
-- Nasıl çalıştırılır: Supabase Dashboard → SQL Editor → yapıştır → Run.
-- ============================================================================

alter table public.customers add column if not exists company_name text;
alter table public.customers add column if not exists tax_office text;
alter table public.customers add column if not exists tax_number text;
alter table public.customers add column if not exists billing_address text;

alter table public.customers drop constraint if exists customers_tax_number_check;
alter table public.customers add constraint customers_tax_number_check
  check (tax_number is null or tax_number ~ '^[0-9]{10,11}$');

-- PostgREST şema önbelleğini yenile (yeni kolonlar API'de hemen görünsün)
notify pgrst, 'reload schema';
