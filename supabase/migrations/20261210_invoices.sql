-- ============================================================================
-- ALIŞ / SATIŞ FATURALARI — çok kalemli fatura girişi
-- ============================================================================
-- 1) purchases: purchase_group_id (bir faturanın tüm kalemleri aynı grup) + invoice_no
--    sales:     invoice_no (grup zaten sale_group_id)
--    Mevcut alış satırları kendi başına birer "fatura" olarak kalır (her satıra
--    ayrı grup kimliği verilir).
-- 2) record_purchase_invoice(): çok kalemli alış faturasını TEK transaction'da yazar
--    (stok girişi + kalemler). SECURITY INVOKER: RLS ve tenant izolasyonu sürer.
-- 3) cari_hareketler: alışlar da fatura (grup) başına tek satır; belge no olarak
--    fatura no varsa o gösterilir. cari_bakiyeleri / ekstre hesapları değişmez.
--
-- Nasıl çalıştırılır: Supabase Dashboard → SQL Editor → yapıştır → Run.
-- Önkoşul: 20261207_on_muhasebe.sql ve 20261023_atomic_stock.sql çalıştırılmış olmalı.
-- Tekrar çalıştırılabilir (idempotent).
-- ============================================================================

-- ── 1) Kolonlar ────────────────────────────────────────────────────────────
alter table public.purchases add column if not exists purchase_group_id uuid not null default gen_random_uuid();
alter table public.purchases add column if not exists invoice_no text;
alter table public.sales add column if not exists invoice_no text;
create index if not exists purchases_group_idx on public.purchases (tenant_id, purchase_group_id);

-- ── 2) Çok kalemli alış faturası ───────────────────────────────────────────
-- p_items: [{"product_id": "...", "quantity": 5, "price": 12.5}, ...]  (price = birim alış fiyatı)
-- Dönüş: purchase_group_id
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

  -- Deadlock'u önlemek için kalemleri ürün id sırasıyla işle
  for v_item in
    select value from jsonb_array_elements(p_items) order by value->>'product_id'
  loop
    v_qty := (v_item->>'quantity')::integer;
    v_price := (v_item->>'price')::numeric;
    if v_qty is null or v_qty <= 0 then raise exception 'Geçersiz miktar'; end if;
    if v_price is null or v_price < 0 then raise exception 'Geçersiz fiyat'; end if;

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
  end loop;

  return v_group;
end;
$$;

revoke execute on function public.record_purchase_invoice(uuid, uuid, jsonb, date, text, text) from public, anon;
grant execute on function public.record_purchase_invoice(uuid, uuid, jsonb, date, text, text) to authenticated;

-- ── 3) cari_hareketler: alış faturası = tek satır; fatura no belge no olur ──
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
    sum(pu.total)::numeric as toplam,
    min(pu.created_at) as olusturma,
    max(nullif(btrim(pu.invoice_no), '')) as fatura_no,
    string_agg(coalesce(p.name, 'Ürün') || ' ×' || pu.quantity::text, ', ') as ozet
  from public.purchases pu
  left join public.products p on p.id = pu.product_id
  where pu.customer_id is not null
  group by pu.tenant_id, pu.customer_id, pu.purchase_group_id, pu.date
)
-- Satış → BORÇ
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
-- Alış faturası → ALACAK
select tenant_id, cari_id, tarih, 'Alış', 'alis', kaynak_id,
       coalesce(fatura_no, upper(left(kaynak_id::text, 8))), ozet,
       0::numeric, toplam, olusturma, 0
from alis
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

notify pgrst, 'reload schema';
