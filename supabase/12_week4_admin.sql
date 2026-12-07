-- =====================================================================
--  «Манай гэр» — 12_week4_admin.sql
--  4-р долоо хоног · Гишүүн 2: role баганаар админы эрх, админд зориулсан
--  RLS дүрэм, статистикийн query-нүүд.
--
--  1) Админы үйлдлүүд (UC09, UC12, UC13 + үүрэг солих) — SECURITY DEFINER RPC.
--     Эхний мөрөнд private.is_admin() шалгана. service_role түлхүүр шаардахгүй тул
--     админ хуудас (app/admin/useAdmin.ts) шууд supabase.rpc(...)-ээр дуудна.
--  2) Админы RLS: Storage-ийн зураг харах/цэвэрлэх, гэр бүл устгахад auth
--     хэрэглэгчдийг хамт устгах, profiles.role ↔ app_metadata.role тааруулах.
--  3) Статистик: нийт тойм, гэр бүл тус бүрээр, өдөр бүрийн идэвх.
--     Админ гэр бүлийн өгөгдлийг RLS-ээр харахгүй (Дүрэм 7) тул зөвхөн нэгтгэсэн
--     тоог SECURITY DEFINER функцээр буцаана.
--
--  01–11-ийн дараа ажиллуулна. Дахин ажиллуулахад алдаа гарахгүй.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Туслах
-- ---------------------------------------------------------------------

-- Админ биш бол алдаа шиднэ
create or replace function private.require_admin()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.is_admin(), false) then
    raise exception using errcode = '42501', message = 'Энэ үйлдлийг зөвхөн админ хийнэ';
  end if;
end;
$$;

revoke all on function private.require_admin() from public, anon;
grant execute on function private.require_admin() to authenticated;

-- ---------------------------------------------------------------------
-- 1. role баганаар эрх: profiles.role → auth app_metadata.role
--    Нэвтрэх үед апп app_metadata.role-оор хуудас сонгодог (lib/auth-api.ts),
--    RLS нь profiles.role-оор шалгадаг. Хоёрыг үргэлж ижил байлгана.
-- ---------------------------------------------------------------------
create or replace function private.sync_role_to_auth()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update auth.users
     set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
                             || jsonb_build_object('role', new.role, 'pin_set', new.pin_set)
   where id = new.id;
  return new;
end;
$$;
revoke all on function private.sync_role_to_auth() from public, anon, authenticated;

drop trigger if exists profiles_sync_role_to_auth on public.profiles;
create trigger profiles_sync_role_to_auth
after update of role, pin_set on public.profiles
for each row
when (old.role is distinct from new.role or old.pin_set is distinct from new.pin_set)
execute function private.sync_role_to_auth();

-- ---------------------------------------------------------------------
-- 2. Админы үйлдлүүд
-- ---------------------------------------------------------------------

-- 2.1 admin_create_member — гишүүн үүсгэх (UC09, Дүрэм 1, 2)
--     PIN-гүй үүснэ: гишүүн анх нэвтрэхдээ өөрөө PIN үүсгэнэ (Дүрэм 4).
--     profiles-ийн мөрийг 02_auth_trigger.sql-ийн handle_new_user() үүсгэнэ.
create or replace function public.admin_create_member(
  p_family_id bigint,
  p_username  text,
  p_name      text,
  p_role      text
)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_username text := lower(trim(p_username));
  v_name     text := trim(p_name);
  v_id       uuid := gen_random_uuid();
  v_email    text;
begin
  perform private.require_admin();

  if v_username is null or v_username !~ '^[a-z0-9_.]{3,30}$' then
    raise exception using errcode = '22023',
      message = 'Нэвтрэх нэр 3–30 тэмдэгт: жижиг латин үсэг, тоо, _ эсвэл .';
  end if;
  if coalesce(v_name, '') = '' then
    raise exception using errcode = '22023', message = 'Гишүүний нэрийг оруулна уу';
  end if;
  if p_role is null or p_role not in ('parent', 'child') then
    raise exception using errcode = '22023', message = 'Үүрэг нь эцэг эх эсвэл хүүхэд байна';
  end if;
  if not exists (select 1 from public.families where id = p_family_id) then
    raise exception using errcode = 'P0002', message = 'Гэр бүл олдсонгүй';
  end if;

  v_email := v_username || '@manai-ger.local';
  if exists (select 1 from public.profiles where lower(username) = v_username)
     or exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception using errcode = '23505', message = 'Ийм нэвтрэх нэр бүртгэлтэй байна';
  end if;

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, email_change, email_change_token_new, recovery_token
  ) values (
    '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated',
    v_email,
    -- PIN-гүй тул санамсаргүй нууц үг (анх нэвтрэхдээ PIN үүсгэнэ)
    extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf')),
    now(),
    jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'),
                       'username', v_username, 'role', p_role,
                       'family_id', p_family_id, 'pin_set', false),
    jsonb_build_object('name', v_name),
    now(), now(), '', '', '', ''
  );

  insert into auth.identities (id, user_id, provider_id, provider, identity_data,
                               last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text, 'email',
          jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true),
          now(), now(), now());

  return v_id;
end;
$$;

-- 2.2 admin_set_role — гишүүний үүргийг эцэг эх / хүүхэд болгох (Дүрэм 6)
create or replace function public.admin_set_role(p_member uuid, p_role text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_current text;
begin
  perform private.require_admin();
  if p_role is null or p_role not in ('parent', 'child') then
    raise exception using errcode = '22023', message = 'Үүрэг нь эцэг эх эсвэл хүүхэд байна';
  end if;

  select role into v_current from public.profiles where id = p_member;
  if not found then
    raise exception using errcode = 'P0002', message = 'Гишүүн олдсонгүй';
  end if;
  if v_current = 'admin' then
    raise exception using errcode = '42501', message = 'Админы үүргийг өөрчлөхгүй';
  end if;

  update public.profiles set role = p_role where id = p_member;  -- app_metadata-г trigger тааруулна
end;
$$;

-- 2.3 admin_reset_pin — PIN шинэчлэх (UC12, Дүрэм 4)
--     PIN-ийг арилгаж, тухайн гишүүнийг бүх төхөөрөмжөөс гаргана.
--     Дараа нэвтрэхдээ login_state() = 'need_pin' болж шинэ PIN үүсгэнэ.
create or replace function public.admin_reset_pin(p_member uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  if p_member = auth.uid() then
    raise exception using errcode = '42501', message = 'Өөрийн PIN-ийг энэ замаар шинэчлэхгүй';
  end if;
  if not exists (select 1 from public.profiles where id = p_member) then
    raise exception using errcode = 'P0002', message = 'Гишүүн олдсонгүй';
  end if;

  update auth.users
     set encrypted_password = extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf')),
         updated_at = now()
   where id = p_member;
  delete from auth.sessions where user_id = p_member;           -- нээлттэй session-уудыг хаана
  update public.profiles set pin_set = false where id = p_member; -- app_metadata-г trigger тааруулна
end;
$$;

-- 2.4 admin_delete_member — бүртгэл устгах (UC13, Дүрэм 15, 16)
--     auth хэрэглэгчийг устгахад profiles → schedule_days, lessons, plans CASCADE-аар,
--     chores.member_id, shopping.ordered_by/got_by, chore_done.done_by NULL болно.
--     Storage-оос устгах файлын замуудыг буцаана (апп storage.remove(...) дуудна).
create or replace function public.admin_delete_member(p_member uuid)
returns text[]
language plpgsql security definer set search_path = '' as $$
declare
  v_paths text[];
begin
  perform private.require_admin();
  if p_member = auth.uid() then
    raise exception using errcode = '42501', message = 'Админ өөрийн бүртгэлийг устгах боломжгүй';
  end if;
  if not exists (select 1 from public.profiles where id = p_member) then
    raise exception using errcode = 'P0002', message = 'Гишүүн олдсонгүй';
  end if;

  select coalesce(array_agg(o.name), '{}') into v_paths
    from storage.objects o
   where o.bucket_id = 'avatars' and (storage.foldername(o.name))[2] = p_member::text;

  delete from auth.users where id = p_member;  -- сүүлийн админыг 02-ын trigger хамгаална
  return v_paths;
end;
$$;

revoke all on function public.admin_create_member(bigint, text, text, text) from public, anon;
revoke all on function public.admin_set_role(uuid, text)                     from public, anon;
revoke all on function public.admin_reset_pin(uuid)                          from public, anon;
revoke all on function public.admin_delete_member(uuid)                      from public, anon;
grant execute on function public.admin_create_member(bigint, text, text, text) to authenticated;
grant execute on function public.admin_set_role(uuid, text)                     to authenticated;
grant execute on function public.admin_reset_pin(uuid)                          to authenticated;
grant execute on function public.admin_delete_member(uuid)                      to authenticated;

-- ---------------------------------------------------------------------
-- 3. Админы RLS
-- ---------------------------------------------------------------------

-- 3.1 Гэр бүл устгахад гишүүдийн auth бүртгэлийг хамт устгана.
--     (profiles.family_id CASCADE нь profiles-ийг л устгадаг тул нэвтрэх бүртгэл
--      эзэнгүй үлдэхээс сэргийлнэ.) Устгах эрхийг 03_rls.sql-ийн families_delete шалгана.
create or replace function private.delete_family_users()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from auth.users
   where id in (select p.id from public.profiles p where p.family_id = old.id);
  return old;
end;
$$;
revoke all on function private.delete_family_users() from public, anon, authenticated;

drop trigger if exists families_delete_users on public.families;
create trigger families_delete_users
before delete on public.families
for each row execute function private.delete_family_users();

-- 3.2 Storage: админ гишүүдийн зургийг харна (Админ хуудас), устгасан гишүүний
--     зураг болон хуучин файлыг цэвэрлэнэ. Гэрийн ажлын зургийг харахгүй (Дүрэм 7).
drop policy if exists avatars_admin_select       on storage.objects;
drop policy if exists avatars_admin_delete       on storage.objects;
drop policy if exists chore_photos_admin_delete  on storage.objects;

create policy avatars_admin_select on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (select private.is_admin()));

create policy avatars_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (select private.is_admin()));

create policy chore_photos_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'chore-photos' and (select private.is_admin()));

-- ---------------------------------------------------------------------
-- 4. Статистик
-- ---------------------------------------------------------------------

-- 4.0 Тухайн хугацаанд хийх ёстой ажил (ажил × өдөр). Ажил үүссэн өдрөөс өмнөхийг тооцохгүй.
create or replace function private.expected_chores(p_from date, p_to date)
returns table (chore_id bigint, family_id bigint, day date)
language sql stable security definer set search_path = '' as $$
  select c.id, c.family_id, d::date
    from public.chores c
    cross join generate_series(p_from, p_to, interval '1 day') d
   where d::date >= c.created_at::date
     and (   c.mode = 'daily'
          or (c.mode = 'once'   and c.once_date = d::date)
          or (c.mode = 'weekly' and exists (
                select 1 from public.chore_days cd
                 where cd.chore_id = c.id
                   and cd.weekday = extract(isodow from d)::smallint)));
$$;
revoke all on function private.expected_chores(date, date) from public, anon, authenticated;

-- 4.1 admin_overview(p_days) — нийт тойм (Админ хуудасны дээд хэсэг)
--   completion_pct = сүүлийн p_days өдөрт хийгдсэн / хийх ёстой ажил (%)
create or replace function public.admin_overview(p_days int default 7)
returns table (
  families int, parents int, children int, admins int, without_pin int,
  chores int, expected int, done int, completion_pct int,
  shopping_pending int, shopping_got int, photos int
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_days int  := least(greatest(coalesce(p_days, 7), 1), 90);
  v_from date := current_date - (v_days - 1);
begin
  perform private.require_admin();
  return query
  select
    (select count(*)::int from public.families),
    (select count(*)::int from public.profiles where role = 'parent'),
    (select count(*)::int from public.profiles where role = 'child'),
    (select count(*)::int from public.profiles where role = 'admin'),
    (select count(*)::int from public.profiles where not pin_set),
    (select count(*)::int from public.chores),
    e.n,
    dn.n,
    case when e.n = 0 then null else least(100, round(100.0 * dn.n / e.n))::int end,
    (select count(*)::int from public.shopping where not got),
    (select count(*)::int from public.shopping where got),
    (select count(*)::int from storage.objects where bucket_id = 'chore-photos')
  from (select count(*)::int as n from private.expected_chores(v_from, current_date)) e,
       (select count(*)::int as n from public.chore_done
         where done_date between v_from and current_date) dn;
end;
$$;

-- 4.2 admin_family_stats(p_days) — гэр бүл тус бүрээр
create or replace function public.admin_family_stats(p_days int default 7)
returns table (
  family_id bigint, family_name text, created_at timestamptz,
  parents int, children int, without_pin int,
  chores int, expected int, done int, completion_pct int,
  shopping_pending int, last_activity date
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_days int  := least(greatest(coalesce(p_days, 7), 1), 90);
  v_from date := current_date - (v_days - 1);
begin
  perform private.require_admin();
  return query
  with exp as (
    select e.family_id, count(*)::int as n
      from private.expected_chores(v_from, current_date) e
     group by e.family_id
  ), dn as (
    select c.family_id, count(*)::int as n
      from public.chore_done d join public.chores c on c.id = d.chore_id
     where d.done_date between v_from and current_date
     group by c.family_id
  )
  select f.id, f.name, f.created_at,
         (select count(*)::int from public.profiles p where p.family_id = f.id and p.role = 'parent'),
         (select count(*)::int from public.profiles p where p.family_id = f.id and p.role = 'child'),
         (select count(*)::int from public.profiles p where p.family_id = f.id and not p.pin_set),
         (select count(*)::int from public.chores c where c.family_id = f.id),
         coalesce(exp.n, 0),
         coalesce(dn.n, 0),
         case when coalesce(exp.n, 0) = 0 then null
              else least(100, round(100.0 * coalesce(dn.n, 0) / exp.n))::int end,
         (select count(*)::int from public.shopping s where s.family_id = f.id and not s.got),
         greatest(
           (select max(d.done_date) from public.chore_done d join public.chores c on c.id = d.chore_id
             where c.family_id = f.id),
           (select max(s.created_at)::date from public.shopping s where s.family_id = f.id),
           (select max(c.created_at)::date from public.chores c where c.family_id = f.id))
    from public.families f
    left join exp on exp.family_id = f.id
    left join dn  on dn.family_id  = f.id
   order by f.name;
end;
$$;

-- 4.3 admin_daily_activity(p_days) — өдөр бүрийн идэвх (график)
create or replace function public.admin_daily_activity(p_days int default 14)
returns table (day date, expected int, done int, shopping_added int)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_days int  := least(greatest(coalesce(p_days, 14), 1), 90);
  v_from date := current_date - (v_days - 1);
begin
  perform private.require_admin();
  return query
  select d::date,
         (select count(*)::int from private.expected_chores(v_from, current_date) e where e.day = d::date),
         (select count(*)::int from public.chore_done x where x.done_date = d::date),
         (select count(*)::int from public.shopping s where s.created_at::date = d::date)
    from generate_series(v_from, current_date, interval '1 day') d
   order by 1;
end;
$$;

revoke all on function public.admin_overview(int)       from public, anon;
revoke all on function public.admin_family_stats(int)   from public, anon;
revoke all on function public.admin_daily_activity(int) from public, anon;
grant execute on function public.admin_overview(int)       to authenticated;
grant execute on function public.admin_family_stats(int)   to authenticated;
grant execute on function public.admin_daily_activity(int) to authenticated;
