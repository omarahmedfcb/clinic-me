// ATTENDANCE-DESIGN v2 §1-2: staff registered by the admin with no login (name, WhatsApp, branch, shift, rest day, active), and each one's
// personal link: issued and copied now, since it cannot be shown again; WhatsApp waits on its template; the enrolled face is viewed or cleared.
import { useCallback, useEffect, useState } from "react";
import { UserPlus, Users } from "lucide-react";
import { Avatar } from "../../design-system/Avatar.tsx";
import { Button } from "../../design-system/Button.tsx";
import { Card, DataTable, EmptyState, type Column } from "../../design-system/display.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { Drawer } from "../../design-system/overlays.tsx";
import { useToast } from "../../design-system/Toast.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { refusalText } from "../platform/refusal-text.ts";
import { clearFace, createStaff, facePhoto, issueLink, loadStaff, sendLink, updateStaff, type Point, type StaffRow } from "./attendance-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const;
interface Draft { id: string | null; fullName: string; whatsapp: string; branchId: string; shiftStart: string; shiftEnd: string; restWeekday: string; active: boolean }

export function StaffRecordsPanel({ authFetch, branches }: { authFetch: AuthFetch; branches: readonly Point[] }) {
  const { t } = useLocale();
  const toast = useToast();
  const [rows, setRows] = useState<StaffRow[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [issued, setIssued] = useState<{ name: string; url: string } | null>(null);
  const [face, setFace] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => setRows(await loadStaff(authFetch).catch(() => [])), [authFetch]);
  useEffect(() => { void load(); }, [load]);

  const weekday = (day: number) => t(`attendance.weekday.${day}` as TranslationKey);
  const blank = (): Draft => ({ id: null, fullName: "", whatsapp: "", branchId: branches[0]?.branchId ?? "", shiftStart: "09:00", shiftEnd: "17:00", restWeekday: "5", active: true });
  const open = (row: StaffRow): Draft => ({ id: row.id, fullName: row.fullName, whatsapp: row.whatsappE164, branchId: row.branchId, shiftStart: row.shiftStart, shiftEnd: row.shiftEnd,
    restWeekday: String(row.restWeekday), active: row.active });

  async function save(): Promise<void> {
    if (draft === null) return;
    if (draft.fullName.trim() === "" || draft.whatsapp.trim() === "" || draft.shiftEnd <= draft.shiftStart) return toast.push("error", t("attendance.staffInvalid"));
    setBusy(true);
    const body = { fullName: draft.fullName.trim(), whatsapp: draft.whatsapp.trim(), shiftStart: draft.shiftStart, shiftEnd: draft.shiftEnd, restWeekday: Number(draft.restWeekday) };
    const outcome = draft.id === null ? await createStaff(authFetch, { ...body, branchId: draft.branchId }) : await updateStaff(authFetch, draft.id, { ...body, active: draft.active });
    setBusy(false);
    if (outcome.ok) { setDraft(null); toast.push("success", t("attendance.staffSaved")); } else toast.push("error", refusalText(t, outcome.code, outcome.params));
    void load();
  }
  async function link(row: StaffRow): Promise<void> {
    const outcome = await issueLink(authFetch, row.id);
    if (!outcome.ok) return toast.push("error", refusalText(t, outcome.code, outcome.params));
    setIssued({ name: row.fullName, url: `${window.location.origin}${outcome.value.path}` });
    void load();
  }
  async function whatsapp(row: StaffRow): Promise<void> {
    const outcome = await sendLink(authFetch, row.id);
    toast.push("info", outcome.ok ? t(`attendance.whatsapp.${outcome.value.state}` as TranslationKey) : refusalText(t, outcome.code, outcome.params));
  }
  async function viewFace(row: StaffRow): Promise<void> { setFace(await facePhoto(authFetch, row.id)); }
  async function resetFace(row: StaffRow): Promise<void> {
    const outcome = await clearFace(authFetch, row.id);
    toast.push(outcome.ok ? "success" : "error", outcome.ok ? t("attendance.faceCleared") : refusalText(t, outcome.code, outcome.params));
    void load();
  }

  const columns: Column<StaffRow>[] = [
    { key: "name", header: t("attendance.person"), render: (r) => (
      <span className="flex items-center gap-2"><Avatar name={r.fullName} src={null} size="sm" />
        <bdi className={r.active ? "font-semibold" : "text-ink-muted line-through"}>{r.fullName}</bdi></span>
    ) },
    { key: "branch", header: t("attendance.branch"), render: (r) => r.branchName },
    { key: "phone", header: t("attendance.whatsappNumber"), render: (r) => <span className="numeric" dir="ltr">{r.whatsappE164}</span> },
    { key: "shift", header: t("attendance.shift"), render: (r) => <span className="numeric" dir="ltr">{r.shiftStart} – {r.shiftEnd}</span> },
    { key: "rest", header: t("attendance.restDay"), render: (r) => weekday(r.restWeekday) },
    { key: "link", header: t("attendance.link"), render: (r) => r.link === null ? <span className="text-warning">{t("attendance.noLink")}</span>
      : r.link.bound ? t("attendance.linkBound") : t("attendance.linkWaiting") },
    { key: "face", header: t("attendance.face"), render: (r) => r.enrolled
      ? <Button variant="ghost" size="sm" onClick={() => void viewFace(r)} data-testid={`face-${r.id}`}>{t("attendance.faceView")}</Button> : t("attendance.faceNone") },
    { key: "actions", header: "", align: "end", render: (r) => (
      <div className="flex flex-wrap justify-end gap-1">
        <Button variant="secondary" size="sm" disabled={!r.active} onClick={() => void link(r)} data-testid={`link-${r.id}`}>{r.link === null ? t("attendance.linkIssue") : t("attendance.linkReissue")}</Button>
        <Button variant="ghost" size="sm" onClick={() => void whatsapp(r)} data-testid={`whatsapp-${r.id}`}>{t("attendance.linkWhatsApp")}</Button>
        {r.enrolled ? <Button variant="ghost" size="sm" onClick={() => void resetFace(r)} data-testid={`face-clear-${r.id}`}>{t("attendance.faceClear")}</Button> : null}
        <Button variant="ghost" size="sm" onClick={() => setDraft(open(r))} data-testid={`staff-edit-${r.id}`}>{t("attendance.edit")}</Button>
      </div>
    ) },
  ];

  return (
    <div className="flex flex-col gap-3">
      {issued !== null ? (
        <div className="flex flex-col gap-2 rounded-card border border-amber/30 bg-amber-soft p-4 text-sm shadow-card" role="status" data-testid="link-issued">
          <span className="font-semibold">{t("attendance.linkFor").replace("{name}", issued.name)}</span>
          <code className="break-all rounded bg-surface px-2 py-1 text-xs" dir="ltr" data-testid="link-url">{issued.url}</code>
          <span className="text-xs">{t("attendance.linkOnce")}</span>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => void navigator.clipboard?.writeText(issued.url).then(() => toast.push("success", t("attendance.linkCopied")))} data-testid="link-copy">{t("attendance.linkCopy")}</Button>
            <Button size="sm" variant="ghost" onClick={() => setIssued(null)}>{t("attendance.close")}</Button>
          </div>
        </div>
      ) : null}
      <Card title={t("attendance.tab.staff")} icon={Users} order={0} padded={false} testId="staff-card"
        actions={<Button icon={<UserPlus size={16} aria-hidden="true" />} onClick={() => setDraft(blank())} data-testid="staff-add">{t("attendance.addStaff")}</Button>}>
        {rows === null ? null : <DataTable banded columns={columns} rows={rows} rowKey={(r) => r.id}
          empty={<EmptyState icon={Users} title={t("attendance.noStaff")} message={t("attendance.noStaffHint")}
            action={<Button onClick={() => setDraft(blank())} data-testid="staff-add-empty">{t("attendance.addStaff")}</Button>} />} />}
      </Card>
      {face !== null ? (
        <Drawer open onOpenChange={(o) => { if (!o) { URL.revokeObjectURL(face); setFace(null); } }} title={t("attendance.face")}>
          <img src={face} alt="" className="w-full rounded-xl" data-testid="face-photo" />
        </Drawer>
      ) : null}
      {draft !== null ? (
        <Drawer open onOpenChange={(o) => { if (!o) setDraft(null); }} title={draft.id === null ? t("attendance.addStaff") : draft.fullName}
          footer={<div className="flex justify-end"><Button loading={busy} onClick={() => void save()} data-testid="staff-save">{t("attendance.save")}</Button></div>}>
          <div className="flex flex-col gap-3" data-testid="staff-drawer">
            <TextInput label={t("attendance.person")} required maxLength={120} value={draft.fullName} onChange={(e) => setDraft({ ...draft, fullName: e.target.value })} data-testid="staff-name" />
            <TextInput label={t("attendance.whatsappNumber")} required type="tel" inputMode="tel" numeric value={draft.whatsapp} onChange={(e) => setDraft({ ...draft, whatsapp: e.target.value })} data-testid="staff-whatsapp" />
            {draft.id === null ? <Select label={t("attendance.branch")} value={draft.branchId} onChange={(e) => setDraft({ ...draft, branchId: e.target.value })}
              options={branches.map((b) => ({ value: b.branchId, label: b.name }))} data-testid="staff-branch" /> : null}
            <div className="flex gap-2">
              <TextInput label={t("attendance.shiftStart")} type="time" value={draft.shiftStart} onChange={(e) => setDraft({ ...draft, shiftStart: e.target.value })} data-testid="staff-shift-start" />
              <TextInput label={t("attendance.shiftEnd")} type="time" value={draft.shiftEnd} onChange={(e) => setDraft({ ...draft, shiftEnd: e.target.value })} data-testid="staff-shift-end" />
            </div>
            <Select label={t("attendance.restDay")} value={draft.restWeekday} onChange={(e) => setDraft({ ...draft, restWeekday: e.target.value })}
              options={WEEKDAYS.map((d) => ({ value: String(d), label: weekday(d) }))} data-testid="staff-rest" />
            {draft.id !== null ? (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} data-testid="staff-active" />
                {t("attendance.active")}
              </label>
            ) : null}
          </div>
        </Drawer>
      ) : null}
    </div>
  );
}
