// ATTENDANCE-DESIGN v2 §5: every change behind the grid as the row it is, with who made it and when; a withdrawn row stays listed, struck.
import { useLocale } from "../../i18n/locale-context.tsx";
import { formatDateTime } from "../../i18n/time.ts";
import type { MarkView } from "./attendance-api.ts";
import { useDayText } from "./day-text.ts";

export function MarkHistory({ marks }: { marks: readonly MarkView[] }) {
  const { t, locale } = useLocale();
  const text = useDayText();
  const withdrawn = new Set(marks.filter((m) => m.kind === "WITHDRAW").map((m) => m.withdrawsMarkId));
  const byId = new Map(marks.map((m) => [m.id, m]));
  if (marks.length === 0) return <p className="text-sm text-ink-muted" data-testid="mark-history-empty">{t("attendance.noMarks")}</p>;
  const describe = (m: MarkView) => `${text.mark(m.kind)}${m.state ? ` ${text.state(m.state)}` : ""}${m.requestId ? ` · ${t("attendance.fromRequest")}` : ""}`;
  return (
    <ul className="flex flex-col gap-2 text-sm" data-testid="mark-history">
      {[...marks].reverse().map((mark) => {
        const target = mark.withdrawsMarkId === null ? undefined : byId.get(mark.withdrawsMarkId);
        const what = mark.kind === "WITHDRAW" ? `${text.mark("WITHDRAW")}: ${target === undefined ? "" : describe(target)}` : describe(mark);
        return (
          <li key={mark.id} className={`flex flex-col rounded-lg border border-border px-3 py-2 ${withdrawn.has(mark.id) ? "text-ink-muted line-through" : ""}`} data-testid="mark-row">
            <span className="flex flex-wrap gap-x-2">
              <span className="font-semibold">{what}</span>
              <span className="numeric">{text.date(mark.clinicDate)}</span>
              {mark.at !== null ? <span className="numeric">{text.time(mark.at)}</span> : null}
              {mark.note ? <span>— {mark.note}</span> : null}
            </span>
            <span className="numeric text-xs text-ink-muted">{t("attendance.markedBy").replace("{name}", mark.by).replace("{at}", formatDateTime(mark.createdAt, locale))}</span>
          </li>
        );
      })}
    </ul>
  );
}
