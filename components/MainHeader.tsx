"use client";

import AppHeader from "@/components/AppHeader";
import { useStore } from "@/lib/store";

// Дээд цэсний "Захиалга (n)" тоог store-оос уншина.
export default function MainHeader() {
  const { items, user } = useStore();
  return <AppHeader user={user} shopCount={items.filter((s) => !s.got).length} />;
}
