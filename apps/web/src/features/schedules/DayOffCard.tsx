// SCHEDULE-DESIGN §1.3: «إجازة اليوم». Preview how many bookings the day holds and how many patients can be messaged, then confirm:
// the day is blocked, its bookings cancelled with «إجازة الطبيب», and the result says plainly when nobody was messaged.
import { useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../../i18n/refusals.ts";
import { clinicToday } from "../../lib/clinic-clock.ts";
import { declareDayOff, previewDayOff, type DayOffOutcome, type DayOffSummary } from "./schedule-settings-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
const fill = (text: string, values: Record<string, number>) => text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole));

export function DayOffCard({ authFetch, doctorId, onDone }: { authFetch: AuthFetch; doctorId: string; onDone: () => void }) {
  const { t } = useLocale();
  const [date, setDate] = useState(() => clinicToday());
  const [preview, setPreview] = useState<DayOffSummary | null>(null);
  const [done, setDone] = useState<DayOffOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const ask = async () => {
    setBusy(true); setError(null); setDone(null);
    const result = await previewDayOff(authFetch, doctorId, date);
    setBusy(false);
    if (result.ok) setPreview(result.value);
    else { setPreview(null); setError(refusalText(result.refusal, t)); }
  };
  const confirm = async () => {
    setBusy(true); setError(null);
    const result = await declareDayOff(authFetch, doctorId, date);
    setBusy(false);
    setPreview(null);
    if (!result.ok) { setError(refusalText(result.refusal, t)); return; }
    setDone(result.value);
    onDone();
  };

  return (
    <Card title={t("dayOff.title")} subtitle={t("dayOff.subtitle")}>
      <div className="grid gap-3" data-testid="day-off">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-44">
            <TextInput type="date" label={t("dayOff.date")} value={date} min={clinicToday()} data-testid="day-off-date"
              onChange={(event) => { setDate(event.target.value); setPreview(null); setDone(null); }} />
          </div>
          <Button variant="secondary" loading={busy && preview === null} data-testid="day-off-preview" onClick={() => void ask()}>{t("dayOff.preview")}</Button>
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
