// ATTENDANCE-DESIGN §5: the calculator under the grid, for a holder of salaries.pay. Every figure is the server's; the amount paid is
// prefilled with the computed total and may differ. «صرف الراتب» locks the month; only the owner voids a payment, which reopens it.
import { useEffect, useState } from "react";
import { Wallet } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { MoneyInput } from "../../design-system/MoneyInput.tsx";
import { Modal } from "../../design-system/overlays.tsx";
import { useToast } from "../../design-system/Toast.tsx";
import { formatMinor } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../platform/refusal-text.ts";
import { paySalary, previewSalary, voidSalary, type Salary, type StaffMonth } from "./attendance-api.ts";
import { Payslip } from "./Payslip.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
interface Props { authFetch: AuthFetch; rows: readonly StaffMonth[]; month: string; branchName: string; currency: string; isOwner: boolean; onChanged: () => void }

export function SalaryCalculator({ authFetch, rows, month, branchName, currency, isOwner, onChanged }: Props) {
  const { t, locale } = useLocale();
  const toast = useToast();
  const [staffId, setStaffId] = useState(rows[0]?.staffMemberId ?? "");
  const [salaryMinor, setSalaryMinor] = useState<number | null>(null);
  const [multiplier, setMultiplier] = useState("1");
  const [figures, setFigures] = useState<Salary | null>(null);
  const [paidMinor, setPaidMinor] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState("");
  const [printing, setPrinting] = useState(false);
  const row = rows.find((r) => r.staffMemberId === staffId) ?? rows[0];
  const factor = Number(multiplier);
  const valid = row !== undefined && salaryMinor !== null && Number.isFinite(factor) && factor > 0 && factor <= 10;

  useEffect(() => {
    if (!valid) return setFigures(null);
    let live = true;
    void previewSalary(authFetch, { staffMemberId: row.staffMemberId, month, salaryMinor: salaryMinor!, multiplier: factor }).then((outcome) => {
      if (!live) return;
      setFigures(outcome.ok ? outcome.value : null);
      if (outcome.ok) setPaidMinor(outcome.value.computedMinor);
    });
    return () => { live = false; };
  }, [authFetch, valid, row?.staffMemberId, month, salaryMinor, factor, row?.locked]);

  if (row === undefined) return null;
  const money = (minor: number) => formatMinor(minor, currency, locale);
  async function pay(): Promise<void> {
    if (!valid || paidMinor === null || paidMinor <= 0) return;
    setBusy(true);
    const outcome = await paySalary(authFetch, { staffMemberId: row!.staffMemberId, month, salaryMinor: salaryMinor!, multiplier: factor, paidMinor });
    setBusy(false);
    toast.push(outcome.ok ? "success" : "error", outcome.ok ? t("salary.paid") : refusalText(t, outcome.code, outcome.params));
    onChanged();
  }
  async function confirmVoid(): Promise<void> {
    if (row?.payment == null || reason.trim() === "") return;
    const outcome = await voidSalary(authFetch, row.payment.id, reason.trim());
    setVoiding(false);
    setReason("");
    toast.push(outcome.ok ? "success" : "error", outcome.ok ? t("salary.voided") : refusalText(t, outcome.code, outcome.params));
    onChanged();
  }
  const lines: [string, number, string][] = figures === null ? [] : [
    [t("salary.monthly"), figures.salaryMinor, "salary-monthly"],
    [t("salary.overtime").replace("{minutes}", String(figures.overtimeMinutes)).replace("{x}", String(figures.multiplier)), figures.overtimeMinor, "salary-overtime"],
    [t("salary.absence").replace("{days}", String(figures.absentDays)), -figures.absenceMinor, "salary-absence"],
    [t("salary.lateness").replace("{minutes}", String(figures.lateMinutes)), -figures.latenessMinor, "salary-lateness"],
  ];

  return (
    <Card title={t("salary.title")} icon={Wallet} order={1} testId="salary-card">
      <div className="flex flex-col gap-4" data-testid="salary-calculator">
        <div className="flex flex-wrap items-end gap-3">
          <Select label={t("attendance.person")} value={row.staffMemberId} onChange={(e) => setStaffId(e.target.value)} data-testid="salary-person"
            options={rows.map((r) => ({ value: r.staffMemberId, label: r.fullName }))} />
          <MoneyInput label={t("salary.monthly")} valueMinor={salaryMinor} onChangeMinor={setSalaryMinor} currency={currency} data-testid="salary-input" />
          <TextInput label={t("salary.multiplier")} numeric inputMode="decimal" value={multiplier} onChange={(e) => setMultiplier(e.target.value)} data-testid="salary-multiplier" />
        </div>
        {figures !== null ? (
          <table className="w-full max-w-lg text-sm">
            <tbody>
              <tr className="text-ink-muted"><td>{t("salary.workingDays")}</td><td className="numeric text-end" data-testid="salary-days">{figures.workingDays}</td></tr>
              <tr className="text-ink-muted"><td>{t("salary.dayWage")}</td><td className="numeric text-end" data-testid="salary-day-wage">{money(figures.dayWageMinor)}</td></tr>
              <tr className="text-ink-muted"><td>{t("salary.hourlyRate")}</td><td className="numeric text-end" data-testid="salary-rate">{money(figures.hourlyRateMinor)}</td></tr>
              {lines.map(([label, minor, id]) => <tr key={id} className="border-t border-border"><td className="py-1">{label}</td><td className="numeric py-1 text-end" data-testid={id}>{money(minor)}</td></tr>)}
              <tr className="border-t-2 border-ink font-semibold"><td className="py-2">{t("salary.computed")}</td><td className="numeric py-2 text-end font-heading text-xl text-primary" data-testid="salary-computed">{money(figures.computedMinor)}</td></tr>
            </tbody>
          </table>
        ) : <p className="text-sm text-ink-muted">{t("salary.typeSalary")}</p>}
        {row.payment !== null ? (
          <div className="flex flex-wrap items-center gap-3 rounded-lg bg-surface-sunken px-3 py-2 text-sm" data-testid="salary-paid">
            <span className="me-auto">{t("salary.paidAlready").replace("{amount}", money(row.payment.paidMinor))}</span>
            {figures !== null ? <Button variant="secondary" size="sm" onClick={() => setPrinting(true)} data-testid="salary-print">{t("salary.print")}</Button> : null}
            {isOwner ?<Button variant="danger" size="sm" onClick={() => setVoiding(true)} data-testid="salary-void">{t("salary.void")}</Button> : null}
          </div>
        ) : figures !== null ? (
          <div className="flex flex-wrap items-end gap-3">
            <MoneyInput label={t("salary.amountPaid")} valueMinor={paidMinor} onChangeMinor={setPaidMinor} currency={currency} data-testid="salary-paid-input" />
            <Button loading={busy} disabled={paidMinor === null || paidMinor <= 0} onClick={() => void pay()} data-testid="salary-pay">{t("salary.pay")}</Button>
            <Button variant="secondary" onClick={() => setPrinting(true)} data-testid="salary-print">{t("salary.print")}</Button>
          </div>
        ) : null}
      </div>
      {printing && figures !== null ? (
        <Payslip authFetch={authFetch} name={row.fullName} branchName={branchName} month={month} currency={currency} figures={figures} paidMinor={row.payment?.paidMinor ?? paidMinor ?? figures.computedMinor} onDone={() => setPrinting(false)} />
      ) : null}
      <Modal open={voiding} onOpenChange={(open) => { setVoiding(open); if (!open) setReason(""); }} title={t("salary.void")} description={t("salary.voidHint")}
        footer={<Button variant="danger" disabled={reason.trim() === ""} onClick={() => void confirmVoid()} data-testid="salary-void-confirm">{t("salary.void")}</Button>}>
        <TextInput label={t("salary.voidReason")} required maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="salary-void-reason" />
      </Modal>
    </Card>
  );
}
