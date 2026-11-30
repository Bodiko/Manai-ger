-- =====================================================================
--  «Манай гэр» — 08_week3_storage_search.sql
--  3-р долоо хоног · Гишүүн 2:
--    1) Supabase Storage — гишүүний зураг, ажлын баталгааны зураг
--    2) Хайлт ба шүүлтүүрийн query-нүүд
--
--  01–07-ийн дараа ажиллуулна. Дахин ажиллуулахад алдаа гарахгүй.
--  Хандалтын эрхийг 03_rls.sql-ийн private.* функцуудаар шалгана.
-- =====================================================================

create extension if not exists pg_trgm with schema extensions;

-- ---------------------------------------------------------------------
-- 1. Шинэ баганууд — файлын зам (файл өөрөө Storage-д)
--    profiles-д зөвхөн (name, hue)-г шууд засах эрхтэй хэвээр (03_rls.sql),
--    тиймээс эдгээрийг доорх RPC-ээр л бичнэ.
-- ---------------------------------------------------------------------
alter table public.profiles   add column if not exists avatar_path text;
alter table public.chore_done add column if not exists photo_path  text;

comment on column public.profiles.avatar_path  is 'avatars bucket доторх зам: {family_id}/{user_id}/{uuid}.jpg';
comment on column public.chore_done.photo_path is 'chore-photos bucket доторх зам: {family_id}/{chore_id}/{date}_{uuid}.jpg';

-- ---------------------------------------------------------------------
-- 2. Bucket-ууд (private — зөвхөн signed URL-аар харна)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('avatars',      'avatars',      false, 2097152, array['image/jpeg', 'image/png', 'image/webp']),  -- 2 MB
  ('chore-photos', 'chore-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])   -- 5 MB
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------
-- 3. Storage RLS (storage.objects)
--    Замын эхний хавтас = family_id → гэр бүл бүр зөвхөн өөрийнхөө файлыг харна (Дүрэм 5).
--    Админ family_id-гүй тул эдгээр bucket-ийг ашиглахгүй (Дүрэм 7).
-- ---------------------------------------------------------------------
drop policy if exists avatars_select       on storage.objects;
drop policy if exists avatars_insert       on storage.objects;
drop policy if exists avatars_update       on storage.objects;
drop policy if exists avatars_delete       on storage.objects;
drop policy if exists chore_photos_select  on storage.objects;
drop policy if exists chore_photos_insert  on storage.objects;
drop policy if exists chore_photos_delete  on storage.objects;

-- avatars: гэр бүлийнхэн харна
create policy avatars_select on storage.objects for select to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select private.my_family_id())::text
  );

-- avatars: зөвхөн өөрийн хавтаст нэмнэ
create policy avatars_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select private.my_family_id())::text
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );

-- avatars: зөвхөн өөрийнхийг засна
create policy avatars_update on storage.objects for update to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select private.my_family_id())::text
    and (storage.foldername(name))[2] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select private.my_family_id())::text
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );

-- avatars: зөвхөн өөрийнхийг устгана
create policy avatars_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select private.my_family_id())::text
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );

-- chore-photos: гэр бүлийнхэн харна
create policy chore_photos_select on storage.objects for select to authenticated
  using (
    bucket_id = 'chore-photos'
    and (storage.foldername(name))[1] = (select private.my_family_id())::text
  );

-- chore-photos: өөрийн гэр бүлийн ажилд нэмнэ
create policy chore_photos_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'chore-photos'
    and (storage.foldername(name))[1] = (select private.my_family_id())::text
    and exists (
      select 1 from public.chores c
       where c.id::text   = (storage.foldername(name))[2]
         and c.family_id  = (select private.my_family_id())
    )
  );

-- chore-photos: оруулсан хүн эсвэл эцэг эх устгана
create policy chore_photos_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'chore-photos'
    and (storage.foldername(name))[1] = (select private.my_family_id())::text
    and (owner_id = (select auth.uid())::text or (select private.is_parent()))
  );

-- ---------------------------------------------------------------------
-- 4. Замыг хүснэгтэд бичих RPC
--    Хуучин замыг буцаана → frontend хуучин файлыг Storage-оос устгана.
--    SECURITY DEFINER: profiles.avatar_path, chore_done.photo_path-д
--    хэрэглэгч шууд UPDATE хийх эрхгүй тул зөвхөн энэ функцээр бичнэ.
-- ---------------------------------------------------------------------

-- 4.1 set_my_avatar(path) — өөрийн зураг солих / устгах (null)
create or replace function public.set_my_avatar(p_path text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_family bigint := private.my_family_id();
  v_old    text;
begin
  if auth.uid() is null or v_family is null then
    raise exception using errcode = '42501', message = 'Зөвхөн гэр бүлийн гишүүн зураг оруулна';
  end if;
  if p_path is not null and (split_part(p_path, '/', 1) <> v_family::text
                          or split_part(p_path, '/', 2) <> auth.uid()::text) then
    raise exception using errcode = '22023', message = 'Файлын зам буруу байна';
  end if;

  select avatar_path into v_old from public.profiles where id = auth.uid();
  update public.profiles set avatar_path = p_path where id = auth.uid();
  return v_old;
end;
$$;

-- 4.2 set_chore_photo(chore, date, path) — хийсэн ажилд зураг хавсаргах / устгах (null)
--     Ажлыг хийсэн хүн эсвэл эцэг эх. Эхлээд toggle_chore_done-оор «хийсэн» болгосон байна.
create or replace function public.set_chore_photo(p_chore_id bigint, p_date date, p_path text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_family  bigint := private.my_family_id();
  v_done_by uuid;
  v_old     text;
begin
  if auth.uid() is null or v_family is null then
    raise exception using errcode = '42501', message = 'Зөвхөн гэр бүлийн гишүүн зураг оруулна';
  end if;
  if not private.chore_in_my_family(p_chore_id) then
    raise exception using errcode = 'P0002', message = 'Ажил олдсонгүй';
  end if;

  select d.done_by, d.photo_path into v_done_by, v_old
    from public.chore_done d
   where d.chore_id = p_chore_id and d.done_date = p_date;
  if not found then
    raise exception using errcode = 'P0002', message = 'Эхлээд ажлыг «хийсэн» гэж тэмдэглэнэ үү';
  end if;
  if v_done_by is distinct from auth.uid() and not private.is_parent() then
    raise exception using errcode = '42501', message = 'Зөвхөн хийсэн хүн эсвэл эцэг эх зураг хавсаргана';
  end if;
  if p_path is not null and (split_part(p_path, '/', 1) <> v_family::text
                          or split_part(p_path, '/', 2) <> p_chore_id::text) then
    raise exception using errcode = '22023', message = 'Файлын зам буруу байна';
  end if;

  update public.chore_done set photo_path = p_path
   where chore_id = p_chore_id and done_date = p_date;
  return v_old;
end;
$$;

revoke all on function public.set_my_avatar(text)                    from public, anon;
revoke all on function public.set_chore_photo(bigint, date, text)    from public, anon;
grant execute on function public.set_my_avatar(text)                 to authenticated;
grant execute on function public.set_chore_photo(bigint, date, text) to authenticated;

-- ---------------------------------------------------------------------
-- 5. Хайлтын index-үүд (ilike '%...%' хурдан ажиллана)
-- ---------------------------------------------------------------------
create index if not exists chores_title_trgm  on public.chores   using gin (title extensions.gin_trgm_ops);
create index if not exists shopping_text_trgm on public.shopping using gin (text  extensions.gin_trgm_ops);
create index if not exists profiles_name_trgm on public.profiles using gin (name  extensions.gin_trgm_ops);

-- ---------------------------------------------------------------------
-- 6. Хайлт ба шүүлтүүрийн функцууд
--    SECURITY INVOKER → 03_rls.sql бүрэн үйлчилнэ (өөр гэрийн мөр гарахгүй).
--    Параметр бүр заавал биш: null бол тэр шүүлтүүрийг алгасна.
-- ---------------------------------------------------------------------

-- LIKE-ийн тусгай тэмдэгт (\ % _) escape хийж '%...%' болгоно
create or replace function private.like_pattern(p_q text)
returns text
language sql immutable set search_path = '' as $$
  select '%' || replace(replace(replace(trim(p_q), '\', '\\'), '%', '\%'), '_', '\_') || '%';
$$;
revoke all on function private.like_pattern(text) from public, anon;
grant execute on function private.like_pattern(text) to authenticated;

-- 6.1 search_chores — «Гэрийн ажил» хуудасны хайлт, шүүлтүүр
--   p_q         : нэрээр хайх
--   p_member_id : хэнд оноосон
--   p_mode      : 'daily' | 'weekly' | 'once'
--   p_date      : тухайн өдөр хийх ажлууд (null бол бүх ажил)
--   p_status    : 'all' | 'done' | 'todo'  (p_date-тэй үед)
drop function if exists public.search_chores(text, uuid, text, date, text, int, int);
create function public.search_chores(
  p_q         text default null,
  p_member_id uuid default null,
  p_mode      text default null,
  p_date      date default null,
  p_status    text default 'all',
  p_limit     int  default 50,
  p_offset    int  default 0
)
returns table (
  chore_id bigint, title text, mode text, once_date date, weekdays smallint[],
  member_id uuid, member_name text, member_hue smallint, created_by uuid,
  done boolean, done_by uuid, done_by_name text, photo_path text
)
language sql stable set search_path = '' as $$
  select c.id, c.title, c.mode, c.once_date,
         coalesce((select array_agg(cd.weekday order by cd.weekday)
                     from public.chore_days cd where cd.chore_id = c.id), '{}'),
         c.member_id, m.name, m.hue, c.created_by,
         d.chore_id is not null, d.done_by, db.name, d.photo_path
    from public.chores c
    left join public.profiles   m  on m.id = c.member_id
    left join public.chore_done d  on p_date is not null and d.chore_id = c.id and d.done_date = p_date
    left join public.profiles   db on db.id = d.done_by
   where c.family_id = (select private.my_family_id())
     and (coalesce(trim(p_q), '') = '' or c.title ilike private.like_pattern(p_q))
     and (p_member_id is null or c.member_id = p_member_id)
     and (p_mode is null or c.mode = p_mode)
     and (p_date is null
          or c.mode = 'daily'
          or (c.mode = 'once'   and c.once_date = p_date)
          or (c.mode = 'weekly' and exists (
                select 1 from public.chore_days cd
                 where cd.chore_id = c.id
                   and cd.weekday = extract(isodow from p_date)::smallint)))
     and (p_date is null or coalesce(p_status, 'all') = 'all'
          or (p_status = 'done' and d.chore_id is not null)
          or (p_status = 'todo' and d.chore_id is null))
   order by d.chore_id is not null, m.name nulls last, c.title, c.id
   limit  least(greatest(coalesce(p_limit, 50), 1), 200)
   offset greatest(coalesce(p_offset, 0), 0);
$$;

-- 6.2 search_shopping — «Дэлгүүр» хуудасны хайлт, шүүлтүүр
--   p_status : 'all' | 'pending' (аваагүй) | 'got' (авсан)
drop function if exists public.search_shopping(text, text, uuid, int, int);
create function public.search_shopping(
  p_q          text default null,
  p_status     text default 'all',
  p_ordered_by uuid default null,
  p_limit      int  default 50,
  p_offset     int  default 0
)
returns table (
  id bigint, text text, qty text,
  ordered_by uuid, ordered_by_name text,
  got boolean, got_by uuid, got_by_name text, got_at timestamptz, created_at timestamptz
)
language sql stable set search_path = '' as $$
  select s.id, s.text, s.qty, s.ordered_by, o.name,
         s.got, s.got_by, g.name, s.got_at, s.created_at
    from public.shopping s
    left join public.profiles o on o.id = s.ordered_by
    left join public.profiles g on g.id = s.got_by
   where s.family_id = (select private.my_family_id())
     and (coalesce(trim(p_q), '') = '' or s.text ilike private.like_pattern(p_q))
     and (p_ordered_by is null or s.ordered_by = p_ordered_by)
     and (coalesce(p_status, 'all') = 'all'
          or (p_status = 'pending' and not s.got)
          or (p_status = 'got'     and s.got))
   order by s.got, s.created_at desc, s.id desc
   limit  least(greatest(coalesce(p_limit, 50), 1), 200)
   offset greatest(coalesce(p_offset, 0), 0);
$$;

-- 6.3 search_members — гишүүн хайх
--   Гишүүн: өөрийн гэр бүл. Админ: бүх гэр бүл (03_rls.sql-ийн profiles_select),
--   p_family_id-аар нэг гэр бүлээр шүүнэ.
drop function if exists public.search_members(text, text, bigint, int, int);
create function public.search_members(
  p_q         text   default null,
  p_role      text   default null,
  p_family_id bigint default null,
  p_limit     int    default 50,
  p_offset    int    default 0
)
returns table (
  id uuid, username text, name text, role text,
  family_id bigint, family_name text, hue smallint, pin_set boolean, avatar_path text
)
language sql stable set search_path = '' as $$
  select p.id, p.username, p.name, p.role, p.family_id, f.name, p.hue, p.pin_set, p.avatar_path
    from public.profiles p
    left join public.families f on f.id = p.family_id
   where (coalesce(trim(p_q), '') = ''
          or p.name     ilike private.like_pattern(p_q)
          or p.username ilike private.like_pattern(p_q))
     and (p_role is null or p.role = p_role)
     and (p_family_id is null or p.family_id = p_family_id)
   order by f.name nulls first,
            case p.role when 'admin' then 0 when 'parent' then 1 else 2 end,
            p.name
   limit  least(greatest(coalesce(p_limit, 50), 1), 200)
   offset greatest(coalesce(p_offset, 0), 0);
$$;

revoke all on function public.search_chores(text, uuid, text, date, text, int, int) from public, anon;
revoke all on function public.search_shopping(text, text, uuid, int, int)            from public, anon;
revoke all on function public.search_members(text, text, bigint, int, int)          from public, anon;
grant execute on function public.search_chores(text, uuid, text, date, text, int, int) to authenticated;
grant execute on function public.search_shopping(text, text, uuid, int, int)            to authenticated;
grant execute on function public.search_members(text, text, bigint, int, int)          to authenticated;
