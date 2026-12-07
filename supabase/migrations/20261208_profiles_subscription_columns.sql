-- ============================================================================
-- PROFILES — abonelik / aktiflik kolonlarını tamamla
-- ============================================================================
-- Neden: Kod (kayıt, iyzico ödeme callback'i, giriş, Abonelik sayfası, Admin paneli)
-- profiles üzerinde şu kolonları bekliyor; canlı veritabanında bazıları yoktu ve
-- istekler 400 dönüyordu:
--   plan, subscription_status, subscription_expires_at, license_expires_at, is_active
--
-- Yalnızca EKSİK olanları ekler (add column if not exists); var olan kolon ve
-- verilere dokunmaz. Tekrar çalıştırılabilir (idempotent).
--
--   is_active               varsayılan true  → mevcut tüm kullanıcılar aktif kalır
--   subscription_expires_at boş = süresiz    → mevcut kullanıcıların erişimi değişmez
--
-- Nasıl çalıştırılır: Supabase Dashboard → SQL Editor → yapıştır → Run.
-- ============================================================================

alter table public.profiles add column if not exists plan text;
alter table public.profiles add column if not exists subscription_status text;
alter table public.profiles add column if not exists subscription_expires_at timestamptz;
alter table public.profiles add column if not exists license_expires_at timestamptz;
alter table public.profiles add column if not exists is_active boolean not null default true;

-- PostgREST şema önbelleğini yenile (yeni kolonlar API'de hemen görünsün)
notify pgrst, 'reload schema';

-- Doğrulama (ayrı çalıştırın) — 5 satır dönmeli:
--   select column_name, data_type, column_default from information_schema.columns
--   where table_schema = 'public' and table_name = 'profiles'
--     and column_name in ('plan','subscription_status','subscription_expires_at','license_expires_at','is_active')
--   order by 1;
