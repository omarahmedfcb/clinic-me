// ATTENDANCE-DESIGN v2 §4-6: «سجل الحضور», under attendance.manage: the letter grid for one branch and month with a date filter and its
// legend, the cell detail, the calculator for a holder of salaries.pay, and tabs for requests, staff and branch settings.
import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarCheck, FileSpreadsheet, Printer, Users } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { Card, EmptyState } from "../../design-system/display.tsx";
import { PageHeader } from "../../design-system/PageHeader.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { useToast } from "../../design-system/Toast.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { clinicMonth } from "../../lib/clinic-clock.ts";
import { refusalText } from "../platform/refusal-text.ts";
import { addMark, downloadMonth, loadPoints, loadTimesheet, type MarkView, type Point, type StaffMonth } from "./attendance-api.ts";
import { AttendancePointsPanel } from "./AttendancePointsPanel.tsx";
import { CellDrawer } from "./CellDrawer.tsx";
import { LETTER_TONE, LETTERS, useDayText } from "./day-text.ts";
import { MonthSheet } from "./MonthSheet.tsx";
import { RequestsPanel } from "./RequestsPanel.tsx";
import { SalaryCalculator } from "./SalaryCalculator.tsx";
import { StaffRecordsPanel } from "./StaffRecordsPanel.tsx";
import { TimesheetGrid } from "./TimesheetGrid.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
const lastDay = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
const TABS = ["grid", "requests", "staff", "points"] as const;
interface Props { authFetch: AuthFetch; currency: string; canPay: boolean; isOwner: boolean; readOnly: boolean; now?: Date }

export function TimesheetPage({ authFetch, currency, canPay, isOwner, readOnly, now = new Date() }: Props) {
  const { t } = useLocale();
  const toast = useToast();
  const text = useDayText();
  const [tab, setTab] = useState<(typeof TABS)[number]>("grid");
  const [points, setPoints] = useState<Point[] | null>(null);
  const [branchId, setBranchId] = useState("");
  const [month, setMonth] = useState(() => clinicMonth(now));
  const [range, setRange] = useState({ from: "", to: "" });
  const [rows, setRows] = useState<StaffMonth[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [opened, setOpened] = useState<{ staffMemberId: string; date: string } | null>(null);
  const [printing, setPrinting] = useState(false);
  const [exporting, setExporting] = useState(false);

  const loadBranches = useCallback(async () => {
    const found = await loadPoints(authFetch).catch(() => []);
    setPoints(found);
    setBranchId((current) => (found.some((p) => p.branchId === current) ? current : (found[0]?.branchId ?? "")));
  }, [authFetch]);
  useEffect(() => { void loadBranches(); }, [loadBranches]);
  const load = useCallback(async () => {
    if (branchId === "") return;
    try { setRows(await loadTimesheet(authFetch, branchId, month)); setFailed(false); } catch { setFailed(true); }
  }, [authFetch, branchId, month]);
  useEffect(() => { setRows(null); void load(); }, [load]);
  useEffect(() => { setRange({ from: `${month}-01`, to: lastDay(month) }); }, [month]);

  const days = useMemo(() => (rows?.[0]?.cells ?? []).map((c) => c.date).filter((d) => d >= range.from && d <= range.to), [rows, range]);
  const branch = points?.find((p) => p.branchId === branchId);
  const openRow = opened === null ? undefined : rows?.find((r) => r.staffMemberId === opened.staffMemberId);
  const openCell = openRow?.cells.find((c) => c.date === opened?.date);

  async function exportMonth(): Promise<void> {
    setExporting(true);
    try { await downloadMonth(authFetch, branchId, month); } catch { toast.push("error", t("attendance.exportFailed")); } finally { setExporting(false); }
  }

  async function toggleHoliday(date: string, existing: MarkView | null): Promise<void> {
    const outcome = await addMark(authFetch, existing ? { branchId, clinicDate: date, kind: "WITHDRAW", withdrawsMarkId: existing.id } : { branchId, clinicDate: date, kind: "HOLIDAY" });
    if (!outcome.ok) toast.push("error", refusalText(t, outcome.code, outcome.params));
    void load();
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader level={1} icon={CalendarCheck} title={t("attendance.timesheet")} />
      <div className="flex flex-wrap items-end gap-3 rounded-card bg-surface-raised px-card-x py-card-y shadow-card" data-testid="sheet-filters">
        {points !== null && points.length > 1 ? (
          <Select label={t("attendance.branch")} value={branchId} onChange={(e) => setBranchId(e.target.value)} options={points.map((p) => ({ value: p.branchId, label: p.name }))} data-testid="sheet-branch" />
        ) : null}
        <TextInput label={t("attendance.month")} type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} data-testid="sheet-month" />
        {tab === "grid" ? (
          <>
            <TextInput label={t("attendance.from")} type="date" min={`${month}-01`} max={lastDay(month)} value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} data-testid="sheet-from" />
            <TextInput label={t("attendance.to")} type="date" min={`${month}-01`} max={lastDay(month)} value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} data-testid="sheet-to" />
          </>
        ) : null}
      </div>
      <div role="tablist" className="flex flex-wrap gap-1 rounded-card bg-surface-raised p-1.5 shadow-card">
        {TABS.map((key) => (
          <button key={key} role="tab" aria-selected={tab === key} onClick={() => setTab(key)} data-testid={`sheet-tab-${key}`}
            className={`rounded-lg px-4 py-2 text-sm transition-colors ${tab === key ? "bg-primary-soft font-semibold text-primary" : "text-ink-muted hover:bg-surface-sunken"}`}>
            {t(`attendance.tab.${key}` as TranslationKey)}
          </button>
        ))}
      </div>
      {points === null ? <Spinner /> : tab === "requests" ? (
        <RequestsPanel authFetch={authFetch} onDecided={() => void load()} onOpenStaff={() => setTab("staff")} />
      ) : tab === "staff" ? (
        <StaffRecordsPanel authFetch={authFetch} branches={points} />
      ) : tab === "points" ? (
        <AttendancePointsPanel authFetch={authFetch} points={points} onSaved={() => void loadBranches()} />
      ) : failed ? (
        <Card><EmptyState icon={CalendarCheck} title={t("attendance.timesheet")} message={t("attendance.loadFailed")}
          action={<Button onClick={() => void load()}>{t("patients.retry")}</Button>} /></Card>
      ) : rows === null ? <Spinner /> : rows.length === 0 ? (
        <Card><EmptyState icon={Users} title={t("attendance.noStaff")} message={t("attendance.noStaffHint")}
          action={<Button onClick={() => setTab("staff")} data-testid="sheet-open-staff">{t("attendance.tab.staff")}</Button>} /></Card>
      ) : (
        <>
          <Card title={t("attendance.tab.grid")} icon={CalendarCheck} order={0} testId="sheet-grid-card" actions={
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" icon={<Printer size={16} aria-hidden="true" />} onClick={() => setPrinting(true)} data-testid="sheet-print">{t("attendance.printMonth")}</Button>
              <Button variant="secondary" size="sm" icon={<FileSpreadsheet size={16} aria-hidden="true" />} loading={exporting} onClick={() => void exportMonth()} data-testid="sheet-export">{t("attendance.exportExcel")}</Button>
            </div>}>
          {printing ? <MonthSheet authFetch={authFetch} rows={rows} month={month} branchName={branch?.name ?? ""} currency={currency} withSalaries={canPay}
            onDone={() => setPrinting(false)} /> : null}
          <ul className="mb-3 flex flex-wrap gap-x-3 gap-y-2 text-xs text-ink-muted" data-testid="grid-legend">
            {LETTERS.map((letter) => (
              <li key={letter} className="flex items-center gap-1">
                <span className={`inline-flex h-5 w-5 items-center justify-center rounded font-semibold ${LETTER_TONE[letter]}`}>{letter}</span>{text.letter(letter)}
              </li>
            ))}
            <li className="flex items-center gap-1"><span className="numeric rounded bg-green-strong px-1 text-surface">1.5</span>{t("attendance.overtime")}</li>
            <li className="flex items-center gap-1"><span className="text-danger">●</span>{t("attendance.faceMismatch")}</li>
          </ul>
          <TimesheetGrid rows={rows} days={days} editable={!readOnly} onOpenCell={(row, cell) => setOpened({ staffMemberId: row.staffMemberId, date: cell.date })}
            onToggleHoliday={(date, existing) => void toggleHoliday(date, existing)} />
          </Card>
          {canPay ? <SalaryCalculator authFetch={authFetch} rows={rows} month={month} branchName={branch?.name ?? ""} currency={currency} isOwner={isOwner} onChanged={() => void load()} /> : null}
        </>
      )}
      {openRow !== undefined && openCell !== undefined ? (
        <CellDrawer authFetch={authFetch} branchId={branchId} row={openRow} cell={openCell} editable={!readOnly && !openRow.locked}
          onClose={() => setOpened(null)} onChanged={() => void load()} />
      ) : null}
    </div>
  );
}
