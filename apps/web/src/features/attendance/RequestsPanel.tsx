// ATTENDANCE-DESIGN v2 §4: requests in a tab of the timesheet, pending first. Approval marks the day V or excuses the lateness, by a row
// the grid shows; a rejection needs its note; a decided request shows who decided it.
import { useCallback, useEffect, useState } from "react";
import { Inbox } from "lucide-react";
import { Avatar } from "../../design-system/Avatar.tsx";
import { Button } from "../../design-system/Button.tsx";
import { Card, DataTable, EmptyState, type Column } from "../../design-system/display.tsx";
import { TextInput } from "../../design-system/fields.tsx";
import { Modal } from "../../design-system/overlays.tsx";
import { useToast } from "../../design-system/Toast.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { formatDate, NUMERIC_DATE } from "../../i18n/time.ts";
import { refusalText } from "../platform/refusal-text.ts";
import { decideRequest, loadRequests, type RequestRow } from "./attendance-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
const STATUS_TONE: Record<string, string> = {
  PENDING: "bg-amber-soft text-amber-ink", APPROVED: "bg-success-soft text-success", REJECTED: "bg-danger-soft text-danger",
};

export function RequestsPanel({ authFetch, onDecided, onOpenStaff }: { authFetch: AuthFetch; onDecided: () => void; onOpenStaff?: () => void }) {
  const { t, locale } = useLocale();
  const toast = useToast();
  const [rows, setRows] = useState<RequestRow[] | null>(null);
  const [rejecting, setRejecting] = useState<RequestRow | null>(null);
  const [note, setNote] = useState("");
  const load = useCallback(async () => setRows(await loadRequests(authFetch, true).catch(() => [])), [authFetch]);
  useEffect(() => { void load(); }, [load]);

  async function decide(row: RequestRow, decision: "APPROVED" | "REJECTED", reason?: string): Promise<void> {
    const outcome = await decideRequest(authFetch, row.id, { decision, ...(reason ? { note: reason } : {}) });
    toast.push(outcome.ok ? "success" : "error", outcome.ok ? t(decision === "APPROVED" ? "attendance.requestApproved" : "attendance.requestRejected") : refusalText(t, outcome.code, outcome.params));
    setRejecting(null);
    setNote("");
    void load();
    onDecided();
  }

  const columns: Column<RequestRow>[] = [
    { key: "person", header: t("attendance.person"), render: (r) => (
      <span className="flex items-center gap-2"><Avatar name={r.fullName} src={null} size="sm" /><bdi className="font-semibold">{r.fullName}</bdi></span>
    ) },
    { key: "kind", header: t("attendance.requestKind"), render: (r) => t(`staffPage.request.${r.kind}` as TranslationKey) },
    { key: "date", header: t("attendance.day"), render: (r) => <span className="numeric">{formatDate(r.clinicDate, locale, NUMERIC_DATE)}{r.expectedTime ? ` · ${r.expectedTime}` : ""}</span> },
    { key: "note", header: t("attendance.noteOptional"), render: (r) => r.note ?? "" },
    { key: "status", header: t("attendance.status"), render: (r) => (
      <span className="flex flex-col items-start gap-0.5">
        <span data-testid="request-status" data-status={r.status}
          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_TONE[r.status] ?? STATUS_TONE.PENDING}`}>{t(`staffPage.status.${r.status}` as TranslationKey)}</span>
        {r.decidedBy ? <span className="text-xs text-ink-muted">{r.decidedBy}{r.decisionNote ? ` — ${r.decisionNote}` : ""}</span> : null}
      </span>
    ) },
    { key: "actions", header: "", align: "end", render: (r) => r.status !== "PENDING" ? null : (
      <div className="flex justify-end gap-1">
        <Button size="sm" onClick={() => void decide(r, "APPROVED")} data-testid={`approve-${r.id}`}>{t("attendance.approve")}</Button>
        <Button size="sm" variant="ghost" onClick={() => setRejecting(r)} data-testid={`reject-${r.id}`}>{t("attendance.reject")}</Button>
      </div>
    ) },
  ];
  const ordered = rows === null ? null : [...rows].sort((a, b) => Number(b.status === "PENDING") - Number(a.status === "PENDING"));

  return (
    <>
      <Card title={t("attendance.tab.requests")} icon={Inbox} order={0} padded={false} testId="requests-card">
        {ordered === null ? null : <DataTable banded columns={columns} rows={ordered} rowKey={(r) => r.id} empty={<EmptyState icon={Inbox} title={t("attendance.noRequests")} message={t("attendance.noRequestsHint")}
          action={onOpenStaff === undefined ? undefined : <Button onClick={onOpenStaff} data-testid="requests-open-staff">{t("attendance.tab.staff")}</Button>} />} />}
      </Card>
      <Modal open={rejecting !== null} onOpenChange={(o) => { if (!o) { setRejecting(null); setNote(""); } }} title={t("attendance.reject")}
        footer={<Button variant="danger" disabled={note.trim() === ""} onClick={() => rejecting && void decide(rejecting, "REJECTED", note.trim())} data-testid="reject-confirm">{t("attendance.reject")}</Button>}>
        <TextInput label={t("attendance.rejectNote")} required maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} data-testid="reject-note" />
      </Modal>
    </>
  );
}
