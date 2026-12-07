-- =====================================================================
--  «Манай гэр» — 13_week4_admin_test.sql
--  4-р долоо хоног: админы эрх, RLS, статистик
--  12_week4_admin.sql-ийн дараа. 04_seed.sql-ийн өгөгдөл дээр. Бүгд ROLLBACK.
--  Алдаагүй дуусвал бүх шалгалт давсан. Алдаа гарвал "FAIL: ..." мөр шалтгааныг заана.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- Бэлтгэл: seed-ийн огноог өнөөдөр рүү шилжүүлнэ (07-той ижил), Тэмүүлэнд зураг
-- ---------------------------------------------------------------------
do $$
declare
  d int := current_date - (select created_at::date from public.chores where id = 1);
begin
  update public.chores     set once_date = once_date + d where once_date is not null;
  update public.chore_done set done_date = done_date + d;
  update public.plans      set plan_date = plan_date + d;
end $$;

insert into storage.objects (bucket_id, name, owner_id)
values ('avatars', '2/00000000-0000-4000-a000-000000000022/test.jpg', '00000000-0000-4000-a000-000000000022');

-- =====================================================================
-- А. Админ — статистик
-- =====================================================================
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000001","role":"authenticated"}', true);
set local role authenticated;

do $$
declare
  o record;
begin
  select * into o from public.admin_overview();
  if (o.families, o.parents, o.children, o.admins, o.without_pin, o.chores)
     is distinct from (2, 3, 3, 1, 1, 5) then
    raise exception 'FAIL: admin_overview() гэр бүл / гишүүд / ажил: %', o; end if;
  if (o.shopping_pending, o.shopping_got) is distinct from (3, 1) then
    raise exception 'FAIL: admin_overview() захиалга: %', o; end if;
  if o.done <> 1 or o.expected < 1 or o.completion_pct not between 0 and 100 then
    raise exception 'FAIL: admin_overview() гүйцэтгэл: %', o; end if;
  raise notice 'OK: admin_overview() — нийт тойм';

  if (select count(*) from public.admin_family_stats()) <> 2 then
    raise exception 'FAIL: admin_family_stats() 2 гэр бүл'; end if;
  if (select (parents, children, without_pin, chores, done, shopping_pending)
        from public.admin_family_stats() where family_name = 'Батын гэр')
     is distinct from (2, 2, 1, 4, 1, 2) then
    raise exception 'FAIL: admin_family_stats() Батын гэр'; end if;
  if (select (parents, children, chores, done, shopping_pending)
        from public.admin_family_stats() where family_name = 'Дорждын гэр')
     is distinct from (1, 1, 1, 0, 1) then
    raise exception 'FAIL: admin_family_stats() Дорждын гэр'; end if;
  if (select last_activity from public.admin_family_stats() where family_name = 'Батын гэр') <> current_date then
    raise exception 'FAIL: admin_family_stats() сүүлийн идэвх'; end if;
  raise notice 'OK: admin_family_stats() — гэр бүл тус бүрээр';

  if (select count(*) from public.admin_daily_activity(14)) <> 14 then
    raise exception 'FAIL: admin_daily_activity(14) 14 өдөр'; end if;
  if (select done from public.admin_daily_activity(14) where day = current_date) <> 1 then
    raise exception 'FAIL: admin_daily_activity() өнөөдөр 1 хийгдсэн'; end if;
  raise notice 'OK: admin_daily_activity() — өдөр бүрийн идэвх';

  -- Дүрэм 7: админ гэр бүлийн ажил, захиалгыг шууд харахгүй (зөвхөн нийлбэр тоо)
  if (select count(*) from public.chores) <> 0 or (select count(*) from public.shopping) <> 0 then
    raise exception 'FAIL: админд гэрийн ажил / захиалга харагдлаа'; end if;
  -- Storage: гишүүдийн зургийг харна
  if (select count(*) from storage.objects where bucket_id = 'avatars') < 1 then
    raise exception 'FAIL: админ гишүүдийн зургийг харах ёстой'; end if;
  raise notice 'OK: админы RLS — нийлбэр тоо л, гишүүдийн зураг харна';
end $$;

-- =====================================================================
-- Б. Админ — гишүүн үүсгэх, үүрэг солих, PIN шинэчлэх, устгах
-- =====================================================================
do $$
declare
  v_id    uuid;
  v_paths text[];
begin
  v_id := public.admin_create_member(1, '  Test_Hvvhed ', ' Тест ', 'child');
  perform set_config('test.new_id', v_id::text, true);
  if (select (username, name, role, family_id, pin_set) from public.profiles where id = v_id)
     is distinct from ('test_hvvhed'::text, 'Тест'::text, 'child'::text, 1::bigint, false) then
    raise exception 'FAIL: admin_create_member() profiles мөр'; end if;
  if public.login_state('test_hvvhed') <> 'need_pin' then
    raise exception 'FAIL: шинэ гишүүн анх нэвтрэхдээ PIN үүсгэх ёстой'; end if;

  begin perform public.admin_create_member(1, 'BAT_EEJ', 'Давхар', 'parent');
        raise exception 'FAIL: давхардсан нэвтрэх нэр';
  exception when unique_violation then null; end;
  begin perform public.admin_create_member(1, 'ab', 'Богино', 'child');
        raise exception 'FAIL: буруу нэвтрэх нэр';
  exception when invalid_parameter_value then null; end;
  begin perform public.admin_create_member(999, 'new_user', 'Нэр', 'child');
        raise exception 'FAIL: байхгүй гэр бүл';
  exception when no_data_found then null; end;
  begin perform public.admin_create_member(1, 'new_admin', 'Нэр', 'admin');
        raise exception 'FAIL: гэр бүлд админ үүсгэв';
  exception when invalid_parameter_value then null; end;
  raise notice 'OK: admin_create_member() — үүсгэх, Дүрэм 1, 2';

  perform public.admin_set_role(v_id, 'parent');
  if (select role from public.profiles where id = v_id) <> 'parent' then
    raise exception 'FAIL: admin_set_role()'; end if;
  begin perform public.admin_set_role(auth.uid(), 'parent');
        raise exception 'FAIL: админы үүргийг өөрчлөв';
  exception when insufficient_privilege then null; end;
  raise notice 'OK: admin_set_role() — эцэг эх / хүүхэд';

  perform public.admin_reset_pin('00000000-0000-4000-a000-000000000013');
  if public.login_state('bat_tuvshin') <> 'need_pin' then
    raise exception 'FAIL: admin_reset_pin() — дараа нэвтрэхдээ PIN үүсгэх ёстой'; end if;
  begin perform public.admin_reset_pin(auth.uid());
        raise exception 'FAIL: өөрийн PIN-ийг шинэчлэв';
  exception when insufficient_privilege then null; end;
  raise notice 'OK: admin_reset_pin() — PIN арилж, шинээр үүсгэнэ';

  -- Дүрэм 15: өөрийгөө устгахгүй
  begin perform public.admin_delete_member(auth.uid());
        raise exception 'FAIL: админ өөрийгөө устгав';
  exception when insufficient_privilege then null; end;

  -- Дүрэм 16: Тэмүүлэнг устгахад хуваарь нь хамт устаж, ажил нь «хэн ч хийж болно» болно
  v_paths := public.admin_delete_member('00000000-0000-4000-a000-000000000022');
  if v_paths <> array['2/00000000-0000-4000-a000-000000000022/test.jpg'] then
    raise exception 'FAIL: admin_delete_member() зургийн зам: %', v_paths; end if;
  if exists (select 1 from public.profiles where id = '00000000-0000-4000-a000-000000000022') then
    raise exception 'FAIL: admin_delete_member() профайл үлдлээ'; end if;
  raise notice 'OK: admin_delete_member() — Дүрэм 15, 16';
end $$;

-- =====================================================================
-- В. Эцэг эх (Ээж) — админы функц дуудаж чадахгүй
-- =====================================================================
reset role;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000012","role":"authenticated"}', true);
set local role authenticated;

do $$
begin
  begin perform public.admin_overview();
        raise exception 'FAIL: эцэг эх статистик харав';
  exception when insufficient_privilege then null; end;
  begin perform public.admin_family_stats();
        raise exception 'FAIL: эцэг эх гэр бүлийн статистик харав';
  exception when insufficient_privilege then null; end;
  begin perform public.admin_create_member(1, 'hack_user', 'Hack', 'parent');
        raise exception 'FAIL: эцэг эх гишүүн үүсгэв';
  exception when insufficient_privilege then null; end;
  begin perform public.admin_reset_pin('00000000-0000-4000-a000-000000000011');
        raise exception 'FAIL: эцэг эх PIN шинэчлэв';
  exception when insufficient_privilege then null; end;
  begin perform public.admin_delete_member('00000000-0000-4000-a000-000000000011');
        raise exception 'FAIL: эцэг эх гишүүн устгав';
  exception when insufficient_privilege then null; end;
  begin perform public.admin_set_role('00000000-0000-4000-a000-000000000013', 'parent');
        raise exception 'FAIL: эцэг эх үүрэг солив';
  exception when insufficient_privilege then null; end;
  if (select count(*) from storage.objects where bucket_id = 'avatars' and name like '2/%') <> 0 then
    raise exception 'FAIL: эцэг эх өөр гэрийн зураг харав'; end if;
  raise notice 'OK: эцэг эх — админы бүх функц хаалттай';
end $$;

-- =====================================================================
-- Г. Админ — гэр бүл устгахад нэвтрэх бүртгэлүүд хамт устна
-- =====================================================================
reset role;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000001","role":"authenticated"}', true);
set local role authenticated;

do $$
begin
  delete from public.families where id = 2;
  if not found then raise exception 'FAIL: админ гэр бүл устгаж чадсангүй'; end if;
  raise notice 'OK: админ гэр бүл устгана';
end $$;

-- =====================================================================
-- Д. Өгөгдлийн сангийн түвшинд шалгах (postgres)
-- =====================================================================
reset role;

do $$
begin
  -- profiles.role ↔ app_metadata.role
  if (select raw_app_meta_data ->> 'role' from auth.users where id = current_setting('test.new_id')::uuid) <> 'parent' then
    raise exception 'FAIL: үүрэг app_metadata-д тааруулагдсангүй'; end if;
  if (select raw_app_meta_data ->> 'pin_set' from auth.users where id = '00000000-0000-4000-a000-000000000013') <> 'false' then
    raise exception 'FAIL: pin_set app_metadata-д тааруулагдсангүй'; end if;
  if not exists (select 1 from auth.identities where user_id = current_setting('test.new_id')::uuid) then
    raise exception 'FAIL: шинэ гишүүнд identity үүссэнгүй'; end if;
  -- Устгагдсан гишүүн, устгагдсан гэр бүлийн гишүүд auth-д үлдэхгүй
  if exists (select 1 from auth.users where id in ('00000000-0000-4000-a000-000000000021',
                                                   '00000000-0000-4000-a000-000000000022')) then
    raise exception 'FAIL: auth.users-д эзэнгүй бүртгэл үлдлээ'; end if;
  if exists (select 1 from public.schedule_days where member_id = '00000000-0000-4000-a000-000000000022') then
    raise exception 'FAIL: устгасан гишүүний хуваарь үлдлээ'; end if;
  raise notice 'OK: role ↔ app_metadata, identity, CASCADE устгал';
  raise notice '==== 4-Р ДОЛОО ХОНОГИЙН (ГИШҮҮН 2) БҮХ ШАЛГАЛТ АМЖИЛТТАЙ ====';
end $$;

rollback;
