/**
 * «Манай гэр» — зураг байршуулах (3-р долоо хоног · Гишүүн 2)
 *
 * Supabase Storage-ийн хоёр private bucket:
 *   avatars       — {family_id}/{user_id}/{uuid}.jpg      (гишүүний зураг, ≤ 2 MB)
 *   chore-photos  — {family_id}/{chore_id}/{date}_{uuid}.jpg (хийсэн ажлын зураг, ≤ 5 MB)
 *
 * Хэрэглэх (Гишүүн 1, 3 — хөтөч талд, `@/lib/supabase/client`):
 *   import { uploadAvatar, uploadChorePhoto, getPhotoUrls } from "@/lib/db/storage";
 *
 *   await uploadAvatar(sb, file, me);                                   // Профайл
 *   await uploadChorePhoto(sb, file, { familyId, choreId, date });       // «Хийсэн»-ий дараа
 *   const urls = await getPhotoUrls(sb, rows.map((r) => r.photoPath));   // <img src={urls[path]} />
 *
 * ⚠ «Хийсэн» тэмдэглэгээг болиулахаас (toggleChoreDone) ӨМНӨ removeChorePhoto() дуудна,
 *   эс тэгвэл Storage-д эзэнгүй файл үлдэнэ. Эсвэл untoggleChoreDoneWithPhoto() ашиглана.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { DbError, toggleChoreDone, type ISODate } from "@/lib/db/queries";

export const AVATAR_BUCKET = "avatars";
export const CHORE_PHOTO_BUCKET = "chore-photos";
type Bucket = typeof AVATAR_BUCKET | typeof CHORE_PHOTO_BUCKET;

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const MAX_CHORE_PHOTO_BYTES = 5 * 1024 * 1024;

type PgError = { message: string; code?: string } | null;

function check(error: PgError | { message: string } | null): void {
  if (error) throw new DbError(error.message, (error as { code?: string }).code);
}

function validateImage(file: File, maxBytes: number): void {
  if (!ALLOWED_TYPES.includes(file.type)) {
    throw new DbError("Зөвхөн JPG, PNG, WEBP зураг оруулна уу", "22023");
  }
  if (file.size > maxBytes) {
    throw new DbError(`Зургийн хэмжээ ${maxBytes / 1024 / 1024} MB-аас ихгүй байна`, "22023");
  }
}

const extOf = (file: File) => (file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg");

/** Файлыг оруулаад RPC-ээр замыг хүснэгтэд бичнэ. Амжилтгүй бол файлыг буцааж устгана. */
async function uploadAndLink(
  sb: SupabaseClient,
  bucket: Bucket,
  path: string,
  file: File,
  link: () => PromiseLike<{ data: unknown; error: PgError }>,
): Promise<string> {
  const up = await sb.storage.from(bucket).upload(path, file, { contentType: file.type, upsert: false });
  check(up.error);

  const res = await link();
  if (res.error) {
    await sb.storage.from(bucket).remove([path]);
    check(res.error);
  }
  const oldPath = res.data as string | null;
  if (oldPath && oldPath !== path) await sb.storage.from(bucket).remove([oldPath]);
  return path;
}

/* ================================================================== */
/*  Гишүүний зураг                                                     */
/* ================================================================== */

/** Өөрийн зургийг солино. `me` = getMe()-ийн үр дүн. Шинэ замыг буцаана. */
export async function uploadAvatar(
  sb: SupabaseClient,
  file: File,
  me: { id: string; familyId: number | null },
): Promise<string> {
  if (me.familyId == null) throw new DbError("Зөвхөн гэр бүлийн гишүүн зураг оруулна", "42501");
  validateImage(file, MAX_AVATAR_BYTES);
  const path = `${me.familyId}/${me.id}/${crypto.randomUUID()}.${extOf(file)}`;
  return uploadAndLink(sb, AVATAR_BUCKET, path, file, () => sb.rpc("set_my_avatar", { p_path: path }));
}

/** Өөрийн зургийг устгана. */
export async function removeAvatar(sb: SupabaseClient): Promise<void> {
  const res = await sb.rpc("set_my_avatar", { p_path: null });
  check(res.error);
  if (res.data) await sb.storage.from(AVATAR_BUCKET).remove([res.data as string]);
}

/* ================================================================== */
/*  Хийсэн ажлын зураг                                                 */
/* ================================================================== */

/**
 * Хийсэн ажилд зураг хавсаргана (хийсэн хүн эсвэл эцэг эх).
 * Ажил тухайн өдөр «хийсэн» төлөвтэй байх ёстой.
 */
export async function uploadChorePhoto(
  sb: SupabaseClient,
  file: File,
  ids: { familyId: number; choreId: number; date: ISODate },
): Promise<string> {
  validateImage(file, MAX_CHORE_PHOTO_BYTES);
  const path = `${ids.familyId}/${ids.choreId}/${ids.date}_${crypto.randomUUID()}.${extOf(file)}`;
  return uploadAndLink(sb, CHORE_PHOTO_BUCKET, path, file, () =>
    sb.rpc("set_chore_photo", { p_chore_id: ids.choreId, p_date: ids.date, p_path: path }),
  );
}

/** Ажлын зургийг устгана. */
export async function removeChorePhoto(sb: SupabaseClient, choreId: number, date: ISODate): Promise<void> {
  const res = await sb.rpc("set_chore_photo", { p_chore_id: choreId, p_date: date, p_path: null });
  check(res.error);
  if (res.data) await sb.storage.from(CHORE_PHOTO_BUCKET).remove([res.data as string]);
}

/**
 * «Хийсэн» тэмдэглэгээг болиулна — зурагтай бол эхлээд зургийг устгана.
 * Ажил хийгдээгүй байсан бол toggleChoreDone шиг «хийсэн» болгоно.
 */
export async function toggleChoreDoneWithPhoto(
  sb: SupabaseClient,
  choreId: number,
  date: ISODate,
  hasPhoto: boolean,
): Promise<boolean> {
  if (hasPhoto) await removeChorePhoto(sb, choreId, date);
  return toggleChoreDone(sb, choreId, date);
}

/* ================================================================== */
/*  Харуулах — private bucket тул түр (signed) URL                     */
/* ================================================================== */

async function signedUrls(
  sb: SupabaseClient,
  bucket: Bucket,
  paths: (string | null | undefined)[],
  expiresInSec: number,
): Promise<Record<string, string>> {
  const unique = [...new Set(paths.filter((p): p is string => !!p))];
  if (unique.length === 0) return {};
  const { data, error } = await sb.storage.from(bucket).createSignedUrls(unique, expiresInSec);
  if (error || !data) return {};
  const out: Record<string, string> = {};
  for (const row of data) if (row.path && row.signedUrl) out[row.path] = row.signedUrl;
  return out;
}

/** Гишүүдийн зураг: { [avatarPath]: url } (1 цаг хүчинтэй) */
export const getAvatarUrls = (sb: SupabaseClient, paths: (string | null | undefined)[], expiresInSec = 3600) =>
  signedUrls(sb, AVATAR_BUCKET, paths, expiresInSec);

/** Ажлын зураг: { [photoPath]: url } (1 цаг хүчинтэй) */
export const getPhotoUrls = (sb: SupabaseClient, paths: (string | null | undefined)[], expiresInSec = 3600) =>
  signedUrls(sb, CHORE_PHOTO_BUCKET, paths, expiresInSec);
