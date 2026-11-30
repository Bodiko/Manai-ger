"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { logout } from "@/lib/auth-api";

// Гарах: session-ийг устгаад /login руу шилжинэ (1-р долоо хоног · Гишүүн 3).
export default function LogoutButton({ className }: { className: string }) {
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);

  async function signOut() {
    setLeaving(true);
    try {
      await logout();
    } finally {
      router.replace("/login");
      router.refresh();
    }
  }

  return (
    <button type="button" onClick={signOut} disabled={leaving} className={className}>
      Гарах
    </button>
  );
}
