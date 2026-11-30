import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { SUPABASE_ANON_KEY, SUPABASE_URL, USE_MOCK } from "@/lib/auth-shared";

// Хамгаалагдсан хуудсууд (1-р долоо хоног · Гишүүн 3).
//   • Нэвтрээгүй хүн /login, /setup-ээс бусад хуудас руу орвол → /login
//   • Нэвтэрсэн хүн /login руу орвол → өөрийн нүүр хуудас
//   • Админ зөвхөн /admin, бусад нь /admin руу орж чадахгүй
// Энэ бол хурдан шалгалт. Өгөгдлийн жинхэнэ хамгаалалт нь Supabase-ийн RLS.
// Жишээ горимд (Supabase-ийн түлхүүргүй) юу ч шалгахгүй.

const PUBLIC = ["/login", "/setup"];

export async function proxy(request: NextRequest) {
  if (USE_MOCK) return NextResponse.next();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet, headers) {
        // Хугацаа нь дууссан session-ийг шинэчилсэн cookie-г хуудас болон хөтөч рүү дамжуулна
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value));
      },
    },
  });

  // getClaims нь JWT-ийн гарын үсгийг шалгадаг тул cookie-г хуурамчаар үүсгэж болохгүй
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  const role = (claims?.app_metadata as { role?: string } | undefined)?.role;

  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC.some((p) => path === p || path.startsWith(`${p}/`));
  const home = role === "admin" ? "/admin" : "/";

  const redirect = (to: string) => {
    const res = NextResponse.redirect(new URL(to, request.url));
    // Шинэчилсэн session cookie-г алдахгүй
    response.cookies.getAll().forEach((c) => res.cookies.set(c));
    return res;
  };

  if (!claims) return isPublic ? response : redirect("/login");
  if (path === "/login") return redirect(home);
  if (role === "admin" && !path.startsWith("/admin") && !isPublic) return redirect("/admin");
  if (role !== "admin" && path.startsWith("/admin")) return redirect("/");
  return response;
}

export const config = {
  // Статик файл, зураг, favicon-оос бусад бүх хуудсанд
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
