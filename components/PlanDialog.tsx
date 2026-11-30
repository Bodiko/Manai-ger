"use client";

import { useState, type FormEvent } from "react";
import { Modal, ModalFooter } from "@/components/Modal";
import { ErrorText, Field } from "@/components/ui";
import { useStore } from "@/lib/store";
import { addDays, offsetFromISO, toISODate } from "@/lib/useToday";

export default function PlanDialog({ today, offset = 0, onClose }: { today: Date; offset?: number; onClose: () => void }) {
  const { addPlan } = useStore();
  const [error, setError] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const dayOffset = offsetFromISO(String(data.get("date")), today);
    const from = String(data.get("from"));
    const to = String(data.get("to"));
    const text = String(data.get("text")).trim();
    if (dayOffset === null || !from || !text) return setError("Огноо, эхлэх цаг, ажлын нэрээ оруулна уу.");
    if (to && to <= from) return setError("Дуусах цаг эхлэх цагаас хойш байна.");
    addPlan({ dayOffset, from, to, text });
    onClose();
  }

  return (
    <Modal title="Тарсны дараах ажил нэмэх" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="grid gap-4">
          <Field id="plan-text" name="text" label="Ажлын нэр" required />
          <Field id="plan-date" name="date" type="date" label="Огноо" defaultValue={toISODate(addDays(today, offset))} required />
          <div className="grid grid-cols-2 gap-3">
            <Field id="plan-from" name="from" type="time" label="Эхлэх цаг" required />
            <Field id="plan-to" name="to" type="time" label="Дуусах цаг (заавал биш)" />
          </div>
          <ErrorText>{error}</ErrorText>
        </div>
        <ModalFooter onCancel={onClose} submitLabel="Нэмэх" />
      </form>
    </Modal>
  );
}
