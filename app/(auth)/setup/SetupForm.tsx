"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, ErrorText, Field } from "@/components/ui";
import { login } from "@/lib/auth-api";
import { USE_MOCK } from "@/lib/auth-shared";
import { isValidPin } from "@/lib/mock-data";
import { adminExists, createFirstAdmin } from "./actions";

// Анхны админ үүсгэх (UC01). Админ аль хэдийн байвал /login руу шилжүүлнэ.
export default function SetupForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (USE_MOCK) return;
    let cancelled = false;
    adminExists().then((exists) => {
      if (exists && !cancelled) router.replace("/login");
    });
    return () => {
      cancelled = true;
    };
  }, [router]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const username = String(data.get("username") ?? "").trim().toLowerCase();
    const name = String(data.get("name") ?? "").trim();
    const pin = String(data.get("pin") ?? "");
    const pin2 = String(data.get("pin2") ?? "");
    if (!/^[a-z0-9_.]{3,30}$/.test(username)) return setError("Нэвтрэх нэр 3–30 тэмдэгт: жижиг латин үсэг, тоо, _ эсвэл .");
    if (!name) return setError("Нэрээ бичнэ үү");
    if (!isValidPin(pin)) return setError("PIN код 4–8 оронтой тоо байна");
    if (pin !== pin2) return setError("PIN кодууд таарахгүй байна");
    if (USE_MOCK) return router.push("/admin");

    setBusy(true);
    setError("");
    try {
      const created = await createFirstAdmin({ username, name, pin });
      if (!created.ok) return setError(created.error);
      const signedIn = await login(username, pin);
      if (!signedIn.ok) return router.replace("/login");
      router.push("/admin");
      router.refresh();
    } catch {
      setError("Холбогдож чадсангүй. Дахин оролдоно уу.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <div>
        <h1 className="text-[26px] font-extrabold">Анхны админ үүсгэх</h1>
        <p className="text-[13px] text-muted">Системийн удирдлагын бүртгэл</p>
      </div>
      <Field label="Нэвтрэх нэр (латин)" id="username" name="username" placeholder="Жишээ нь: admin" autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus />
      <Field label="Нэр" id="name" name="name" placeholder="Жишээ нь: Админ" autoComplete="name" />
      <Field label="PIN код (4–8 оронтой тоо)" id="pin" name="pin" type="password" inputMode="numeric" maxLength={8} autoComplete="new-password" />
      <Field label="PIN кодоо давтана уу" id="pin2" name="pin2" type="password" inputMode="numeric" maxLength={8} autoComplete="new-password" />
      <ErrorText>{error}</ErrorText>
      <Button type="submit" block disabled={busy}>
        {busy ? "Үүсгэж байна…" : "Админ үүсгэх"}
      </Button>
    </form>
  );
}
