"use client";

import AppHeader from "@/components/AppHeader";
import { useStore } from "@/lib/store";

// Дээд цэсний "Захиалга (n)" тоог store-оос уншина.
// Supabase-ийн алдааг (жишээ нь эрхгүй үйлдэл) цэсний доор харуулна.
export default function MainHeader() {
  const { items, user, error, clearError, avatars } = useStore();
  return (
    <>
      <AppHeader user={user} shopCount={items.filter((s) => !s.got).length} avatarUrl={avatars[user.id]} />
      {error && (
        <div role="alert" className="border-b border-danger/30 bg-danger/10">
          <div className="mx-auto flex max-w-[960px] items-start gap-3 px-4 py-2.5 text-[14px] font-semibold text-danger">
            <span className="flex-1">{error}</span>
            <button type="button" onClick={clearError} aria-label="Алдааг хаах" className="text-[20px] leading-none hover:opacity-70">
              ×
            </button>
          </div>
        </div>
      )}
    </>
  );
}
