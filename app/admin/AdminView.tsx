"use client";

import { useState } from "react";
import AppHeader from "@/components/AppHeader";
import LogoutButton from "@/components/LogoutButton";
import { ConfirmDialog, Modal, ModalFooter } from "@/components/Modal";
import { Avatar, Button, Card, ErrorText, Field, Tag, buttonClass } from "@/components/ui";
import { ROLE_NAMES } from "@/lib/mock-data";
import { useAdmin, type AdminFamily, type AdminMember } from "./useAdmin";

type Dialog =
  | { kind: "name" }
  | { kind: "family" }
  | { kind: "member"; family: AdminFamily }
  | { kind: "pin"; member: AdminMember }
  | { kind: "delete"; member: AdminMember }
  | null;

// Админ (UC08, UC09, UC12, UC13): гэр бүл нэмэх, гишүүн үүсгэх, PIN шинэчлэх, бүртгэл устгах.
// Дизайн: prototype/index.html-ийн «Админ» дэлгэц, wireframe 13–16.
export default function AdminView() {
  const admin = useAdmin();
  const { me, families, loading, error } = admin;
  const [dialog, setDialog] = useState<Dialog>(null);
  const close = () => setDialog(null);
  const memberCount = admin.members.length;

  return (
    <>
      <AppHeader user={{ id: 0, username: me.username, name: me.name, role: "admin", familyId: null, hasPin: true }} shopCount={0} />
      {error && (
        <div role="alert" className="border-b border-danger/30 bg-danger/10">
          <div className="mx-auto flex max-w-[960px] items-start gap-3 px-4 py-2.5 text-[14px] font-semibold text-danger">
            <span className="flex-1">{error}</span>
            <button type="button" onClick={admin.clearError} aria-label="Алдааг хаах" className="text-[20px] leading-none hover:opacity-70">
              ×
            </button>
          </div>
        </div>
      )}

      <main className="mx-auto flex max-w-[960px] flex-col gap-5 px-4 pt-8 pb-16" aria-busy={loading}>
        <Card className="flex flex-wrap items-center gap-4">
          <Avatar name={me.name || "А"} size="lg" />
          <div className="flex-1">
            <div className="text-[11px] font-bold uppercase tracking-wide text-muted">Админ</div>
            <h1 className="text-[22px] font-extrabold">{me.name || "…"}</h1>
            <p className="text-[13px] text-muted">
              {families.length} гэр бүл · {memberCount} гишүүн
            </p>
          </div>
          <div className="flex gap-2.5">
            <Button variant="secondary" type="button" onClick={() => setDialog({ kind: "name" })}>
              Нэр засах
            </Button>
            <LogoutButton className={buttonClass("secondary")} />
          </div>
        </Card>

        <div>
          <Button type="button" onClick={() => setDialog({ kind: "family" })}>
            + Гэр бүл нэмэх
          </Button>
        </div>

        {loading ? (
          <Card>
            <p className="text-muted">Ачаалж байна…</p>
          </Card>
        ) : families.length === 0 ? (
          <Card>
            <p className="text-muted">Гэр бүл бүртгэгдээгүй байна. Эхлээд гэр бүл нэмнэ үү.</p>
          </Card>
        ) : (
          families.map((f) => {
            const list = admin.membersOf(f.id);
            return (
              <Card key={f.id}>
                <div className="flex flex-wrap items-start justify-between gap-3 pb-3">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wide text-muted">Гэр бүл</div>
                    <h2 className="mt-0.5 text-[19px] font-bold">{f.name}</h2>
                  </div>
                  <Button variant="secondary" type="button" className="h-9 px-3 text-[13px]" onClick={() => setDialog({ kind: "member", family: f })}>
                    + Гишүүн үүсгэх
                  </Button>
                </div>
                <ul className="divide-y divide-soft border-t border-soft">
                  {list.length === 0 && <li className="py-3 text-muted">Гишүүн алга.</li>}
                  {list.map((m) => (
                    <li key={m.id} className="flex flex-wrap items-center gap-3 py-2.5">
                      <Avatar name={m.name} />
                      <div className="min-w-[140px] flex-1">
                        <div className="font-semibold">{m.name}</div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
                          <span>{ROLE_NAMES[m.role]}</span>
                          <span>·</span>
                          <span className="font-mono text-[12px]">{m.username}</span>
                          {!m.hasPin && <Tag>PIN үүсгээгүй</Tag>}
                        </div>
                      </div>
                      <div className="flex gap-4">
                        <button
                          type="button"
                          disabled={!m.hasPin}
                          onClick={() => setDialog({ kind: "pin", member: m })}
                          className="text-[13px] font-semibold hover:underline disabled:text-muted disabled:no-underline"
                        >
                          PIN шинэчлэх
                        </button>
                        <button type="button" onClick={() => setDialog({ kind: "delete", member: m })} className="text-[13px] font-semibold text-danger hover:underline">
                          Устгах
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
            );
          })
        )}
      </main>

      {dialog?.kind === "name" && <NameDialog current={me.name} onSave={admin.rename} onClose={close} />}
      {dialog?.kind === "family" && <FamilyDialog onSave={admin.addFamily} onClose={close} />}
      {dialog?.kind === "member" && <MemberDialog family={dialog.family} onSave={admin.createMember} onClose={close} />}
      {dialog?.kind === "pin" && (
        <ConfirmDialog
          title="PIN шинэчлэх үү?"
          text={`${dialog.member.name}-ийн PIN код арилна. Дараа нэвтрэхдээ шинээр үүсгэнэ.`}
          confirmLabel="Арилгах"
          onConfirm={() => admin.resetPin(dialog.member.id)}
          onClose={close}
        />
      )}
      {dialog?.kind === "delete" && (
        <ConfirmDialog
          title="Бүртгэл устгах уу?"
          text={`${dialog.member.name}-ийн бүртгэл хуваарь, төлөвлөгөөний хамт устна. Буцаах боломжгүй.`}
          onConfirm={() => admin.deleteMember(dialog.member.id)}
          onClose={close}
        />
      )}
    </>
  );
}

function NameDialog({ current, onSave, onClose }: { current: string; onSave: (name: string) => void; onClose: () => void }) {
  const [error, setError] = useState("");
  return (
    <Modal title="Нэр засах" onClose={onClose} size="sm">
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const name = String(new FormData(e.currentTarget).get("name") ?? "").trim();
          if (!name) return setError("Нэрээ бичнэ үү");
          onSave(name);
          onClose();
        }}
      >
        <Field label="Нэр" id="admin-name" name="name" defaultValue={current} autoComplete="name" autoFocus />
        <div className="mt-3">
          <ErrorText>{error}</ErrorText>
        </div>
        <ModalFooter onCancel={onClose} />
      </form>
    </Modal>
  );
}

function FamilyDialog({ onSave, onClose }: { onSave: (name: string) => Promise<string>; onClose: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Гэр бүл нэмэх" onClose={onClose} size="sm">
      <form
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const err = await onSave(String(new FormData(e.currentTarget).get("name") ?? ""));
          setBusy(false);
          if (err) return setError(err);
          onClose();
        }}
      >
        <Field label="Гэр бүлийн нэр" id="family-name" name="name" placeholder="Жишээ нь: Батын гэр" autoComplete="off" autoFocus />
        <div className="mt-3">
          <ErrorText>{error}</ErrorText>
        </div>
        <ModalFooter onCancel={onClose} submitLabel={busy ? "Нэмж байна…" : "Нэмэх"} />
      </form>
    </Modal>
  );
}

function MemberDialog({
  family,
  onSave,
  onClose,
}: {
  family: AdminFamily;
  onSave: (m: { familyId: number; username: string; name: string; role: "parent" | "child" }) => Promise<string>;
  onClose: () => void;
}) {
  const [role, setRole] = useState<"parent" | "child">("child");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Гишүүн үүсгэх" sub={family.name} onClose={onClose} size="sm">
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          setBusy(true);
          const err = await onSave({
            familyId: family.id,
            name: String(data.get("name") ?? ""),
            username: String(data.get("username") ?? ""),
            role,
          });
          setBusy(false);
          if (err) return setError(err);
          onClose();
        }}
      >
        <Field label="Нэр" id="member-name" name="name" placeholder="Жишээ нь: Түвшин" autoComplete="off" autoFocus />
        <Field
          label="Нэвтрэх нэр (латин)"
          id="member-username"
          name="username"
          placeholder="Жишээ нь: bat_tuvshin"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
        />
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-semibold">Үүрэг</legend>
          <div className="flex h-10 overflow-hidden rounded-md border border-line bg-white">
            {(["parent", "child"] as const).map((r) => (
              <label key={r} className={`flex flex-1 cursor-pointer items-center justify-center text-[14px] font-semibold ${role === r ? "bg-dark text-white" : "hover:bg-bg"}`}>
                <input type="radio" name="role" value={r} checked={role === r} onChange={() => setRole(r)} className="sr-only" />
                {ROLE_NAMES[r]}
              </label>
            ))}
          </div>
        </fieldset>
        <p className="text-[13px] text-muted">PIN-гүй үүснэ. Гишүүн анх нэвтрэхдээ PIN-ээ өөрөө үүсгэнэ.</p>
        <ErrorText>{error}</ErrorText>
        <ModalFooter onCancel={onClose} submitLabel={busy ? "Үүсгэж байна…" : "Үүсгэх"} />
      </form>
    </Modal>
  );
}
