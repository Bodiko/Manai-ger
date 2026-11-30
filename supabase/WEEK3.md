# 3-р долоо хоног: зураг байршуулах, хайлт ба шүүлтүүр

**Гишүүн 2 (Backend / Database)**

Төлөвлөгөөнд заасан ажил: *Supabase Storage-оор зураг, файл байршуулах боломж. Хайлт ба шүүлтүүрийн query-нүүд.*

| Файл | Юу хийдэг вэ |
|---|---|
| `supabase/08_week3_storage_search.sql` | Bucket, Storage RLS, шинэ 2 багана, зураг холбох 2 RPC, хайлтын 3 функц, index |
| `supabase/09_week3_test.sql` | 5 хэрэглэгчээр эрх, хайлтыг шалгана (ROLLBACK) |
| `lib/db/search.ts` | Гишүүн 1, 3-т: хайлт, шүүлтүүрийн TypeScript функцууд |
| `lib/db/storage.ts` | Гишүүн 1, 3-т: зураг оруулах, устгах, харуулах функцууд |

> Шалгасан: `manaiger` Supabase төсөл дээр `08` → **Success**, `09` → бүх шалгалт давсан
> (2026-11-30). ROLLBACK-ийн дараа өгөгдөл өөрчлөгдөөгүйг шалгасан.
> `npm run build` (Next.js 16.4.6) амжилттай, дараа нь `tsc --noEmit` алдаагүй, `eslint lib/db/search.ts lib/db/storage.ts` алдаагүй.

---

## 1. Supabase дээр ажиллуулах

**SQL Editor**-т дарааллаар нь:

1. `08_week3_storage_search.sql` → **Success. No rows returned** (`drop … if exists` байгаа тул «destructive» сануулга гарна — зөвхөн энэ файлын шинэ объектуудыг дахин үүсгэдэг, өгөгдөл устгахгүй)
2. `09_week3_test.sql` → алдаа гарахгүй бол бүх шалгалт давсан

Аль хэдийн `manaiger` төсөл дээр ажиллуулсан. Дахин ажиллуулахад алдаа гарахгүй.

---

## 2. Зураг (Storage)

| Bucket | Юу | Хэмжээ | Зам |
|---|---|---|---|
| `avatars` | Гишүүний зураг | ≤ 2 MB | `{family_id}/{user_id}/{uuid}.jpg` |
| `chore-photos` | Хийсэн ажлын зураг (шаардлагын 4.1-р асуудал) | ≤ 5 MB | `{family_id}/{chore_id}/{date}_{uuid}.jpg` |

* Хоёулаа **private** — зөвхөн signed URL-аар (`getAvatarUrls`, `getPhotoUrls`) харна.
* Зөвхөн JPG, PNG, WEBP.
* Замын эхний хавтас = `family_id`, тиймээс өөр гэр бүлийн файлыг харах, оруулах боломжгүй (Дүрэм 5).
* Шинэ багана: `profiles.avatar_path`, `chore_done.photo_path`. Хэрэглэгч эдгээрт шууд бичих эрхгүй
  (03_rls.sql-ийн column grant хэвээр) — зөвхөн `set_my_avatar`, `set_chore_photo` RPC-ээр.

| Юу | Эцэг эх | Хүүхэд | Админ |
|---|:-:|:-:|:-:|
| Гэр бүлийн зураг харах | ✅ | ✅ | ❌ |
| Өөрийн зураг солих | ✅ | ✅ | ❌ |
| Бусдын зураг солих | ❌ | ❌ | ❌ |
| Өөрийн хийсэн ажилд зураг хавсаргах | ✅ | ✅ | ❌ |
| Бусдын хийсэн ажилд зураг хавсаргах / солих | ✅ | ❌ | ❌ |
| Хийгээгүй ажилд зураг хавсаргах | ❌ | ❌ | ❌ |
| Өөр гэрийн ажилд / хавтаст файл оруулах | ❌ | ❌ | ❌ |

---

## 3. Хайлт ба шүүлтүүр

Бүгд `SECURITY INVOKER` — 03_rls.sql бүрэн үйлчилнэ. Параметр бүр заавал биш.
Том/жижиг үсэг ялгахгүй (`ilike`), `%` `_` `\` тэмдэгт escape хийгдсэн, `pg_trgm` index-тэй.
`limit` (≤ 200), `offset`-оор хуудаслана.

| Функц | Шүүлтүүр | Хуудас |
|---|---|---|
| `search_chores` | нэр, гишүүн, давтамж, өдөр, `all/done/todo` | Гэрийн ажил |
| `search_shopping` | нэр, `all/pending/got`, хэн захисан | Дэлгүүр |
| `search_members` | нэр/нэвтрэх нэр, үүрэг, гэр бүл (админ) | Ажил өгөх форм, Админ |

---

## 4. Гишүүн 1, 3-т

```ts
import { createClient } from "@/lib/supabase/client";
import { toISODate } from "@/lib/db/queries";
import { searchChores, searchShopping } from "@/lib/db/search";
import { uploadAvatar, uploadChorePhoto, getPhotoUrls, toggleChoreDoneWithPhoto } from "@/lib/db/storage";

const sb = createClient();

// Хайлт (input дээр ~300 ms debounce)
const chores = await searchChores(sb, { q, memberId, date: toISODate(new Date()), status: "todo" });
const items  = await searchShopping(sb, { q, status: "pending" });

// Зураг
await uploadAvatar(sb, file, me);                                           // me = getMe()
await uploadChorePhoto(sb, file, { familyId: me.familyId!, choreId, date }); // «хийсэн»-ий дараа

// Харуулах
const urls = await getPhotoUrls(sb, chores.map((c) => c.photoPath));
// <img src={urls[c.photoPath!]} />

// «Хийсэн»-ийг болиулахдаа зурагтай бол хамт устгана
await toggleChoreDoneWithPhoto(sb, choreId, date, !!c.photoPath);
```

---

## 5. 4-р долоо хоногт үлдсэн

* Админ гишүүн устгахад (Дүрэм 16) түүний avatar файлыг Storage-оос устгах —
  service_role-той server action дээр `storage.from("avatars").remove(...)`.

## 6. `07_week2_test.sql` засвар

Seed-ийн огноо seed ажилласан өдрөөр (2026-11-23) хадгалагдсан тул 2-р долоо хоногийн тест
дараагийн өдрүүдэд `chores_for_day(маргааш)` дээр унаж байсан. Эхэнд нь «Бэлтгэл» блок нэмж,
seed-ийн бүх огноог (`chores.once_date`, `chore_done.done_date`, `plans.plan_date`) өнөөдөр рүү
ижил хоногоор шилжүүлдэг болгосон (ROLLBACK). `manaiger` дээр дахин ажиллуулахад бүх шалгалт давсан.
