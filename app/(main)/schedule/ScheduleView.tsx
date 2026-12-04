"use client";

import { useState } from "react";
import { Avatar, Card } from "@/components/ui";
import { ROLE_NAMES, WEEKDAYS, finishTime, weekdayOf } from "@/lib/mock-data";
import { useStore } from "@/lib/store";
import { useToday } from "@/lib/useToday";

export default function ScheduleView() {
  const today = useToday();
  const [selection, select] = useState<number | null>(null);
  const { user, members, schedules, avatars } = useStore();
  if (!today) return <div aria-busy="true" />;
  const weekday = selection ?? weekdayOf(today);
  const family = members.filter((member) => member.familyId !== null && member.familyId === user.familyId);

  return (
    <div className="grid gap-5">
      <h1 className="text-[26px] font-extrabold">Гэр бүлийн хуваарь</h1>
      <div role="group" aria-label="Гараг сонгох" className="flex flex-wrap gap-2">
        {WEEKDAYS.map((name, i) => (
          <button key={name} type="button" aria-pressed={weekday === i + 1} onClick={() => select(i + 1)}
            className="rounded-full border border-line bg-white px-3 py-1.5 text-sm font-semibold aria-pressed:bg-dark aria-pressed:text-white">
            {name}
          </button>
        ))}
      </div>
      <Card>
        <h2 className="text-xl font-bold">{WEEKDAYS[weekday - 1]} гарагт хэн хэзээ тарах вэ?</h2>
        <ul className="mt-3 divide-y divide-soft">
          {family.map((member) => {
            const day = schedules[member.id]?.[weekday];
            const end = finishTime(day);
            const status = !day ? "Хуваарь оруулаагүй" : day.place === "off" ? "Амралтын өдөр"
              : end ? `${end} · ${day.place === "school" ? "Хичээл тарна" : "Ажил тарна"}` : "Тарах цаг оруулаагүй";
            return (
              <li key={member.id} className="flex items-center gap-3 py-3">
                <Avatar name={member.name} src={avatars[member.id]} />
                <div className="min-w-0 flex-1"><b>{member.name}</b><div className="text-xs text-muted">{ROLE_NAMES[member.role]}</div></div>
                <span className="text-right text-sm font-semibold">{status}</span>
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
