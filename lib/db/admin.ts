/**
 * «Манай гэр» — админы функцууд (4-р долоо хоног · Гишүүн 2)
 *
 * `supabase/12_week4_admin.sql`-ийн RPC-уудыг дууддаг. Функц бүр Supabase дээр
 * дуудаж буй хүн админ эсэхийг өөрөө шалгана (эс бөгөөс «зөвхөн админ» алдаа).
 * service_role түлхүүр шаардахгүй — хөтөч дээрх client-ээр шууд дуудна.
 *
 * Хэрэглэх (Гишүүн 3 — app/admin/useAdmin.ts):
 *   import { createMember, resetMemberPin, deleteMember, getAdminOverview } from "@/lib/db/admin";
 *
 *   await createMember(sb, { familyId, username, name, role });   // UC09
 *   await resetMemberPin(sb, memberId);                           // UC12
 *   await deleteMember(sb, memberId);                             // UC13
 *   const o = await getAdminOverview(sb);                         // статистик
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { DbError, type ISODate } from "@/lib/db/queries";

type PgError = { message: string; code?: string } | null;

function unwrap<T>(res: { data: unknown; error: PgError }): T {
  if (res.error) throw new DbError(res.error.message, res.error.code);
  return res.data as T;
}

/* ================================================================== */
/*  Админы үйлдлүүд                                                    */
/* ================================================================== */

export type NewMemberInput = {
  familyId: number;
  /** Нэвтрэх нэр: 3–30 тэмдэгт, жижиг латин үсэг, тоо, _ . (давхардахгүй) */
  username: string;
  /** Харагдах нэр */
  name: string;
  role: "parent" | "child";
};

/** Гишүүн үүсгэх (UC09). PIN-гүй үүснэ — гишүүн анх нэвтрэхдээ өөрөө үүсгэнэ. Шинэ id-г буцаана. */
export async function createMember(sb: SupabaseClient, m: NewMemberInput): Promise<string> {
  return unwrap<string>(
    await sb.rpc("admin_create_member", {
      p_family_id: m.familyId,
      p_username: m.username,
      p_name: m.name,
      p_role: m.role,
    }),
  );
}

/** Гишүүний үүргийг эцэг эх / хүүхэд болгох. */
export async function setMemberRole(sb: SupabaseClient, memberId: string, role: "parent" | "child"): Promise<void> {
  unwrap(await sb.rpc("admin_set_role", { p_member: memberId, p_role: role }));
}

/** PIN шинэчлэх (UC12): PIN арилж, гишүүн бүх төхөөрөмжөөс гарна. Дараа нэвтрэхдээ шинэ PIN үүсгэнэ. */
export async function resetMemberPin(sb: SupabaseClient, memberId: string): Promise<void> {
  unwrap(await sb.rpc("admin_reset_pin", { p_member: memberId }));
}

/**
 * Бүртгэл устгах (UC13). Хуваарь, хичээл, төлөвлөгөө нь хамт устана (Дүрэм 16),
 * профайлын зураг нь Storage-оос устна. Өөрийгөө устгах боломжгүй (Дүрэм 15).
 */
export async function deleteMember(sb: SupabaseClient, memberId: string): Promise<void> {
  const paths = unwrap<string[]>(await sb.rpc("admin_delete_member", { p_member: memberId }));
  if (paths.length) await sb.storage.from("avatars").remove(paths);
}

/* ================================================================== */
/*  Статистик                                                          */
/* ================================================================== */

export type AdminOverview = {
  families: number;
  parents: number;
  children: number;
  admins: number;
  /** Анх нэвтрээгүй (PIN үүсгээгүй) гишүүд */
  withoutPin: number;
  chores: number;
  /** Сүүлийн `days` өдөрт хийх ёстой ажил (ажил × өдөр) */
  expected: number;
  /** Сүүлийн `days` өдөрт хийгдсэн ажил */
  done: number;
  /** done / expected, % (хийх ажилгүй бол null) */
  completionPct: number | null;
  shoppingPending: number;
  shoppingGot: number;
  /** Хийсэн ажлын зургийн тоо */
  photos: number;
};

/** Нийт тойм — Админ хуудасны дээд хэсэг. `days` (1–90) нь гүйцэтгэлийг тооцох хугацаа. */
export async function getAdminOverview(sb: SupabaseClient, days = 7): Promise<AdminOverview> {
  type Row = {
    families: number; parents: number; children: number; admins: number; without_pin: number;
    chores: number; expected: number; done: number; completion_pct: number | null;
    shopping_pending: number; shopping_got: number; photos: number;
  };
  const r = unwrap<Row>(await sb.rpc("admin_overview", { p_days: days }).single());
  return {
    families: r.families, parents: r.parents, children: r.children, admins: r.admins,
    withoutPin: r.without_pin, chores: r.chores, expected: r.expected, done: r.done,
    completionPct: r.completion_pct, shoppingPending: r.shopping_pending, shoppingGot: r.shopping_got,
    photos: r.photos,
  };
}

export type FamilyStats = {
  familyId: number;
  familyName: string;
  createdAt: string;
  parents: number;
  children: number;
  withoutPin: number;
  chores: number;
  expected: number;
  done: number;
  completionPct: number | null;
  shoppingPending: number;
  /** Сүүлд ажил хийсэн / захиалга, ажил нэмсэн өдөр */
  lastActivity: ISODate | null;
};

/** Гэр бүл тус бүрийн статистик (нэрээр эрэмбэлсэн). */
export async function getFamilyStats(sb: SupabaseClient, days = 7): Promise<FamilyStats[]> {
  type Row = {
    family_id: number; family_name: string; created_at: string; parents: number; children: number;
    without_pin: number; chores: number; expected: number; done: number; completion_pct: number | null;
    shopping_pending: number; last_activity: string | null;
  };
  const rows = unwrap<Row[]>(await sb.rpc("admin_family_stats", { p_days: days }));
  return rows.map((r) => ({
    familyId: r.family_id, familyName: r.family_name, createdAt: r.created_at,
    parents: r.parents, children: r.children, withoutPin: r.without_pin, chores: r.chores,
    expected: r.expected, done: r.done, completionPct: r.completion_pct,
    shoppingPending: r.shopping_pending, lastActivity: r.last_activity,
  }));
}

export type DailyActivity = { day: ISODate; expected: number; done: number; shoppingAdded: number };

/** Сүүлийн `days` өдрийн идэвх (график): хийх ёстой / хийгдсэн ажил, нэмэгдсэн захиалга. */
export async function getDailyActivity(sb: SupabaseClient, days = 14): Promise<DailyActivity[]> {
  type Row = { day: string; expected: number; done: number; shopping_added: number };
  const rows = unwrap<Row[]>(await sb.rpc("admin_daily_activity", { p_days: days }));
  return rows.map((r) => ({ day: r.day, expected: r.expected, done: r.done, shoppingAdded: r.shopping_added }));
}
