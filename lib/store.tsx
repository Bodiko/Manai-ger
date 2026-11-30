"use client";

// Хуудсууд хооронд хуваалцах ЖИШЭЭ төлөв (гэрийн ажил, хийсэн тэмдэглэл, захиалга).
// Хуудас дахин ачаалахад анхны жишээ өгөгдөл рүү буцна.
// TODO(Гишүүн 2, 3): энэ файлын функц бүрийг Supabase-ийн уншилт/бичилтээр солино
//   chores, chore_days, chore_done, shopping хүснэгтүүд.

import { createContext, useContext, useRef, useState, useSyncExternalStore } from "react";
import {
  chores as initialChores, shopping as initialShopping, schedules as initialSchedules,
  plans as initialPlans, members as initialMembers, currentUser, type Member, type Plan,
  type DaySchedule, type Chore, type ShoppingItem,
} from "@/lib/mock-data";
import { readDemoMember } from "@/lib/demo-member";

const subscribeToLogin = () => () => {};
const serverMember = () => currentUser;

export type ChoreInput = Pick<Chore, "title" | "mode" | "days" | "onceOffset">;

type Store = {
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
  items: ShoppingItem[];
  addChores: (input: ChoreInput, memberIds: number[]) => void;
  updateChore: (id: number, input: ChoreInput & { memberId: number | null }) => void;
  deleteChore: (id: number) => void;
  toggleDone: (choreId: number, dayOffset: number, by: number) => void;
  addItem: (text: string, qty: string, by: number) => void;
  toggleGot: (id: number, by: number, at: string) => void;
  deleteItem: (id: number) => void;
  clearGot: () => void;
};

const StoreContext = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const nextId = useRef(1000);
  const [chores, setChores] = useState<Chore[]>(initialChores);
  const [doneBy, setDoneBy] = useState<Record<string, number>>({ "14|0": 2 });
  const [items, setItems] = useState<ShoppingItem[]>(initialShopping);

  const signedIn = useSyncExternalStore(subscribeToLogin, readDemoMember, serverMember);
  const [members, setMembers] = useState(initialMembers);
  const user = members.find((m) => m.id === signedIn.id) ?? signedIn;
  const [schedules, setSchedules] = useState(initialSchedules);
  const [plans, setPlans] = useState(initialPlans);

  const store: Store = {
    user, members, schedules, plans,
    memberName: (id) => members.find((m) => m.id === id)?.name ?? "—",
    rename(name) {
      setMembers((prev) => prev.map((m) => m.id === user.id ? { ...m, name } : m));
    },
    saveDay(weekday, day) {
      setSchedules((prev) => ({ ...prev, [user.id]: { ...prev[user.id], [weekday]: day } }));
    },
    addPlan(plan) {
      const added = { ...plan, id: ++nextId.current, memberId: user.id };
      setPlans((prev) => [...prev, added]);
    },
    deletePlan(id) {
      setPlans((prev) => prev.filter((p) => p.id !== id || p.memberId !== user.id));
    },
    chores,
    doneBy,
    items,
    addChores(input, memberIds) {
      // Сонгосон гишүүн бүрт тусдаа ажил үүснэ (UC10).
      const created = memberIds.map((memberId) => ({ ...input, id: ++nextId.current, memberId }));
      setChores((prev) => [...prev, ...created]);
    },
    updateChore(id, input) {
      setChores((prev) => prev.map((c) => (c.id === id ? { ...c, ...input } : c)));
    },
    deleteChore(id) {
      setChores((prev) => prev.filter((c) => c.id !== id));
      setDoneBy((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => !k.startsWith(`${id}|`))));
    },
    toggleDone(choreId, dayOffset, by) {
      const key = `${choreId}|${dayOffset}`;
      setDoneBy((prev) => {
        const next = { ...prev };
        if (key in next) delete next[key];
        else next[key] = by;
        return next;
      });
    },
    addItem(text, qty, by) {
      setItems((prev) => [...prev, { id: ++nextId.current, text, qty, orderedBy: by, got: false }]);
    },
    toggleGot(id, by, at) {
      setItems((prev) =>
        prev.map((s) =>
          s.id !== id ? s : s.got ? { ...s, got: false, gotBy: null, gotAt: undefined } : { ...s, got: true, gotBy: by, gotAt: at },
        ),
      );
    },
    deleteItem(id) {
      setItems((prev) => prev.filter((s) => s.id !== id));
    },
    clearGot() {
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
