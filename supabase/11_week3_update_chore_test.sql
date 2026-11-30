-- =====================================================================
--  «Манай гэр» — 11_week3_update_chore_test.sql
--  update_chore() ба засах / устгах эрхийн шалгалт (Гишүүн 3).
--  10_week3_update_chore.sql-ийн дараа. 04_seed.sql-ийн өгөгдөл дээр. Бүгд ROLLBACK.
--  Алдаагүй дуусвал бүх шалгалт давсан. Алдаа гарвал "FAIL: ..." мөр шалтгааныг заана.
-- =====================================================================

begin;

-- =====================================================================
-- А. Ээж (эцэг эх, Батын гэр) — засах
-- =====================================================================
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000012","role":"authenticated"}', true);
set local role authenticated;

do $$
begin
  -- Өдөр бүрийнхийг гарагаар (Мя, Ба), Сараад шилжүүлнэ
  perform public.update_chore(1, '  Аяга таваг угаах ', '00000000-0000-4000-a000-000000000014', 'weekly', null, array[2,5,5]::smallint[]);
  if (select title || '|' || member_id || '|' || mode from public.chores where id = 1)
     <> 'Аяга таваг угаах|00000000-0000-4000-a000-000000000014|weekly' then
    raise exception 'FAIL: update_chore() нэр / гишүүн / давтамж'; end if;
  if (select array_agg(weekday order by weekday) from public.chore_days where chore_id = 1) <> '{2,5}'::smallint[] then
    raise exception 'FAIL: update_chore() гарагууд'; end if;

  -- Нэг удаагийн болгоход гарагууд арилж, огноо хадгалагдана
  perform public.update_chore(1, 'Аяга угаах', null, 'once', current_date + 5);
  if (select once_date from public.chores where id = 1) <> current_date + 5
     or (select member_id from public.chores where id = 1) is not null
     or exists (select 1 from public.chore_days where chore_id = 1) then
    raise exception 'FAIL: update_chore() нэг удаагийн / хэн ч хийж болно'; end if;
  raise notice 'OK: update_chore() — нэр, гишүүн, давтамж, гараг, огноо';

  -- Дүрэм 9
  begin perform public.update_chore(1, ' ', null, 'daily');
        raise exception 'FAIL: хоосон нэр';
  exception when invalid_parameter_value then null; end;
  begin perform public.update_chore(1, 'Тест', null, 'weekly');
        raise exception 'FAIL: гараггүй';
  exception when invalid_parameter_value then null; end;
  begin perform public.update_chore(1, 'Тест', null, 'once');
        raise exception 'FAIL: огноогүй';
  exception when invalid_parameter_value then null; end;
  raise notice 'OK: update_chore() — Дүрэм 9';

  -- Өөр гэрийн ажил, өөр гэрийн гишүүн
  begin perform public.update_chore(5, 'Тест', null, 'daily');
        raise exception 'FAIL: өөр гэрийн ажлыг засав';
  exception when no_data_found then null; end;
  begin perform public.update_chore(2, 'Тест', '00000000-0000-4000-a000-000000000022', 'daily');
        raise exception 'FAIL: өөр гэрийн хүүхдэд оноов';
  exception when insufficient_privilege then null; end;
  raise notice 'OK: update_chore() — зөвхөн өөрийн гэр бүл';

  -- Устгах: өөр гэрийн ажил RLS-ээр устахгүй (0 мөр)
  delete from public.chores where id = 5;
  if found then raise exception 'FAIL: өөр гэрийн ажлыг устгав'; end if;
  delete from public.chores where id = 4;
  if not found then raise exception 'FAIL: эцэг эх өөрийн гэрийн ажлыг устгаж чадсангүй'; end if;
  raise notice 'OK: устгах — зөвхөн өөрийн гэр бүлийн ажил';
end $$;

-- =====================================================================
-- Б. Түвшин (хүүхэд) — засах, устгах эрхгүй
-- =====================================================================
reset role;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000013","role":"authenticated"}', true);
set local role authenticated;

do $$
begin
  begin perform public.update_chore(2, 'Тест', null, 'daily');
        raise exception 'FAIL: хүүхэд ажил засав';
  exception when insufficient_privilege then null; end;
  delete from public.chores where id = 2;
  if found then raise exception 'FAIL: хүүхэд ажил устгав'; end if;

  -- Дэлгүүр: өөрийн захиалгаа устгана, бусдынхыг устгахгүй
  delete from public.shopping where text = 'Сүү';      -- Ээж захисан
  if found then raise exception 'FAIL: хүүхэд бусдын захиалгыг устгав'; end if;
  delete from public.shopping where text = 'Талх';     -- Түвшин захисан
  if not found then raise exception 'FAIL: өөрийн захиалгаа устгаж чадсангүй'; end if;
  raise notice 'OK: хүүхэд — ажил засах/устгахгүй, зөвхөн өөрийн захиалгаа устгана';
end $$;

rollback;
