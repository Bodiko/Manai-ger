"use client";

// Хуудсууд хооронд хуваалцах төлөв.
//
// Хоёр горимтой (lib/auth-shared.ts → USE_MOCK):
//   • Жишээ горим  — .env.local-д Supabase-ийн түлхүүр байхгүй үед. lib/mock-data.ts-ийн өгөгдөл,
//                    хуудас дахин ачаалахад анхны төлөвт буцна.
//   • Supabase горим — гэрийн ажил, хийсэн тэмдэглэл, ажлын зураг, захиалгыг Supabase-ээс уншиж,
//                    бүх нэмэх / засах / устгах үйлдлийг Supabase руу бичнэ (3-р долоо хоног · Гишүүн 3).
//                    Хэн юуг засаж устгахыг Supabase-ийн RLS шийднэ; эрхгүй бол алдааг дээд талд харуулна.
//
//                    Хуваарь (schedule_days, lessons), төлөвлөгөө (plans), нэр солих нь мөн Supabase-д хадгалагдана.
//
// Хуудсууд гишүүнийг тоон id-аар (Member.id: number) танина. Supabase-д гишүүний id нь uuid тул
// энэ файл uuid бүрт дотоод тоон id өгч, бичих үед буцааж uuid болгоно — хуудсуудыг өөрчлөх шаардлагагүй.

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { USE_MOCK } from "@/lib/auth-shared";
import * as db from "@/lib/db/queries";
import { searchChores, searchShopping } from "@/lib/db/search";
import {
  getAvatarUrls, getPhotoUrls, removeAvatar, removeChorePhoto, toggleChoreDoneWithPhoto, uploadAvatar, uploadChorePhoto,
} from "@/lib/db/storage";
import { readDemoMember } from "@/lib/demo-member";
import {
  chores as initialChores, shopping as initialShopping, schedules as initialSchedules,
  plans as initialPlans, members as initialMembers, currentUser, type Member, type Plan,
  type DaySchedule, type Chore, type ShoppingItem,
} from "@/lib/mock-data";
import { createClient } from "@/lib/supabase/client";
import { addDays, offsetFromISO, toISODate } from "@/lib/useToday";

const subscribeToLogin = () => () => {};
const serverMember = () => currentUser;

/** Supabase горимд хэрэглэгч уншигдаж дуустал харуулах хоосон гишүүн. */
const loadingUser: Member = { id: 0, username: "", name: "", role: "child", familyId: null, hasPin: true };

/** Хийсэн хүн нь устгагдсан (done_by = null) тэмдэглэл: хийгдсэн хэвээр, нэр нь «—». */
const UNKNOWN_MEMBER = -1;

/** Хийсэн тэмдэглэлийг хэдэн өдрийн хүрээнд уншихыг (Нүүр хуудас 7 хоног харуулна). */
const DONE_RANGE_DAYS = 7;

export type ChoreInput = Pick<Chore, "title" | "mode" | "days" | "onceOffset">;

/** Гэрийн ажлын хайлт, шүүлтүүр (Гэрийн ажил хуудас). memberId = "none" → хуваарилаагүй. */
export type ChoreFilter = { q: string; memberId: number | "none" | null; mode: Chore["mode"] | null };
/** Захиалгын хайлт, шүүлтүүр (Захиалга хуудас). */
export type ShopFilter = { q: string; status: "all" | "pending" | "got"; orderedBy: number | null };

type Store = {
  /** true = Supabase-тэй холбогдсон, false = жишээ өгөгдөл */
  live: boolean;
  loading: boolean;
  /** Сүүлийн алдааны мессеж (хоосон бол алдаагүй) */
  error: string;
  clearError: () => void;

  user: Member;
  members: Member[];
  memberName: (id: number | null) => string;
  schedules: typeof initialSchedules;
  plans: Plan[];
  rename: (name: string) => void;
  saveDay: (weekday: number, day: DaySchedule) => void;
  addPlan: (plan: Omit<Plan, "id" | "memberId">) => void;
  deletePlan: (id: number) => void;
  chores: Chore[];
  /** `${choreId}|${dayOffset}` → хийсэн гишүүний id */
  doneBy: Record<string, number>;
  /** `${choreId}|${dayOffset}` → хийсэн ажлын зургийн түр URL (Supabase горимд) */
  photos: Record<string, string>;
  /** Гишүүний id → профайлын зургийн түр URL */
  avatars: Record<number, string>;
  /** Өөрийн профайлын зургийг солих / хасах (4-р долоо хоног · Гишүүн 1) */
  setAvatar: (file: File | null) => void;
  items: ShoppingItem[];
  addChores: (input: ChoreInput, memberIds: number[]) => void;
  updateChore: (id: number, input: ChoreInput & { memberId: number | null }) => void;
  deleteChore: (id: number) => void;
  toggleDone: (choreId: number, dayOffset: number, by: number) => void;
  uploadPhoto: (choreId: number, dayOffset: number, file: File) => void;
  removePhoto: (choreId: number, dayOffset: number) => void;
  addItem: (text: string, qty: string, by: number) => void;
  toggleGot: (id: number, by: number, at: string) => void;
  deleteItem: (id: number) => void;
  clearGot: () => void;
  /** Шүүлтүүрт тохирох гэрийн ажлын id-ууд */
  findChores: (f: ChoreFilter) => Promise<Set<number>>;
  /** Шүүлтүүрт тохирох захиалгын id-ууд */
  findItems: (f: ShopFilter) => Promise<Set<number>>;
};

const StoreContext = createContext<Store | null>(null);

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const hm = (iso: string | null) => {
  if (!iso) return undefined;
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
/** Postgres-ийн "08:30:00" → "08:30" */
const t5 = (t: string | null) => (t ? t.slice(0, 5) : "");

type ScheduleRow = { member_id: string; weekday: number; place: db.Place; start_time: string | null; end_time: string | null };
type LessonRow = { member_id: string; weekday: number; start_time: string; end_time: string; name: string; room: string | null; teacher: string | null };
type PlanRow = { id: number; member_id: string; plan_date: string; from_time: string; to_time: string | null; text: string };

/** Хуудсуудын place "off" ↔ өгөгдлийн сангийн "rest" */
const toPlace = (p: DaySchedule["place"]): db.Place => (p === "off" ? "rest" : p);

const contains = (text: string, q: string) => text.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase());

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const live = !USE_MOCK;
  const router = useRouter();
  const nextId = useRef(1000);

  const [chores, setChores] = useState<Chore[]>(live ? [] : initialChores);
  const [doneBy, setDoneBy] = useState<Record<string, number>>(live ? {} : { "14|0": 2 });
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [avatars, setAvatars] = useState<Record<number, string>>({});
  const [items, setItems] = useState<ShoppingItem[]>(live ? [] : initialShopping);
  const [members, setMembers] = useState<Member[]>(live ? [] : initialMembers);
  const [liveUser, setLiveUser] = useState<Member>(loadingUser);
  const [loading, setLoading] = useState(live);
  const [error, setError] = useState("");

  const signedIn = useSyncExternalStore(subscribeToLogin, readDemoMember, serverMember);
  const user = live ? liveUser : (members.find((m) => m.id === signedIn.id) ?? signedIn);
  const [schedules, setSchedules] = useState<typeof initialSchedules>(live ? {} : initialSchedules);
  const [plans, setPlans] = useState<Plan[]>(live ? [] : initialPlans);

  /* ---------------- Supabase горим: uuid ↔ дотоод тоон id ---------------- */
  const sbRef = useRef<ReturnType<typeof createClient> | null>(null);
  const numOf = useRef(new Map<string, number>());
  const uuidOf = useRef(new Map<number, string>());
  /** Хийсэн тэмдэглэлийн огноог тооцох «өнөөдөр» (хөтчийн цагаар, сүүлийн уншилтын үеийнх) */
  const todayRef = useRef<Date | null>(null);

  const sb = () => (sbRef.current ??= createClient());
  const toUuid = (n: number | null) => {
    if (n === null) return null;
    const u = uuidOf.current.get(n);
    if (!u) throw new Error("Гишүүн олдсонгүй. Хуудсаа дахин ачаална уу.");
    return u;
  };
  const dateOf = (offset: number) => toISODate(addDays(todayRef.current ?? new Date(), offset));

  /** Supabase-ээс бүх өгөгдлийг дахин уншина. */
  const reload = useCallback(async () => {
    const client = (sbRef.current ??= createClient());
    const today = addDays(new Date(), 0);
    todayRef.current = today;
    const num = (uuid: string | null): number | null => {
      if (!uuid) return null;
      let n = numOf.current.get(uuid);
      if (n === undefined) {
        n = numOf.current.size + 1;
        numOf.current.set(uuid, n);
        uuidOf.current.set(n, uuid);
      }
      return n;
    };
    try {
      // Нэвтрээгүй бол /login руу (нэвтрээгүй хүн me() функцийг дуудах эрхгүй)
      const { data: session } = await client.auth.getSession();
      const me = session.session ? await db.getMe(client) : null;
      if (!me) {
        router.replace("/login");
        return;
      }
      const meMember: Member = {
        id: num(me.id)!, username: me.username, name: me.name, role: me.role,
        familyId: me.familyId, hasPin: me.pinSet,
      };
      if (!me.familyId) {
        // Админ гэр бүлгүй тул гэрийн ажил, захиалгыг ашиглахгүй (Дүрэм 7)
        setLiveUser(meMember);
        setMembers([meMember]);
        return;
      }

      // schedule_days, lessons, plans-ийн RLS гэр бүлийнхээ мөрийг л буцаана
      const [family, familyChores, shop, done, sched, lessonRes, planRes, avatarRes] = await Promise.all([
        db.getFamilyMembers(client),
        db.getFamilyChores(client),
        db.getShopping(client, true),
        client
          .from("chore_done")
          .select("chore_id, done_date, done_by, photo_path")
          .gte("done_date", toISODate(addDays(today, -1)))
          .lte("done_date", toISODate(addDays(today, DONE_RANGE_DAYS))),
        client.from("schedule_days").select("member_id, weekday, place, start_time, end_time"),
        client.from("lessons").select("member_id, weekday, start_time, end_time, name, room, teacher").order("start_time"),
        client
          .from("plans")
          .select("id, member_id, plan_date, from_time, to_time, text")
          .gte("plan_date", toISODate(addDays(today, -1)))
          .order("plan_date")
          .order("from_time"),
        client.from("profiles").select("id, avatar_path").eq("family_id", me.familyId).not("avatar_path", "is", null),
      ]);
      for (const res of [done, sched, lessonRes, planRes, avatarRes]) {
        if (res.error) throw new db.DbError(res.error.message, res.error.code);
      }

      const doneMap: Record<string, number> = {};
      const photoPaths: Record<string, string> = {};
      for (const r of done.data as { chore_id: number; done_date: string; done_by: string | null; photo_path: string | null }[]) {
        const off = offsetFromISO(r.done_date, today);
        if (off === null) continue;
        const key = `${r.chore_id}|${off}`;
        doneMap[key] = num(r.done_by) ?? UNKNOWN_MEMBER;
        if (r.photo_path) photoPaths[key] = r.photo_path;
      }
      const avatarRows = avatarRes.data as { id: string; avatar_path: string }[];
      const [urls, avatarUrls] = await Promise.all([
        getPhotoUrls(client, Object.values(photoPaths)),
        getAvatarUrls(client, avatarRows.map((r) => r.avatar_path)),
      ]);

      const lessonsOf = new Map<string, LessonRow[]>();
      for (const l of lessonRes.data as LessonRow[]) {
        const key = `${l.member_id}|${l.weekday}`;
        lessonsOf.set(key, [...(lessonsOf.get(key) ?? []), l]);
      }
      const week: Record<number, Record<number, DaySchedule>> = {};
      for (const s of sched.data as ScheduleRow[]) {
        const m = num(s.member_id)!;
        const start = t5(s.start_time);
        const end = t5(s.end_time);
        const day: DaySchedule =
          s.place === "rest"
            ? { place: "off" }
            : s.place === "work"
              ? { place: "work", start, end }
              : {
                  place: "school", start, end,
                  lessons: (lessonsOf.get(`${s.member_id}|${s.weekday}`) ?? []).map((l) => ({
                    name: l.name, start: t5(l.start_time), end: t5(l.end_time), room: l.room ?? "", teacher: l.teacher ?? "",
                  })),
                };
        week[m] = { ...week[m], [s.weekday]: day };
      }
      const livePlans: Plan[] = (planRes.data as PlanRow[]).flatMap((p) => {
        const off = offsetFromISO(p.plan_date, today);
        return off === null ? [] : [{ id: p.id, memberId: num(p.member_id)!, dayOffset: off, from: t5(p.from_time), to: t5(p.to_time), text: p.text }];
      });

      setLiveUser(meMember);
      setSchedules(week);
      setPlans(livePlans);
      setMembers(
        family.map((m) => ({
          id: num(m.id)!, username: m.id === me.id ? me.username : "", name: m.name, role: m.role,
          familyId: me.familyId, hasPin: m.pinSet,
        })),
      );
      setChores(
        familyChores.map((c) => ({
          id: c.choreId,
          title: c.title,
          memberId: num(c.memberId),
          mode: c.mode,
          days: c.weekdays,
          onceOffset: c.onceDate ? (offsetFromISO(c.onceDate, today) ?? undefined) : undefined,
        })),
      );
      setDoneBy(doneMap);
      setAvatars(Object.fromEntries(avatarRows.flatMap((r) => (avatarUrls[r.avatar_path] ? [[num(r.id)!, avatarUrls[r.avatar_path]]] : []))));
      setPhotos(Object.fromEntries(Object.entries(photoPaths).flatMap(([k, p]) => (urls[p] ? [[k, urls[p]]] : []))));
      setItems(
        shop.map((s) => ({
          id: s.id, text: s.text, qty: s.qty ?? "", orderedBy: num(s.orderedBy),
          got: s.got, gotBy: num(s.gotBy), gotAt: hm(s.gotAt),
        })),
      );
    } catch (e) {
      setError(message(e));
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    if (live) void reload();
  }, [live, reload]);

  /** Supabase руу бичээд дахин уншина. Алдаа гарвал мессежийг дээд талд харуулна. */
  const run = (op: () => Promise<unknown>) => {
    void (async () => {
      try {
        await op();
      } catch (e) {
        setError(message(e));
      }
      await reload();
    })();
  };

  /* ---------------- Хайлт, шүүлтүүр ---------------- */
  const findChores = useCallback(
    async (f: ChoreFilter): Promise<Set<number>> => {
      const local = chores.filter(
        (c) =>
          (f.memberId === null || (f.memberId === "none" ? c.memberId === null : c.memberId === f.memberId)) &&
          (f.mode === null || c.mode === f.mode),
      );
      if (!live) return new Set(local.filter((c) => contains(c.title, f.q)).map((c) => c.id));
      // Supabase горим: нэрээр хайлтыг серверийн search_chores()-аар (pg_trgm index) хийнэ
      const rows = await searchChores(sbRef.current ?? createClient(), {
        q: f.q,
        memberId: typeof f.memberId === "number" ? (uuidOf.current.get(f.memberId) ?? null) : null,
        mode: f.mode,
        limit: 200,
      });
      const hit = new Set(rows.map((r) => r.choreId));
      return new Set(local.filter((c) => hit.has(c.id)).map((c) => c.id));
    },
    [chores, live],
  );

  const findItems = useCallback(
    async (f: ShopFilter): Promise<Set<number>> => {
      if (!live) {
        return new Set(
          items
            .filter(
              (s) =>
                contains(s.text, f.q) &&
                (f.status === "all" || (f.status === "got") === s.got) &&
                (f.orderedBy === null || s.orderedBy === f.orderedBy),
            )
            .map((s) => s.id),
        );
      }
      const rows = await searchShopping(sbRef.current ?? createClient(), {
        q: f.q,
        status: f.status,
        orderedBy: f.orderedBy === null ? null : (uuidOf.current.get(f.orderedBy) ?? null),
        limit: 200,
      });
      return new Set(rows.map((r) => r.id));
    },
    [items, live],
  );

  const store: Store = {
    live, loading, error,
    clearError: () => setError(""),
    user, members, schedules, plans,
    memberName: (id) => members.find((m) => m.id === id)?.name ?? "—",
    // Хуваарь, төлөвлөгөө, нэр: хуудсан дээр шууд өөрчлөөд, Supabase горимд хадгалж дахин уншина.
    rename(name) {
      setMembers((prev) => prev.map((m) => m.id === user.id ? { ...m, name } : m));
      if (!live) return;
      setLiveUser((prev) => ({ ...prev, name }));
      const id = toUuid(user.id)!;
      run(async () => {
        const rows = db.unwrap<{ id: number }[]>(await sb().from("profiles").update({ name: name.trim() }).eq("id", id).select("id"));
        if (rows.length === 0) throw new Error("Нэрийг хадгалж чадсангүй.");
      });
    },
    saveDay(weekday, day) {
      setSchedules((prev) => ({ ...prev, [user.id]: { ...prev[user.id], [weekday]: day } }));
      if (!live) return;
      const memberId = toUuid(user.id)!;
      const wd = weekday as db.Weekday;
      run(async () => {
        await db.saveScheduleDay(sb(), {
          memberId, weekday: wd, place: toPlace(day.place),
          start: day.place === "off" ? undefined : day.start,
          end: day.place === "off" ? undefined : day.end,
        });
        // Хичээлүүдийг бүхэлд нь сольно (зөвхөн сургуулийн өдөрт үлдэнэ)
        db.unwrap(await sb().from("lessons").delete().eq("member_id", memberId).eq("weekday", wd));
        if (day.place === "school" && day.lessons.length > 0) {
          db.unwrap(
            await sb().from("lessons").insert(
              day.lessons.map((l) => ({
                member_id: memberId, weekday: wd, start_time: l.start, end_time: l.end,
                name: l.name.trim(), room: l.room.trim() || null, teacher: l.teacher.trim() || null,
              })),
            ),
          );
        }
      });
    },
    addPlan(plan) {
      const added = { ...plan, id: ++nextId.current, memberId: user.id };
      setPlans((prev) => [...prev, added]);
      if (!live) return;
      const memberId = toUuid(user.id)!;
      run(() => db.addPlan(sb(), { memberId, date: dateOf(plan.dayOffset), from: plan.from, to: plan.to || undefined, text: plan.text }));
    },
    deletePlan(id) {
      setPlans((prev) => prev.filter((p) => p.id !== id || p.memberId !== user.id));
      if (!live) return;
      run(async () => {
        const rows = db.unwrap<{ id: number }[]>(await sb().from("plans").delete().eq("id", id).select("id"));
        if (rows.length === 0) throw new Error("Төлөвлөгөөг устгаж чадсангүй.");
      });
    },
    chores,
    doneBy,
    photos,
    avatars,
    setAvatar(file) {
      if (file && !["image/jpeg", "image/png", "image/webp"].includes(file.type)) return setError("Зөвхөн JPG, PNG, WEBP зураг оруулна уу");
      if (file && file.size > 2 * 1024 * 1024) return setError("Зургийн хэмжээ 2 MB-аас ихгүй байна");
      if (!live) {
        // Жишээ горим: хөтөч дээр л харагдана, дахин ачаалахад арилна
        setAvatars((prev) => {
          const next = { ...prev };
          if (next[user.id]) URL.revokeObjectURL(next[user.id]);
          if (file) next[user.id] = URL.createObjectURL(file);
          else delete next[user.id];
          return next;
        });
        return;
      }
      const me = { id: toUuid(user.id)!, familyId: user.familyId };
      run(() => (file ? uploadAvatar(sb(), file, me) : removeAvatar(sb())));
    },
    items,
    findChores,
    findItems,

    addChores(input, memberIds) {
      if (live) {
        return run(() =>
          db.addChore(sb(), {
            title: input.title,
            memberIds: memberIds.map((id) => toUuid(id)!),
            mode: input.mode,
            onceDate: input.mode === "once" ? dateOf(input.onceOffset ?? 0) : undefined,
            weekdays: input.mode === "weekly" ? (input.days as db.Weekday[]) : undefined,
          }),
        );
      }
      // Сонгосон гишүүн бүрт тусдаа ажил үүснэ (UC10).
      const created = memberIds.map((memberId) => ({ ...input, id: ++nextId.current, memberId }));
      setChores((prev) => [...prev, ...created]);
    },
    updateChore(id, input) {
      if (live) {
        return run(() =>
          db.updateChore(sb(), id, {
            title: input.title,
            memberId: toUuid(input.memberId),
            mode: input.mode,
            onceDate: input.mode === "once" ? dateOf(input.onceOffset ?? 0) : undefined,
            weekdays: input.mode === "weekly" ? (input.days as db.Weekday[]) : undefined,
          }),
        );
      }
      setChores((prev) => prev.map((c) => (c.id === id ? { ...c, ...input } : c)));
    },
    deleteChore(id) {
      if (live) {
        return run(async () => {
          // Ажлын зургууд Storage-д үлдэхгүйн тулд эхлээд замуудыг авна
          const { data } = await sb().from("chore_done").select("photo_path").eq("chore_id", id).not("photo_path", "is", null);
          await db.deleteChore(sb(), id);
          const paths = (data ?? []).map((r: { photo_path: string }) => r.photo_path);
          if (paths.length) await sb().storage.from("chore-photos").remove(paths);
        });
      }
      setChores((prev) => prev.filter((c) => c.id !== id));
      setDoneBy((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => !k.startsWith(`${id}|`))));
    },
    toggleDone(choreId, dayOffset, by) {
      const key = `${choreId}|${dayOffset}`;
      if (live) {
        return run(() => toggleChoreDoneWithPhoto(sb(), choreId, dateOf(dayOffset), key in photos && key in doneBy));
      }
      setDoneBy((prev) => {
        const next = { ...prev };
        if (key in next) delete next[key];
        else next[key] = by;
        return next;
      });
    },
    uploadPhoto(choreId, dayOffset, file) {
      if (!live) return setError("Зураг оруулах нь Supabase холбогдсон үед л ажиллана.");
      if (user.familyId === null) return;
      const familyId = user.familyId;
      run(() => uploadChorePhoto(sb(), file, { familyId, choreId, date: dateOf(dayOffset) }));
    },
    removePhoto(choreId, dayOffset) {
      if (!live) return;
      run(() => removeChorePhoto(sb(), choreId, dateOf(dayOffset)));
    },

    addItem(text, qty, by) {
      if (live) return run(() => db.addShoppingItem(sb(), { text, qty }));
      setItems((prev) => [...prev, { id: ++nextId.current, text, qty, orderedBy: by, got: false }]);
    },
    toggleGot(id, by, at) {
      if (live) {
        const item = items.find((s) => s.id === id);
        return run(() => db.setShoppingGot(sb(), id, !item?.got));
      }
      setItems((prev) =>
        prev.map((s) =>
          s.id !== id ? s : s.got ? { ...s, got: false, gotBy: null, gotAt: undefined } : { ...s, got: true, gotBy: by, gotAt: at },
        ),
      );
    },
    deleteItem(id) {
      if (live) return run(() => db.deleteShoppingItem(sb(), id));
      setItems((prev) => prev.filter((s) => s.id !== id));
    },
    clearGot() {
      if (live) {
        const gotCount = items.filter((s) => s.got).length;
        return run(async () => {
          const removed = await db.clearGotShopping(sb());
          if (removed < gotCount) {
            throw new Error("Зарим барааг зөвхөн захисан хүн эсвэл эцэг эх цэвэрлэнэ.");
          }
        });
      }
      setItems((prev) => prev.filter((s) => !s.got));
    },
  };

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const store = useContext(StoreContext);
  if (!store) throw new Error("useStore-ийг StoreProvider дотор ашиглана");
  return store;
}
