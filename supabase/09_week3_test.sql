-- =====================================================================
--  «Манай гэр» — 09_week3_test.sql
--  3-р долоо хоног: Storage эрх, зураг хавсаргах, хайлт ба шүүлтүүр
--  08_week3_storage_search.sql-ийн дараа ажиллуулна. 04_seed.sql-ийн өгөгдөл дээр.
--  Бүгд ROLLBACK — өгөгдөл өөрчлөгдөхгүй.
--  Алдаагүй дуусвал бүх шалгалт давсан. Алдаа гарвал "FAIL: ..." мөр шалтгааныг заана.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- Бэлтгэл: 04_seed.sql-ийн огноонууд seed ажилласан өдрөөр хадгалагдсан.
-- Тест өдөр бүр ажиллахын тулд «өнөөдөр / маргааш» болгож тааруулна (ROLLBACK).
-- ---------------------------------------------------------------------
update public.chores set once_date = current_date + 1 where id in (3, 4);
delete from public.chore_done where chore_id in (1, 2, 3, 4);
insert into public.chore_done (chore_id, done_date, done_by)
values (1, current_date, '00000000-0000-4000-a000-000000000013');

-- =====================================================================
-- А. Түвшин (хүүхэд, Батын гэр, family_id = 1)
-- =====================================================================
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000013","role":"authenticated"}', true);
set local role authenticated;

do $$
declare
  v_today_weekly int := case when extract(isodow from current_date) in (1, 3, 5) then 1 else 0 end;
  v_old text;
begin
  -- ---------- search_chores ----------
  if (select count(*) from public.search_chores()) <> 4 then
    raise exception 'FAIL: search_chores() Батын гэрийн 4 ажил'; end if;
  if (select count(*) from public.search_chores(p_q => 'шал')) <> 2 then
    raise exception 'FAIL: search_chores(шал) — том/жижиг үсэг ялгахгүй 2 ажил'; end if;
  if (select count(*) from public.search_chores(p_q => 'угаах')) <> 3 then
    raise exception 'FAIL: search_chores(угаах) 3 ажил'; end if;
  if (select count(*) from public.search_chores(p_q => 'ор засах')) <> 0 then
    raise exception 'FAIL: Дорждын гэрийн ажил хайлтаар олдлоо'; end if;
  if (select count(*) from public.search_chores(p_member_id => '00000000-0000-4000-a000-000000000013')) <> 2 then
    raise exception 'FAIL: search_chores(гишүүн = Түвшин) 2 ажил'; end if;
  if (select count(*) from public.search_chores(p_mode => 'once')) <> 2 then
    raise exception 'FAIL: search_chores(once) 2 ажил'; end if;
  if (select count(*) from public.search_chores(p_date => current_date, p_status => 'done')) <> 1 then
    raise exception 'FAIL: search_chores(өнөөдөр, хийсэн) 1 ажил'; end if;
  if (select count(*) from public.search_chores(p_date => current_date, p_status => 'todo')) <> v_today_weekly then
    raise exception 'FAIL: search_chores(өнөөдөр, хийгээгүй) % ажил', v_today_weekly; end if;
  if (select count(*) from public.search_chores(p_date => current_date + 1, p_mode => 'once')) <> 2 then
    raise exception 'FAIL: search_chores(маргааш, once) 2 ажил'; end if;
  if (select count(*) from public.search_chores(p_limit => 1)) <> 1 then
    raise exception 'FAIL: search_chores(limit 1)'; end if;
  raise notice 'OK: search_chores() — нэр, гишүүн, давтамж, өдөр, төлөвөөр шүүнэ';

  -- ---------- search_shopping ----------
  if (select count(*) from public.search_shopping()) <> 3 then
    raise exception 'FAIL: search_shopping() 3 захиалга'; end if;
  if (select count(*) from public.search_shopping(p_status => 'pending')) <> 2 then
    raise exception 'FAIL: search_shopping(pending) 2'; end if;
  if (select got_by_name from public.search_shopping(p_status => 'got')) <> 'Аав' then
    raise exception 'FAIL: search_shopping(got) Талх — Аав авсан'; end if;
  if (select count(*) from public.search_shopping(p_q => 'СҮҮ')) <> 1 then
    raise exception 'FAIL: search_shopping(СҮҮ) 1'; end if;
  if (select count(*) from public.search_shopping(p_q => '%')) <> 0 then
    raise exception 'FAIL: search_shopping(%%) — тусгай тэмдэгт escape хийгдээгүй'; end if;
  if (select count(*) from public.search_shopping(p_q => 'алим')) <> 0 then
    raise exception 'FAIL: Дорждын гэрийн захиалга харагдлаа'; end if;
  raise notice 'OK: search_shopping() — нэр, төлөв, захиалагчаар шүүнэ';

  -- ---------- search_members ----------
  if (select count(*) from public.search_members()) <> 4 then
    raise exception 'FAIL: search_members() Батын гэрийн 4 гишүүн'; end if;
  if (select count(*) from public.search_members(p_role => 'child')) <> 2 then
    raise exception 'FAIL: search_members(child) 2'; end if;
  if (select count(*) from public.search_members(p_q => 'тэмүүлэн')) <> 0 then
    raise exception 'FAIL: өөр гэрийн гишүүн хайлтаар олдлоо'; end if;
  raise notice 'OK: search_members() — зөвхөн өөрийн гэр бүл';

  -- ---------- set_my_avatar ----------
  v_old := public.set_my_avatar('1/00000000-0000-4000-a000-000000000013/a.jpg');
  if (select avatar_path from public.profiles where id = auth.uid()) <> '1/00000000-0000-4000-a000-000000000013/a.jpg' then
    raise exception 'FAIL: set_my_avatar() замыг хадгалсангүй'; end if;
  if public.set_my_avatar('1/00000000-0000-4000-a000-000000000013/b.jpg') <> '1/00000000-0000-4000-a000-000000000013/a.jpg' then
    raise exception 'FAIL: set_my_avatar() хуучин замыг буцаасангүй'; end if;
  begin
    perform public.set_my_avatar('2/00000000-0000-4000-a000-000000000013/x.jpg');
    raise exception 'FAIL: өөр гэрийн хавтас руу зам бичигдлээ';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.set_my_avatar('1/00000000-0000-4000-a000-000000000014/x.jpg');
    raise exception 'FAIL: бусдын хавтас руу зам бичигдлээ';
  exception when sqlstate '22023' then null; end;
  raise notice 'OK: set_my_avatar() — зөвхөн өөрийн хавтас';

  -- ---------- set_chore_photo (chore 1 өнөөдөр Түвшин хийсэн) ----------
  if public.set_chore_photo(1, current_date, '1/1/x.jpg') is not null then
    raise exception 'FAIL: set_chore_photo() анх null буцаах ёстой'; end if;
  if (select photo_path from public.search_chores(p_date => current_date) where chore_id = 1) <> '1/1/x.jpg' then
    raise exception 'FAIL: search_chores() photo_path'; end if;
  begin
    perform public.set_chore_photo(1, current_date + 1, '1/1/y.jpg');
    raise exception 'FAIL: хийгээгүй ажилд зураг хавсаргалаа';
  exception when sqlstate 'P0002' then null; end;
  begin
    perform public.set_chore_photo(5, current_date, '2/5/y.jpg');
    raise exception 'FAIL: өөр гэрийн ажилд зураг хавсаргалаа';
  exception when sqlstate 'P0002' then null; end;
  begin
    perform public.set_chore_photo(1, current_date, '1/2/y.jpg');
    raise exception 'FAIL: буруу ажлын хавтас зөвшөөрөгдлөө';
  exception when sqlstate '22023' then null; end;
  raise notice 'OK: set_chore_photo() — хийсэн ажилд, зөв хавтаст';

  -- ---------- profiles-д шууд бичих эрхгүй хэвээр ----------
  begin
    update public.profiles set avatar_path = 'hack' where id = auth.uid();
    raise exception 'FAIL: profiles.avatar_path шууд засагдлаа';
  exception when insufficient_privilege then null; end;
  raise notice 'OK: avatar_path-ийг зөвхөн RPC-ээр бичнэ';
end $$;

-- ---------- Storage RLS ----------
do $$
begin
  insert into storage.objects (bucket_id, name, owner_id)
  values ('avatars', '1/00000000-0000-4000-a000-000000000013/t.jpg', auth.uid()::text);

  begin
    insert into storage.objects (bucket_id, name, owner_id)
    values ('avatars', '1/00000000-0000-4000-a000-000000000014/t.jpg', auth.uid()::text);
    raise exception 'FAIL: бусдын avatar хавтаст файл оруулав';
  exception when insufficient_privilege then null; end;

  begin
    insert into storage.objects (bucket_id, name, owner_id)
    values ('chore-photos', '2/5/t.jpg', auth.uid()::text);
    raise exception 'FAIL: өөр гэрийн ажилд файл оруулав';
  exception when insufficient_privilege then null; end;

  insert into storage.objects (bucket_id, name, owner_id)
  values ('chore-photos', '1/1/t.jpg', auth.uid()::text);

  if (select count(*) from storage.objects
       where bucket_id in ('avatars', 'chore-photos') and name like '1/%/t.jpg') <> 2 then
    raise exception 'FAIL: өөрийн оруулсан файлууд харагдах ёстой'; end if;
  raise notice 'OK: Storage — өөрийн хавтаст оруулна, бусдынх руу оруулахгүй';
end $$;

-- =====================================================================
-- Б. Сараа (хүүхэд, Батын гэр) — бусдын хийсэн ажилд зураг хавсаргахгүй
-- =====================================================================
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000014","role":"authenticated"}', true);

do $$
begin
  begin
    perform public.set_chore_photo(1, current_date, '1/1/z.jpg');
    raise exception 'FAIL: хүүхэд бусдын хийсэн ажилд зураг хавсаргав';
  exception when sqlstate '42501' then null; end;
  -- Гэр бүлийн файлыг харна
  if (select count(*) from storage.objects where name like '1/%/t.jpg') <> 2 then
    raise exception 'FAIL: гэр бүлийн файл харагдах ёстой'; end if;
  raise notice 'OK: Сараа — гэр бүлийн зургийг харна, бусдын ажилд хавсаргахгүй';
end $$;

-- =====================================================================
-- В. Ээж (эцэг эх, Батын гэр) — хүүхдийн ажлын зургийг солино
-- =====================================================================
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000012","role":"authenticated"}', true);

do $$
begin
  if public.set_chore_photo(1, current_date, '1/1/parent.jpg') <> '1/1/x.jpg' then
    raise exception 'FAIL: эцэг эх зураг солих / хуучныг буцаах'; end if;
  raise notice 'OK: эцэг эх хүүхдийн ажлын зургийг солино';
end $$;

-- =====================================================================
-- Г. Тэмүүлэн (хүүхэд, Дорждын гэр) — Батын гэрийнхийг огт харахгүй
-- =====================================================================
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000022","role":"authenticated"}', true);

do $$
begin
  if (select count(*) from public.search_chores()) <> 1 then
    raise exception 'FAIL: Дорждын гэр 1 ажил'; end if;
  if (select count(*) from public.search_shopping()) <> 1 then
    raise exception 'FAIL: Дорждын гэр 1 захиалга'; end if;
  if (select count(*) from storage.objects where name like '1/%') <> 0 then
    raise exception 'FAIL: Батын гэрийн файл харагдлаа'; end if;
  raise notice 'OK: Дорждын гэр — өөр гэрийн ажил, захиалга, файл харагдахгүй';
end $$;

-- =====================================================================
-- Д. Админ — бүх гишүүнийг хайна, зураг оруулахгүй (Дүрэм 7)
-- =====================================================================
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000001","role":"authenticated"}', true);

do $$
begin
  if (select count(*) from public.search_members()) <> 7 then
    raise exception 'FAIL: админ бүх 7 хэрэглэгчийг харах ёстой'; end if;
  if (select count(*) from public.search_members(p_family_id => 2)) <> 2 then
    raise exception 'FAIL: search_members(family_id = 2) 2'; end if;
  if (select count(*) from public.search_chores()) <> 0 then
    raise exception 'FAIL: админ гэрийн ажил харах ёсгүй'; end if;
  begin
    perform public.set_my_avatar(null);
    raise exception 'FAIL: админ avatar RPC ашиглав';
  exception when sqlstate '42501' then null; end;
  raise notice 'OK: Админ — бүх гишүүнийг хайна, гэрийн ажил / зураг ашиглахгүй';
end $$;

rollback;
