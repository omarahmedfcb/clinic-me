// BRANCHES-DESIGN §4.3 on the booking day: each doctor's time in a branch the reader does not cover, as time only. It is already
// excluded from the free hours the drawer offers; listing it says why a doctor with an empty hour cannot be booked into it.
import { useLocale } from "../../i18n/locale-context.tsx";
import type { DayDescription } from "../day-view/day-view-api.ts";

export function BusyElsewhereList({
  days,
  nameOf,
  clinicTime,
}: {
  days: { doctorId: string; day: DayDescription }[];
  nameOf: Map<string, string>;
  /** The drawer's own formatter, so a time here reads exactly as the hours beside it. */
  clinicTime: (iso: string) => string;
}) {
  const { t } = useLocale();
  const entries = days.flatMap(({ doctorId, day }) => (day.busyElsewhere ?? []).map((block) => ({ doctorId, ...block })));
  if (entries.length === 0) return null;

  return (
    <section className="mt-4 border-t border-border pt-3" data-testid="drawer-busy-elsewhere">
      <h3 className="mb-2 text-xs font-medium text-ink-muted">{t("day.busyElsewhere")}</h3>
      <ul className="grid gap-1">
        {entries.map((entry) => (
          <li key={`${entry.doctorId}-${entry.start}`} className="rounded-xl border border-dashed border-border-strong px-3 py-2 text-sm text-ink-muted">
            <span className="numeric me-2 text-xs">{clinicTime(entry.start)} – {clinicTime(entry.end)}</span>
            {nameOf.get(entry.doctorId) ?? ""}
          </li>
        ))}
      </ul>
    </section>
  );
}
