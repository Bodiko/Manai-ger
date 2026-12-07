"use client";

// Админ хуудасны өгөгдөл (4-р долоо хоног).
//   • Жишээ горим  — lib/mock-data.ts-ийн гэр бүл, гишүүдээр, хуудсан дээр л өөрчлөгдөнө.
//   • Supabase горим — гэр бүл, гишүүдийг уншина (RLS: админ бүгдийг харна).
//     Гэр бүл нэмэх, өөрийн нэр солих нь шууд Supabase руу бичнэ.
//     Гишүүн үүсгэх, PIN шинэчлэх, бүртгэл устгах нь service_role шаарддаг тул
//     сервер дээр хийгдэнэ — TODO(Гишүүн 3): app/admin/actions.ts-д server action бичиж холбоно
//     (supabase/README.md-ийн «Админы үйлдлүүд» хэсэг).

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { USE_MOCK } from "@/lib/auth-shared";
import * as db from "@/lib/db/queries";
import { families as mockFamilies, members as mockMembers, type Role } from "@/lib/mock-data";
import { createClient } from "@/lib/supabase/client";

export type AdminFamily = { id: number; name: string };
export type AdminMember = { id: string; username: string; name: string; role: Role; familyId: number | null; hasPin: boolean };
export type NewMember = { familyId: number; username: string; name: string; role: "parent" | "child" };

export const USERNAME_RE = /^[a-z0-9_.]{3,30}$/;

const NOT_CONNECTED = "Энэ үйлдэл сервертэй хараахан холбогдоогүй байна (4-р долоо хоног · Гишүүн 3).";
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

const mockAdmin = mockMembers.find((m) => m.role === "admin")!;
const toAdminMember = (m: (typeof mockMembers)[number]): AdminMember => ({
  id: String(m.id), username: m.username, name: m.name, role: m.role, familyId: m.familyId, hasPin: m.hasPin,
});

export function useAdmin() {
  const live = !USE_MOCK;
  const router = useRouter();
  const sbRef = useRef<ReturnType<typeof createClient> | null>(null);
  const sb = () => (sbRef.current ??= createClient());

  const [me, setMe] = useState<AdminMember>(live ? { id: "", username: "", name: "", role: "admin", familyId: null, hasPin: true } : toAdminMember(mockAdmin));
  const [families, setFamilies] = useState<AdminFamily[]>(live ? [] : mockFamilies);
  const [members, setMembers] = useState<AdminMember[]>(live ? [] : mockMembers.filter((m) => m.role !== "admin").map(toAdminMember));
  const [loading, setLoading] = useState(live);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    const client = (sbRef.current ??= createClient());
    try {
      const self = await db.getMe(client);
      if (!self) return router.replace("/login");
      if (self.role !== "admin") return router.replace("/");
      const [fam, prof] = await Promise.all([
        client.from("families").select("id, name").order("name"),
        client.from("profiles").select("id, username, name, role, family_id, pin_set").order("name"),
      ]);
      if (fam.error) throw new db.DbError(fam.error.message, fam.error.code);
      if (prof.error) throw new db.DbError(prof.error.message, prof.error.code);
      type Row = { id: string; username: string; name: string; role: Role; family_id: number | null; pin_set: boolean };
      const all = (prof.data as Row[]).map((r) => ({
        id: r.id, username: r.username, name: r.name, role: r.role, familyId: r.family_id, hasPin: r.pin_set,
      }));
      setMe(all.find((m) => m.id === self.id) ?? { id: self.id, username: self.username, name: self.name, role: "admin", familyId: null, hasPin: true });
      setFamilies(fam.data as AdminFamily[]);
      setMembers(all.filter((m) => m.role !== "admin"));
    } catch (e) {
      setError(message(e));
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    // Анхны уншилтыг session бэлэн болсны дараа эхлүүлнэ
    if (live) void (sbRef.current ??= createClient()).auth.getSession().then(() => reload());
  }, [live, reload]);

  /** Supabase руу бичээд дахин уншина. Алдааг дээд талд харуулна. Амжилттай бол true. */
  async function run(op: () => Promise<unknown>) {
    try {
      await op();
      return true;
    } catch (e) {
      setError(message(e));
      return false;
    } finally {
      await reload();
    }
  }

  return {
    live, loading, error, me, families, members,
    clearError: () => setError(""),
    membersOf: (familyId: number) => members.filter((m) => m.familyId === familyId),

    /** Шинэ гэр бүл. Алдааны мессеж буцаана (хоосон бол амжилттай). */
    async addFamily(name: string): Promise<string> {
      const n = name.trim();
      if (!n) return "Гэр бүлийн нэрийг оруулна уу";
      if (families.some((f) => same(f.name, n))) return "Ийм нэртэй гэр бүл бүртгэлтэй байна";
      if (!live) {
        setFamilies((prev) => [...prev, { id: Math.max(0, ...prev.map((f) => f.id)) + 1, name: n }]);
        return "";
      }
      const ok = await run(async () => {
        const res = await sb().from("families").insert({ name: n });
        if (res.error) throw new db.DbError(res.error.message, res.error.code);
      });
      return ok ? "" : "Гэр бүл нэмж чадсангүй";
    },

    /** Гишүүн үүсгэх (PIN-гүй үүснэ, анх нэвтрэхдээ өөрөө үүсгэнэ). */
    async createMember(m: NewMember): Promise<string> {
      const username = m.username.trim().toLowerCase();
      if (!m.name.trim()) return "Нэрийг оруулна уу";
      if (!USERNAME_RE.test(username)) return "Нэвтрэх нэр 3–30 тэмдэгт: жижиг латин үсэг, тоо, _ эсвэл .";
      if (members.some((x) => x.username === username) || me.username === username) return "Ийм нэвтрэх нэр бүртгэлтэй байна";
      if (live) return NOT_CONNECTED;
      setMembers((prev) => [...prev, { id: `new-${Date.now()}`, username, name: m.name.trim(), role: m.role, familyId: m.familyId, hasPin: false }]);
      return "";
    },

    /** PIN-ийг арилгана: дараа нэвтрэхдээ шинээр үүсгэнэ. */
    resetPin(id: string) {
      if (live) return setError(NOT_CONNECTED);
      setMembers((prev) => prev.map((m) => (m.id === id ? { ...m, hasPin: false } : m)));
    },

    /** Бүртгэл устгах (хуваарь, төлөвлөгөөний хамт). */
    deleteMember(id: string) {
      if (id === me.id) return setError("Өөрийн бүртгэлийг устгах боломжгүй");
      if (live) return setError(NOT_CONNECTED);
      setMembers((prev) => prev.filter((m) => m.id !== id));
    },

    rename(name: string) {
      const n = name.trim();
      setMe((prev) => ({ ...prev, name: n }));
      if (!live) return;
      void run(async () => {
        const res = await sb().from("profiles").update({ name: n }).eq("id", me.id).select("id");
        if (res.error) throw new db.DbError(res.error.message, res.error.code);
        if (!res.data?.length) throw new Error("Нэрийг хадгалж чадсангүй.");
      });
    },
  };
}
