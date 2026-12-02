// «حجز إجازة» (ruled 2026-11-26): the first block of the schedule settings, outside the folding sections. A start and an end date with the
// day count shown, a preview of the bookings it cancels, then one confirm: every day blocked and every booking cancelled as the doctor's leave.
import { useState } from "react";
import { Plane } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../../i18n/refusals.ts";
import { clinicToday } from "../../lib/clinic-clock.ts";
import { declareDayOff, previewDayOff, type DayOffOutcome, type DayOffSummary } from "./schedule-settings-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
const fill = (text: string, values: Record<string, number>) => text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole));
const DAY_MS = 86_400_000;
export const leaveDayCount = (from: string, to: string): number =>
  to < from ? 0 : Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;

export function LeaveBooking({ authFetch, doctorId, onDone }: { authFetch: AuthFetch; doctorId: string; onDone: () => void }) {
  const { t } = useLocale();
  const [from, setFrom] = useState(() => clinicToday());
  const [to, setTo] = useState(() => clinicToday());
  const [preview, setPreview] = useState<DayOffSummary | null>(null);
  const [done, setDone] = useState<DayOffOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const days = leaveDayCount(from, to);
  const reset = () => { setPreview(null); setDone(null); setError(null); };

  const ask = async () => {
    setBusy(true); reset();
    const result = await previewDayOff(authFetch, doctorId, from, to);
    setBusy(false);
    if (result.ok) setPreview(result.value);
    else setError(refusalText(result.refusal, t));
  };
  const confirm = async () => {
    setBusy(true); setError(null);
    const result = await declareDayOff(authFetch, doctorId, from, to);
    setBusy(false);
    setPreview(null);
    if (!result.ok) { setError(refusalText(result.refusal, t)); return; }
    setDone(result.value);
    onDone();
  };

  return (
    <Card title={t("dayOff.title")} subtitle={t("dayOff.subtitle")} icon={Plane} order={0}>
      <div className="grid gap-3" data-testid="day-off">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-44">
            <TextInput type="date" label={t("dayOff.from")} value={from} min={clinicToday()} data-testid="day-off-from"
              onChange={(e) => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value); reset(); }} />
          </div>
          <div className="w-44">
            <TextInput type="date" label={t("dayOff.to")} value={to} min={from} data-testid="day-off-to" onChange={(e) => { setTo(e.target.value); reset(); }} />
          </div>
          <p className="numeric pb-2 text-sm text-ink" data-testid="day-off-days">{fill(t("dayOff.days"), { d: days })}</p>
          <Button variant="secondary" disabled={days === 0} loading={busy && preview === null} data-testid="day-off-preview" onClick={() => void ask()}>{t("dayOff.preview")}</Button>
        </div>
        {preview !== null && (
          <div className="grid gap-2 rounded-lg border border-warning bg-warning-soft p-3 text-sm text-ink" data-testid="day-off-summary">
            <p>{fill(t("dayOff.summary"), { n: preview.bookings, m: preview.willMessage, k: preview.cannotMessage })}</p>
            {!preview.connected && <p className="text-warning">{t("dayOff.notConnected")}</p>}
            <div><Button variant="danger" loading={busy} data-testid="day-off-confirm" onClick={() => void confirm()}>{t("dayOff.confirm")}</Button></div>
          </div>
        )}
        {done !== null && (
          <p role="status" className="rounded-lg bg-success-soft p-3 text-sm text-success" data-testid="day-off-done">
            {fill(t("dayOff.done"), { n: done.cancelled, m: done.messaged })}{done.messaged === 0 && ` ${t("dayOff.nobodyMessaged")}`}
          </p>
        )}
        {error !== null && <p role="alert" className="text-sm text-danger" data-testid="day-off-error">{error}</p>}
      </div>
    </Card>
  );
}
