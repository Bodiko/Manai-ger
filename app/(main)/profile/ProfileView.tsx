"use client";

import { useState } from "react";
import { ConfirmDialog, Modal, ModalFooter } from "@/components/Modal";
import PlanDialog from "@/components/PlanDialog";
import DayDialog from "./DayDialog";
import { useStore } from "@/lib/store";
import { addDays, toISODate, useToday } from "@/lib/useToday";
import LogoutButton from "@/components/LogoutButton";
import { Avatar, Button, Card, CardTitle, Field, buttonClass } from "@/components/ui";
import { ROLE_NAMES, WEEKDAYS, familyName, finishTime, type Plan } from "@/lib/mock-data";

type Dialog = { kind: "name" | "plan" } | { kind: "day"; weekday: number } | { kind: "delete"; plan: Plan };

export default function ProfileView() {
  const { user, plans, schedules, rename, deletePlan, avatars, setAvatar } = useStore();
  const today = useToday();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = () => setDialog(null);
  if (!today) return <div aria-busy="true" />;
  const week = schedules[user.id] ?? {};
  const myPlans = plans.filter((p) => p.memberId === user.id).sort((a, b) => a.dayOffset - b.dayOffset || a.from.localeCompare(b.from));

  return (
    <div className="flex flex-col gap-5">
      <Card className="flex flex-wrap items-center gap-4">
        <Avatar name={user.name} size="lg" src={avatars[user.id]} />
        <div className="flex-1">
          <h1 className="text-[22px] font-extrabold">{user.name}</h1>
          <p className="text-[13px] text-muted">
            {ROLE_NAMES[user.role]} · {familyName(user.familyId)}
          </p>
          <div className="mt-1 flex gap-3 text-[13px] font-semibold">
            <label className="cursor-pointer hover:underline focus-within:underline">
              {avatars[user.id] ? "Зураг солих" : "+ Зураг оруулах"}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) setAvatar(file);
                  e.target.value = "";
                }}
              />
            </label>
            {avatars[user.id] && (
              <button type="button" className="text-danger hover:underline" onClick={() => setAvatar(null)}>
                Хасах
              </button>
            )}
          </div>
        </div>
        <div className="flex gap-2.5">
          <Button variant="secondary" type="button" onClick={() => setDialog({ kind: "name" })}>
            Нэр засах
          </Button>
          <LogoutButton className={buttonClass("secondary")} />
        </div>
      </Card>

      <Card>
        <CardTitle eyebrow="Хуваарь" title="7 хоногийн хуваарь" />
        <ul className="mt-2 divide-y divide-soft">
          {WEEKDAYS.map((name, i) => {
            const s = week[i + 1];
            const type = !s ? null : s.place === "off" ? "Амралтын өдөр" : s.place === "school" ? "Хичээлтэй өдөр" : "Ажлын өдөр";
            return (
              <li key={name} className="flex items-center gap-3 py-2">
                <b className="w-[70px] shrink-0 sm:w-[90px]">{name}</b>
                <span className={`hidden w-[150px] shrink-0 sm:block ${type ? "" : "text-muted"}`}>{type ?? "Оруулаагүй"}</span>
                <span className="flex-1 font-semibold">{s && s.place !== "off" ? [s.start, finishTime(s)].filter(Boolean).join("–") || "Цаг оруулаагүй" : s ? "—" : ""}</span>
                {s?.place === "school" && <span className="hidden text-muted sm:block">{s.lessons.length} хичээл</span>}
                <Button variant={s ? "secondary" : "primary"} type="button" className="h-8 px-3 text-[13px]" onClick={() => setDialog({ kind: "day", weekday: i + 1 })}>
                  {s ? "Засах" : "Оруулах"}
                </Button>
              </li>
            );
          })}
        </ul>
      </Card>

      <Card>
        <CardTitle eyebrow="Төлөвлөгөө" title="Тарсны дараах ажил" />
        <ul className="mt-2 divide-y divide-soft">
          {myPlans.length === 0 && <li className="py-2.5 text-muted">Төлөвлөгөө алга.</li>}
          {myPlans.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
              <b className="w-[140px] whitespace-nowrap">{p.dayOffset === 0 ? "Өнөөдөр" : p.dayOffset === 1 ? "Маргааш" : toISODate(addDays(today, p.dayOffset))}</b>
              <span className="w-[100px] font-semibold">
                {p.from}
                {p.to && `–${p.to}`}
              </span>
              <span className="flex-1">{p.text}</span>
              <button type="button" onClick={() => setDialog({ kind: "delete", plan: p })} className="text-[13px] font-semibold text-danger hover:underline">
                Устгах
              </button>
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => setDialog({ kind: "plan" })} className="mt-1 text-[13px] font-semibold hover:underline">
          + Тарсны дараах ажил нэмэх
        </button>
      </Card>

      {dialog?.kind === "day" && <DayDialog weekday={dialog.weekday} onClose={close} />}
      {dialog?.kind === "plan" && <PlanDialog today={today} onClose={close} />}
      {dialog?.kind === "delete" && (
        <ConfirmDialog title="Төлөвлөгөө устгах уу?" text={dialog.plan.text} onClose={close} onConfirm={() => deletePlan(dialog.plan.id)} />
      )}
      {dialog?.kind === "name" && (
        <Modal title="Нэр засах" onClose={close} size="sm">
          <form onSubmit={(event) => {
            event.preventDefault();
            const name = String(new FormData(event.currentTarget).get("name")).trim();
            if (!name) return;
            rename(name);
            close();
          }}>
            <Field id="profile-name" name="name" label="Харагдах нэр" defaultValue={user.name} required pattern=".*\S.*" title="Нэрээ оруулна уу." />
            <ModalFooter onCancel={close} />
          </form>
        </Modal>
      )}
    </div>
  );
}
