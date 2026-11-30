-- =====================================================================
--  «Манай гэр» — 10_week3_update_chore.sql
--  3-р долоо хоног · Гишүүн 3: гэрийн ажил засах (UC11)
--
--  update_chore(...) — нэр, гишүүн, давтамж, огноо, гарагийг нэг дор засна.
--  chores болон chore_days хоёрыг нэг transaction-д өөрчлөх тул функц болгосон.
--  SECURITY INVOKER — 03_rls.sql-ийн chores_update / chore_days_* дүрэм үйлчилнэ.
--  08-ийн дараа ажиллуулна. Дахин ажиллуулахад алдаа гарахгүй.
-- =====================================================================

create or replace function public.update_chore(
  p_id         bigint,
  p_title      text,
  p_member_id  uuid,
  p_mode       text,
  p_once_date  date       default null,
  p_weekdays   smallint[] default null
)
returns void
language plpgsql set search_path = '' as $$
declare
  v_family bigint;
  v_role   text;
begin
  select family_id, role into v_family, v_role from public.profiles where id = auth.uid();

  -- Дүрэм 8: зөвхөн эцэг эх, зөвхөн өөрийн гэр бүлийн ажлыг
  if v_role is distinct from 'parent' then
    raise exception using errcode = '42501', message = 'Гэрийн ажлыг зөвхөн эцэг эх засна';
  end if;
  if not exists (select 1 from public.chores where id = p_id and family_id = v_family) then
    raise exception using errcode = 'P0002', message = 'Ажил олдсонгүй';
  end if;
  if p_member_id is not null and not private.in_my_family(p_member_id) then
    raise exception using errcode = '42501', message = 'Зөвхөн өөрийн гэр бүлийн гишүүнд ажил өгнө';
  end if;

  -- Дүрэм 9: add_chore-тэй ижил шалгалт
  if coalesce(trim(p_title), '') = '' then
    raise exception using errcode = '22023', message = 'Ажлын нэрийг оруулна уу';
  end if;
  if p_mode not in ('daily', 'weekly', 'once') or p_mode is null then
    raise exception using errcode = '22023', message = 'Давтамж буруу байна (daily / weekly / once)';
  end if;
  if p_mode = 'weekly' and (coalesce(cardinality(p_weekdays), 0) = 0
                            or exists (select 1 from unnest(p_weekdays) w where w not between 1 and 7)) then
    raise exception using errcode = '22023', message = 'Дор хаяж нэг гараг сонгоно уу';
  end if;
  if p_mode = 'once' and p_once_date is null then
    raise exception using errcode = '22023', message = 'Нэг удаагийн ажлын огноог сонгоно уу';
  end if;

  update public.chores
     set title     = trim(p_title),
         member_id = p_member_id,
         mode      = p_mode,
         once_date = case when p_mode = 'once' then p_once_date end
   where id = p_id;

  delete from public.chore_days where chore_id = p_id;
  if p_mode = 'weekly' then
    insert into public.chore_days (chore_id, weekday)
    select p_id, w from (select distinct unnest(p_weekdays) as w) t;
  end if;
end;
$$;

revoke all on function public.update_chore(bigint, text, uuid, text, date, smallint[]) from public, anon;
grant execute on function public.update_chore(bigint, text, uuid, text, date, smallint[]) to authenticated;
