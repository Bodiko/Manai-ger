"use server";

import { PIN_RE, USE_MOCK, toEmail, toPassword } from "@/lib/auth-shared";
import { createAdminClient } from "@/lib/supabase/admin";

// Анхны админ үүсгэх (UC01). Системд нэг ч админ байхгүй үед л ажиллана.
// Хэрэглэгч profiles-д бичих эрхгүй тул service_role түлхүүрээр сервер дээр хийнэ.

const USERNAME_RE = /^[a-z0-9_.]{3,30}$/;

type Result = { ok: true } | { ok: false; error: string };

/** Админ аль хэдийн байгаа эсэх. Жишээ горимд жишээ админ байгаа тул true. */
export async function adminExists(): Promise<boolean> {
  if (USE_MOCK) return true;
  const admin = createAdminClient();
  if (!admin) return true; // Сервер тохируулагдаагүй бол setup-ийг нээхгүй
  const { count, error } = await admin.from("profiles").select("id", { count: "exact", head: true }).eq("role", "admin");
  return !!error || (count ?? 0) > 0;
}

export async function createFirstAdmin(input: { username: string; name: string; pin: string }): Promise<Result> {
  const username = input.username.trim().toLowerCase();
  const name = input.name.trim();
  if (!USERNAME_RE.test(username)) {
    return { ok: false, error: "Нэвтрэх нэр 3–30 тэмдэгт: жижиг латин үсэг, тоо, _ эсвэл ." };
  }
  if (!name) return { ok: false, error: "Нэрээ бичнэ үү" };
  if (!PIN_RE.test(input.pin)) return { ok: false, error: "PIN код 4–8 оронтой тоо байна" };

  if (USE_MOCK) return { ok: false, error: "Жишээ горимд админ аль хэдийн байгаа (admin, PIN 1234)." };
  const admin = createAdminClient();
  if (!admin) return { ok: false, error: "Сервер тохируулагдаагүй байна (SUPABASE_SERVICE_ROLE_KEY)." };
  if (await adminExists()) return { ok: false, error: "Админ аль хэдийн байна. Нэвтрэх хуудсаар орно уу." };

  // profiles-ийн мөрийг 02_auth_trigger.sql-ийн trigger app_metadata-аас үүсгэнэ
  const { error } = await admin.auth.admin.createUser({
    email: toEmail(username),
    password: toPassword(input.pin),
    email_confirm: true,
    app_metadata: { username, role: "admin", pin_set: true },
    user_metadata: { name },
  });
  if (error) {
    return { ok: false, error: /already|exists|registered/i.test(error.message) ? "Энэ нэвтрэх нэр бүртгэлтэй байна." : "Админ үүсгэж чадсангүй. Дахин оролдоно уу." };
  }
  return { ok: true };
}
