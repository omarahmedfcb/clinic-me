// ATTENDANCE-DESIGN v2 §5: an Excel-like grid, staff in rows and the month's days in columns, each cell one letter in its tone with
// overtime as a dark-green badge and a mark for a face that did not match; a column header marks or unmarks the branch's holiday.
import { useLocale } from "../../i18n/locale-context.tsx";
import { inForce, type Cell, type MarkView, type StaffMonth } from "./attendance-api.ts";
import { LETTER_TONE, useDayText } from "./day-text.ts";

interface Props {
  rows: readonly StaffMonth[];
  days: readonly string[];
  editable: boolean;
  onOpenCell: (row: StaffMonth, cell: Cell) => void;
  onToggleHoliday: (date: string, existing: MarkView | null) => void;
}

export function branchHoliday(rows: readonly StaffMonth[], date: string): MarkView | null {
  return inForce(rows[0]?.marks ?? []).find((m) => m.staffMemberId === null && m.kind === "HOLIDAY" && m.clinicDate === date) ?? null;
}

export function TimesheetGrid({ rows, days, editable, onOpenCell, onToggleHoliday }: Props) {
  const { t } = useLocale();
  const text = useDayText();
  return (
    <div className="max-w-full overflow-x-auto rounded-xl border border-border bg-surface" data-testid="timesheet-grid">
      <table className="min-w-full border-collapse text-xs">
        <thead>
          <tr className="bg-surface-sunken" data-testid="grid-head">
            <th className="sticky start-0 z-10 bg-surface-sunken px-2 py-1.5 text-start font-semibold text-ink-muted">{t("attendance.person")}</th>
            {days.map((date) => {
              const holiday = branchHoliday(rows, date);
              return (
                <th key={date} className={`border-s border-border px-0.5 py-1 font-normal ${holiday ? "bg-primary-soft" : ""}`}>
                  <button type="button" disabled={!editable || rows.length === 0} onClick={() => onToggleHoliday(date, holiday)} data-testid={`day-${date}`}
                    title={holiday ? t("attendance.unmarkHoliday") : t("attendance.markHoliday")} className="numeric w-full whitespace-nowrap">
                    {date.slice(8)}
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.staffMemberId} className="border-t border-border">
              <th className="sticky start-0 z-10 bg-surface px-2 py-1 text-start font-semibold whitespace-nowrap">
                {row.fullName}
                {row.locked ? <span className="ms-1 text-ink-muted" title={t("attendance.monthLocked")}>🔒</span> : null}
              </th>
              {row.cells.filter((cell) => days.includes(cell.date)).map((cell) => (
                <td key={cell.date} className="border-s border-border p-0">
                  <button type="button" onClick={() => onOpenCell(row, cell)} data-testid={`cell-${row.staffMemberId}-${cell.date}`}
                    title={`${text.date(cell.date)} · ${text.letter(cell.letter)}`}
                    className={`relative flex h-9 w-9 items-center justify-center text-sm font-semibold ${LETTER_TONE[cell.letter]}`}>
                    <span data-testid="cell-letter">{cell.letter}</span>
                    {cell.overtimeMinutes > 0 ? (
                      <span className="numeric absolute -top-0.5 end-0 rounded bg-green-strong px-0.5 text-[9px] leading-tight text-surface" data-testid="cell-overtime">
                        {text.hours(cell.overtimeMinutes)}
                      </span>
                    ) : null}
                    {cell.faceMismatch ? <span className="absolute bottom-0 start-0 text-[9px] text-danger" title={t("attendance.faceMismatch")} data-testid="cell-face">●</span> : null}
                    {cell.open ? <span className="absolute bottom-0 end-0 text-[9px]" title={t("attendance.flag.open")}>…</span> : null}
                  </button>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
