/**
 * «Манай гэр» — хайлт ба шүүлтүүр (3-р долоо хоног · Гишүүн 2)
 *
 * `supabase/08_week3_storage_search.sql`-ийн search_* функцуудыг дууддаг.
 * RLS-тэй тул зөвхөн өөрийн гэр бүлийн өгөгдөл ирнэ (админ — бүх гишүүн).
 *
 * Хэрэглэх (Гишүүн 1, 3):
 *   import { searchChores, searchShopping, searchMembers } from "@/lib/db/search";
 *   import { toISODate } from "@/lib/db/queries";
 *
 *   const rows = await searchChores(sb, { q, memberId, date: toISODate(new Date()), status: "todo" });
 *
 * Хайлтын input дээр ~300 ms debounce хийнэ үү.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { DbError, type ChoreMode, type ISODate, type Role, type Weekday } from "@/lib/db/queries";

type PgError = { message: string; code?: string } | null;

function unwrap<T>(res: { data: unknown; error: PgError }): T {
  if (res.error) throw new DbError(res.error.message, res.error.code);
  return res.data as T;
}

const blankToNull = (s?: string | null) => (s && s.trim() ? s.trim() : null);

type Paging = { limit?: number; offset?: number };

/* ================================================================== */
/*  Гэрийн ажил                                                        */
/* ================================================================== */

export type ChoreSearchFilters = Paging & {
  /** Ажлын нэрээр (том/жижиг үсэг ялгахгүй) */
  q?: string;
  memberId?: string | null;
  mode?: ChoreMode | null;
  /** Тухайн өдөр хийх ажлууд. Өгөөгүй бол бүх ажил. */
  date?: ISODate | null;
  /** `date`-тэй үед: бүгд / хийсэн / хийгээгүй */
  status?: "all" | "done" | "todo";
};

export type ChoreSearchRow = {
  choreId: number;
  title: string;
  mode: ChoreMode;
  onceDate: ISODate | null;
  weekdays: Weekday[];
  memberId: string | null;
  memberName: string | null;
  memberHue: number | null;
  createdBy: string | null;
  /** `date` өгсөн үед л утгатай */
  done: boolean;
  doneBy: string | null;
  doneByName: string | null;
  /** chore-photos bucket доторх зам → getPhotoUrls()-аар URL болгоно */
  photoPath: string | null;
};

export async function searchChores(sb: SupabaseClient, f: ChoreSearchFilters = {}): Promise<ChoreSearchRow[]> {
  type Row = {
    chore_id: number; title: string; mode: ChoreMode; once_date: string | null; weekdays: number[] | null;
    member_id: string | null; member_name: string | null; member_hue: number | null; created_by: string | null;
    done: boolean; done_by: string | null; done_by_name: string | null; photo_path: string | null;
  };
  const rows = unwrap<Row[]>(
    await sb.rpc("search_chores", {
      p_q: blankToNull(f.q),
      p_member_id: f.memberId ?? null,
      p_mode: f.mode ?? null,
      p_date: f.date ?? null,
      p_status: f.status ?? "all",
      p_limit: f.limit ?? 50,
      p_offset: f.offset ?? 0,
    }),
  );
  return rows.map((r) => ({
    choreId: r.chore_id, title: r.title, mode: r.mode, onceDate: r.once_date,
    weekdays: (r.weekdays ?? []) as Weekday[],
    memberId: r.member_id, memberName: r.member_name, memberHue: r.member_hue, createdBy: r.created_by,
    done: r.done, doneBy: r.done_by, doneByName: r.done_by_name, photoPath: r.photo_path,
  }));
}

/* ================================================================== */
/*  Дэлгүүрийн захиалга                                                */
/* ================================================================== */

export type ShoppingSearchFilters = Paging & {
  q?: string;
  /** бүгд / аваагүй / авсан */
  status?: "all" | "pending" | "got";
  orderedBy?: string | null;
};

export type ShoppingSearchRow = {
  id: number;
  text: string;
  qty: string | null;
  orderedBy: string | null;
  orderedByName: string | null;
  got: boolean;
  gotBy: string | null;
  gotByName: string | null;
  gotAt: string | null;
  createdAt: string;
};

export async function searchShopping(sb: SupabaseClient, f: ShoppingSearchFilters = {}): Promise<ShoppingSearchRow[]> {
  type Row = {
    id: number; text: string; qty: string | null; ordered_by: string | null; ordered_by_name: string | null;
    got: boolean; got_by: string | null; got_by_name: string | null; got_at: string | null; created_at: string;
  };
  const rows = unwrap<Row[]>(
    await sb.rpc("search_shopping", {
      p_q: blankToNull(f.q),
      p_status: f.status ?? "all",
      p_ordered_by: f.orderedBy ?? null,
      p_limit: f.limit ?? 50,
      p_offset: f.offset ?? 0,
    }),
  );
  return rows.map((r) => ({
    id: r.id, text: r.text, qty: r.qty, orderedBy: r.ordered_by, orderedByName: r.ordered_by_name,
    got: r.got, gotBy: r.got_by, gotByName: r.got_by_name, gotAt: r.got_at, createdAt: r.created_at,
  }));
}

/* ================================================================== */
/*  Гишүүд                                                             */
/* ================================================================== */

export type MemberSearchFilters = Paging & {
  /** Нэр эсвэл нэвтрэх нэрээр */
  q?: string;
  role?: Role | null;
  /** Админ: нэг гэр бүлээр шүүх */
  familyId?: number | null;
};

export type MemberSearchRow = {
  id: string;
  username: string;
  name: string;
  role: Role;
  familyId: number | null;
  familyName: string | null;
  hue: number;
  pinSet: boolean;
  /** avatars bucket доторх зам → getAvatarUrls()-аар URL болгоно */
  avatarPath: string | null;
};

export async function searchMembers(sb: SupabaseClient, f: MemberSearchFilters = {}): Promise<MemberSearchRow[]> {
  type Row = {
    id: string; username: string; name: string; role: Role; family_id: number | null;
    family_name: string | null; hue: number; pin_set: boolean; avatar_path: string | null;
  };
  const rows = unwrap<Row[]>(
    await sb.rpc("search_members", {
      p_q: blankToNull(f.q),
      p_role: f.role ?? null,
      p_family_id: f.familyId ?? null,
      p_limit: f.limit ?? 50,
      p_offset: f.offset ?? 0,
    }),
  );
  return rows.map((r) => ({
    id: r.id, username: r.username, name: r.name, role: r.role,
    familyId: r.family_id, familyName: r.family_name, hue: r.hue, pinSet: r.pin_set, avatarPath: r.avatar_path,
  }));
}
