-- ============================================================================
-- ÖN MUHASEBE BAKİYE + RLS DOĞRULAMA TESTİ (Supabase SQL Editor'de çalıştırın)
-- ============================================================================
-- Önkoşul: 20261207_on_muhasebe.sql çalıştırılmış olmalı.
-- Tüm değişiklikler en sonda ROLLBACK edilir; veri kalmaz.
-- Çalıştırmadan önce iki UUID'yi gerçek (test) kullanıcı id'leriyle değiştirin:
--   user_a = bir tenant'ın kullanıcısı, user_b = BAŞKA bir tenant'ın kullanıcısı.
-- Başarısız kontrolde "TEST BAŞARISIZ: ..." hatası fırlatılır; her şey geçerse
-- en sonda "TÜM ÖN MUHASEBE TESTLERİ GEÇTİ" notu görünür.
--
-- Senaryo (beklenen sonuçlar):
--   Müşteri : veresiye satış 1000 + peşin satış 300 + kısmi tahsilat 400
--             → borç 1300, alacak 700 (300 peşin + 400), bakiye +600 Borçlu
--   Tedarikçi: alış 2000 + cariye bağlı gider 500, ödeme 750
--             → borç 750, alacak 2500, bakiye −1750 Alacaklı
--   Kasa    : açılış 1000 + tahsilat 400 − ödeme 750 − gider 200 = 450
-- ============================================================================
begin;

do $$
declare
  user_a uuid := '00000000-0000-0000-0000-00000000000a';  -- DEĞİŞTİR
  user_b uuid := '00000000-0000-0000-0000-00000000000b';  -- DEĞİŞTİR
  tenant_a uuid;
  tenant_b uuid;
  wh uuid;
  prod uuid;
  musteri uuid;
  tedarikci uuid;
  kasa uuid;
  kat uuid;
  tah_id uuid;
  cek_id uuid;
  v numeric;
  v2 numeric;
  n integer;
  d text;
  grp_nakit uuid;
begin
  select tenant_id into tenant_a from profiles where id = user_a;
  select tenant_id into tenant_b from profiles where id = user_b;
  if tenant_a is null or tenant_b is null or tenant_a = tenant_b then
    raise exception 'TEST BAŞARISIZ: user_a ve user_b farklı tenantlara ait gerçek kullanıcılar olmalı';
  end if;

  -- A kullanıcısı gibi davran (RLS devrede)
  perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- ── Hazırlık ───────────────────────────────────────────────────────────
  insert into warehouses (tenant_id, name) values (tenant_a, 'TEST-DEPO') returning id into wh;
  insert into products (tenant_id, name, price, selling_price, stock)
    values (tenant_a, 'TEST-URUN', 5, 100, 0) returning id into prod;
  perform record_purchase(wh, prod, 100, 5);  -- tedarikçisiz giriş: stok 100

  insert into customers (tenant_id, name, type) values (tenant_a, 'TEST-MUSTERI', 'musteri') returning id into musteri;
  insert into customers (tenant_id, name, type) values (tenant_a, 'TEST-TEDARIKCI', 'tedarikci') returning id into tedarikci;
  insert into kasa_banka_hesaplari (tenant_id, ad, tur, acilis_bakiyesi) values (tenant_a, 'TEST-KASA', 'kasa', 1000) returning id into kasa;

  select id into kat from gider_kategorileri where tenant_id = tenant_a and deleted_at is null order by ad limit 1;
  if kat is null then raise exception 'TEST BAŞARISIZ: varsayılan gider kategorileri yüklenmemiş'; end if;
  select count(*) into n from gider_kategorileri where tenant_id = tenant_a and deleted_at is null;
  if n < 13 then raise exception 'TEST BAŞARISIZ: en az 13 varsayılan kategori beklenirdi, %', n; end if;

  -- ── Senaryo ────────────────────────────────────────────────────────────
  -- Veresiye satış 1000 (10 × 100) → müşteri BORÇ
  perform record_sale(wh, 'veresiye',
    json_build_array(json_build_object('product_id', prod, 'quantity', 10, 'price', 100, 'cost', 5))::jsonb, musteri);
  -- Peşin (nakit) satış 300 → borç + otomatik peşin tahsilat (net 0)
  grp_nakit := record_sale(wh, 'nakit',
    json_build_array(json_build_object('product_id', prod, 'quantity', 3, 'price', 100, 'cost', 5))::jsonb, musteri);
  -- Kısmi tahsilat 400 → müşteri ALACAK
  insert into tahsilatlar (tenant_id, cari_id, tarih, tutar, odeme_yontemi, kasa_banka_id)
    values (tenant_a, musteri, current_date, 400, 'nakit', kasa) returning id into tah_id;
  -- Tedarikçiden alış 2000 → tedarikçi ALACAK
  perform record_purchase(wh, prod, 20, 100, tedarikci);
  -- Tedarikçiye ödeme 750 → tedarikçi BORÇ
  insert into odemeler (tenant_id, cari_id, tarih, tutar, odeme_yontemi, kasa_banka_id)
    values (tenant_a, tedarikci, current_date, 750, 'nakit', kasa);
  -- Cariye bağlı gider 500 → tedarikçi ALACAK (kasaya dokunmaz)
  insert into giderler (tenant_id, tarih, kategori_id, tutar, cari_id) values (tenant_a, current_date, kat, 500, tedarikci);
  -- Kasadan ödenen gider 200 → kasa ÇIKIŞ (KDV %20 dahil → 33.33)
  insert into giderler (tenant_id, tarih, kategori_id, tutar, kdv_orani, odeme_yontemi, kasa_banka_id)
    values (tenant_a, current_date, kat, 200, 20, 'nakit', kasa);

  -- ── 1) Cari bakiyeleri ─────────────────────────────────────────────────
  select toplam_borc into v from cari_bakiyeleri where cari_id = musteri;
  if v <> 1300 then raise exception 'TEST BAŞARISIZ: müşteri toplam borç 1300 olmalı, %', v; end if;
  select toplam_alacak into v from cari_bakiyeleri where cari_id = musteri;
  if v <> 700 then raise exception 'TEST BAŞARISIZ: müşteri toplam alacak 700 olmalı, %', v; end if;
  select bakiye into v from cari_bakiyeleri where cari_id = musteri;
  if v <> 600 then raise exception 'TEST BAŞARISIZ: müşteri bakiye +600 olmalı, %', v; end if;
  select durum into d from cari_bakiyeleri where cari_id = musteri;
  if d <> 'Borçlu' then raise exception 'TEST BAŞARISIZ: müşteri durumu Borçlu olmalı, %', d; end if;

  select toplam_borc into v from cari_bakiyeleri where cari_id = tedarikci;
  if v <> 750 then raise exception 'TEST BAŞARISIZ: tedarikçi toplam borç 750 olmalı, %', v; end if;
  select toplam_alacak into v from cari_bakiyeleri where cari_id = tedarikci;
  if v <> 2500 then raise exception 'TEST BAŞARISIZ: tedarikçi toplam alacak 2500 olmalı, %', v; end if;
  select bakiye into v from cari_bakiyeleri where cari_id = tedarikci;
  if v <> -1750 then raise exception 'TEST BAŞARISIZ: tedarikçi bakiye −1750 olmalı, %', v; end if;
  select durum into d from cari_bakiyeleri where cari_id = tedarikci;
  if d <> 'Alacaklı' then raise exception 'TEST BAŞARISIZ: tedarikçi durumu Alacaklı olmalı, %', d; end if;

  -- Çok kalemli/çok satırlı satış tek satır olarak görünür (grup başına bir borç satırı)
  select count(*) into n from cari_hareketler where cari_id = musteri and islem_turu = 'Satış';
  if n <> 2 then raise exception 'TEST BAŞARISIZ: müşteride 2 satış satırı beklenirdi, %', n; end if;

  -- ── 2) Kasa bakiyesi ───────────────────────────────────────────────────
  select bakiye into v from kasa_bakiyeleri where kasa_banka_id = kasa;
  if v <> 450 then raise exception 'TEST BAŞARISIZ: kasa bakiyesi 450 olmalı, %', v; end if;

  -- KDV hesabı
  select kdv_tutari into v from giderler where tenant_id = tenant_a and tutar = 200 and kdv_orani = 20;
  if v <> 33.33 then raise exception 'TEST BAŞARISIZ: 200 TL %%20 KDV dahil için KDV 33.33 olmalı, %', v; end if;

  -- ── 3) Ekstre: devir + hareketler = dönem sonu ─────────────────────────
  -- Yarından başlayan dönem: yalnız "Devir" satırı, bakiye +600
  select count(*) into n from cari_ekstre(musteri, current_date + 1, current_date + 30);
  if n <> 1 then raise exception 'TEST BAŞARISIZ: gelecek dönem ekstresinde yalnız Devir satırı olmalı, %', n; end if;
  select bakiye into v from cari_ekstre(musteri, current_date + 1, current_date + 30);
  if v <> 600 then raise exception 'TEST BAŞARISIZ: Devir bakiyesi 600 olmalı, %', v; end if;
  -- Bugünü kapsayan dönem: Devir (0) + 5 hareket (2 satış, 1 peşin tahsilat, 1 tahsilat → 4), son bakiye 600
  select count(*) into n from cari_ekstre(musteri, current_date, current_date);
  if n <> 5 then raise exception 'TEST BAŞARISIZ: ekstrede Devir + 4 hareket beklenirdi, %', n; end if;
  select bakiye into v from cari_ekstre(musteri, current_date, current_date) order by sira desc limit 1;
  if v <> 600 then raise exception 'TEST BAŞARISIZ: ekstre dönem sonu bakiyesi 600 olmalı, %', v; end if;
  -- Ekstre yürüyen bakiyesi, hareket listesindeki yürüyen bakiye ile aynı
  select bakiye into v2 from cari_hareketler_bakiyeli where cari_id = musteri order by tarih desc, olusturma desc, kaynak_id desc, sira_no desc limit 1;
  if v2 <> 600 then raise exception 'TEST BAŞARISIZ: yürüyen bakiye son satırı 600 olmalı, %', v2; end if;
  -- Tedarikçi ekstresi (negatif = Alacaklı)
  select bakiye into v from cari_ekstre(tedarikci, current_date, current_date) order by sira desc limit 1;
  if v <> -1750 then raise exception 'TEST BAŞARISIZ: tedarikçi ekstre bakiyesi −1750 olmalı, %', v; end if;

  -- ── 4) Eski satırlar (payment_method boş) peşin sayılır ────────────────
  update sales set payment_method = null where sale_group_id = grp_nakit;
  select bakiye into v from cari_bakiyeleri where cari_id = musteri;
  if v <> 600 then raise exception 'TEST BAŞARISIZ: ödeme yöntemi boş satış peşin sayılmalı, bakiye %', v; end if;
  update sales set payment_method = 'nakit' where sale_group_id = grp_nakit;

  -- ── 5) Soft delete: kayıt bakiyeden düşer, silme (DELETE) yasak ─────────
  update tahsilatlar set deleted_at = now() where id = tah_id;
  select bakiye into v from cari_bakiyeleri where cari_id = musteri;
  if v <> 1000 then raise exception 'TEST BAŞARISIZ: silinen tahsilat sonrası bakiye 1000 olmalı, %', v; end if;
  select bakiye into v from kasa_bakiyeleri where kasa_banka_id = kasa;
  if v <> 50 then raise exception 'TEST BAŞARISIZ: silinen tahsilat sonrası kasa 50 olmalı, %', v; end if;
  begin
    delete from tahsilatlar where id = tah_id;
    raise exception 'TEST BAŞARISIZ: istemci DELETE yapabildi';
  exception when insufficient_privilege then null;
  end;

  -- ── 6) Çek/senet: cariye hemen yansır, kasaya tahsil edilince ───────────
  insert into tahsilatlar (tenant_id, cari_id, tarih, tutar, odeme_yontemi, kasa_banka_id, vade_tarihi, cek_durumu)
    values (tenant_a, musteri, current_date, 250, 'cek', kasa, current_date + 30, 'portfoyde') returning id into cek_id;
  select bakiye into v from cari_bakiyeleri where cari_id = musteri;
  if v <> 750 then raise exception 'TEST BAŞARISIZ: portföydeki çek cariye yansımalı (750), %', v; end if;
  select bakiye into v from kasa_bakiyeleri where kasa_banka_id = kasa;
  if v <> 50 then raise exception 'TEST BAŞARISIZ: portföydeki çek kasaya girmemeli (50), %', v; end if;
  update tahsilatlar set cek_durumu = 'tahsil_edildi' where id = cek_id;
  select bakiye into v from kasa_bakiyeleri where kasa_banka_id = kasa;
  if v <> 300 then raise exception 'TEST BAŞARISIZ: tahsil edilen çek kasaya girmeli (300), %', v; end if;
  update tahsilatlar set cek_durumu = 'karsiliksiz' where id = cek_id;
  select bakiye into v from cari_bakiyeleri where cari_id = musteri;
  if v <> 1000 then raise exception 'TEST BAŞARISIZ: karşılıksız çek cariden düşmeli (1000), %', v; end if;
  select bakiye into v from kasa_bakiyeleri where kasa_banka_id = kasa;
  if v <> 50 then raise exception 'TEST BAŞARISIZ: karşılıksız çek kasadan düşmeli (50), %', v; end if;

  -- ── 7) Kısıtlar ────────────────────────────────────────────────────────
  begin
    insert into tahsilatlar (tenant_id, cari_id, tarih, tutar, odeme_yontemi, kasa_banka_id) values (tenant_a, musteri, current_date, 0, 'nakit', kasa);
    raise exception 'TEST BAŞARISIZ: sıfır tutar kabul edildi';
  exception when check_violation then null;
  end;
  begin
    insert into odemeler (tenant_id, cari_id, tarih, tutar, odeme_yontemi, kasa_banka_id) values (tenant_a, tedarikci, current_date, -5, 'nakit', kasa);
    raise exception 'TEST BAŞARISIZ: negatif tutar kabul edildi';
  exception when check_violation then null;
  end;
  begin
    insert into tahsilatlar (tenant_id, cari_id, tarih, tutar, odeme_yontemi, kasa_banka_id) values (tenant_a, musteri, null, 10, 'nakit', kasa);
    raise exception 'TEST BAŞARISIZ: tarihsiz kayıt kabul edildi';
  exception when not_null_violation then null;
  end;
  begin
    insert into tahsilatlar (tenant_id, cari_id, tarih, tutar, odeme_yontemi) values (tenant_a, musteri, current_date, 10, 'cek');
    raise exception 'TEST BAŞARISIZ: vadesiz çek kabul edildi';
  exception when check_violation then null;
  end;
  begin
    insert into giderler (tenant_id, tarih, tutar, cari_id, kasa_banka_id) values (tenant_a, current_date, 10, tedarikci, kasa);
    raise exception 'TEST BAŞARISIZ: cariye bağlı gider + kasa kabul edildi';
  exception when check_violation then null;
  end;
  begin
    perform record_sale(wh, 'veresiye',
      json_build_array(json_build_object('product_id', prod, 'quantity', 1, 'price', 10))::jsonb);
    raise exception 'TEST BAŞARISIZ: carisiz veresiye satış kabul edildi';
  exception when others then
    if sqlerrm like 'TEST BAŞARISIZ%' then raise; end if;
  end;

  -- ── 8) Tenant izolasyonu (B kullanıcısı) ───────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
  select count(*) into n from cari_bakiyeleri where cari_id in (musteri, tedarikci);
  if n <> 0 then raise exception 'TEST BAŞARISIZ: B kullanıcısı A tenant carilerini görüyor'; end if;
  select count(*) into n from cari_hareketler where cari_id in (musteri, tedarikci);
  if n <> 0 then raise exception 'TEST BAŞARISIZ: B kullanıcısı A tenant hareketlerini görüyor'; end if;
  select count(*) into n from kasa_bakiyeleri where kasa_banka_id = kasa;
  if n <> 0 then raise exception 'TEST BAŞARISIZ: B kullanıcısı A kasasını görüyor'; end if;
  select count(*) into n from tahsilatlar where tenant_id = tenant_a;
  if n <> 0 then raise exception 'TEST BAŞARISIZ: B kullanıcısı A tahsilatlarını görüyor'; end if;
  begin
    insert into tahsilatlar (tenant_id, cari_id, tarih, tutar, odeme_yontemi, kasa_banka_id) values (tenant_a, musteri, current_date, 10, 'nakit', kasa);
    raise exception 'TEST BAŞARISIZ: B kullanıcısı A tenant''ına kayıt yazabildi';
  exception when others then
    if sqlerrm like 'TEST BAŞARISIZ%' then raise; end if;
  end;
  -- B kendi tenant'ına ama A'nın carisine bağlı kayıt yazamaz (referans koruması)
  begin
    insert into tahsilatlar (tenant_id, cari_id, tarih, tutar, odeme_yontemi, kasa_banka_id) values (tenant_b, musteri, current_date, 10, 'nakit', kasa);
    raise exception 'TEST BAŞARISIZ: B kullanıcısı A carisine kayıt bağlayabildi';
  exception when others then
    if sqlerrm like 'TEST BAŞARISIZ%' then raise; end if;
  end;
  select count(*) into n from cari_ekstre(musteri, current_date, current_date);
  if n <> 1 then raise exception 'TEST BAŞARISIZ: B kullanıcısı A carisinin ekstresini görebiliyor (% satır)', n; end if;

  raise notice 'TÜM ÖN MUHASEBE TESTLERİ GEÇTİ';
end $$;

rollback;
