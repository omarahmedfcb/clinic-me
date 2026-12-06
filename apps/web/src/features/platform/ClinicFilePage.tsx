// G1c: one clinic's file as its own page, holding every action on it (ruled 2026-11-03): suspend, WhatsApp, a temporary
// admin password, the commercial model and subscription, the branch limit and its history, and messages to this clinic.
import { useCallback, useEffect, useState } from "react";
import { ArrowRight, Building2, Settings2 } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { ClientFilePanel } from "./ClientFilePanel.tsx";
import { ClinicBranchLimit } from "./ClinicBranchLimit.tsx";
import { ClinicCommercial } from "./ClinicCommercial.tsx";
import { OperatorMessagesPanel } from "./OperatorMessagesPanel.tsx";
import { loadClinics, resetAdminPassword, setSuspension, type Clinic, type Operator } from "./platform-api.ts";
import { refusalText } from "./refusal-text.ts";
import { WhatsAppControl } from "./WhatsAppControl.tsx";

export function ClinicFilePage({ tenantId, operators, onBack, onIssued }: {
  tenantId: string;
  operators: Operator[];
  onBack: () => void;
  onIssued: (who: string, password: string) => void;
}) {
  const { t } = useLocale();
  const [clinic, setClinic] = useState<Clinic | "missing" | "failed" | null>(null);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setClinic((await loadClinics()).find((row) => row.tenantId === tenantId) ?? "missing");
    } catch {
      setClinic("failed");
    }
  }, [tenantId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const back = <Button size="sm" variant="secondary" icon={<ArrowRight size={16} aria-hidden="true" className="ltr:rotate-180" />} data-testid="file-back" onClick={onBack}>{t("console.file.back")}</Button>;
  if (clinic === "failed") return <div className="space-y-3">{back}<p role="alert" className="text-sm text-danger" data-testid="file-failed">{t("platform.loadFailed")}</p></div>;
  if (clinic === "missing") return <div className="space-y-3">{back}<p className="text-sm text-ink-muted" data-testid="file-missing">{t("console.file.missing")}</p></div>;
  if (clinic === null) return <Spinner />;
  const row = clinic;

  async function run(write: () => Promise<{ ok: true } | { ok: false; code: string; params: Record<string, unknown> }>): Promise<{ ok: boolean }> {
    setBusy(true);
    setRefusal(null);
    const result = await write();
    setBusy(false);
    if (!result.ok) setRefusal(refusalText(t, result.code, result.params));
    else await refresh();
    return result;
  }

  async function onSuspension(): Promise<void> {
    if (row.status !== "ACTIVE") {
      await run(() => setSuspension(row.tenantId, { suspended: false }));
      return;
    }
    // A reason is required by the database, so it is asked for here rather than refused afterwards.
    const reason = window.prompt(t("platform.suspendReason"));
    if (reason === null || reason.trim() === "") return;
    await run(() => setSuspension(row.tenantId, { suspended: true, reason }));
  }

  async function onReset(admin: { userId: string }): Promise<void> {
    setBusy(true);
    setRefusal(null);
    const result = await resetAdminPassword(row.tenantId, admin.userId);
    setBusy(false);
    if (!result.ok) setRefusal(refusalText(t, result.code, result.params));
    else onIssued(result.fullName, result.temporaryPassword);
  }

  return (
    <div className="space-y-4" data-testid="clinic-file-page">
      <div className="flex flex-col items-start gap-2">
        {back}
        <div className="flex w-full items-center gap-3 rounded-card bg-surface-raised px-card-x py-card-y shadow-card">
          <span aria-hidden="true" className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary"><Building2 size={24} strokeWidth={1.75} /></span>
          <div className="min-w-0">
            <h2 className="font-heading text-xl font-bold text-ink" data-testid="file-title"><bdi>{row.name}</bdi></h2>
            <p className={row.status === "ACTIVE" ? "text-sm text-ink-muted" : "text-sm text-danger"}>
              {t(`platform.status.${row.status}` as TranslationKey)}
              {row.suspensionReason !== null && ` · ${row.suspensionReason}`}
            </p>
          </div>
        </div>
      </div>

      {refusal !== null && <p role="alert" className="text-sm text-danger" data-testid="file-refusal">{refusal}</p>}

      <Card title={t("console.file.actions")} icon={Settings2}>
        <div className="flex flex-wrap gap-2" data-testid="file-actions">
          <Button size="sm" variant="secondary" loading={busy} data-testid={`suspend-${row.tenantId}`} onClick={() => void onSuspension()}>
            {t(row.status === "ACTIVE" ? "platform.suspend" : "platform.reactivate")}
          </Button>
          <WhatsAppControl clinic={row} onChanged={() => void refresh()} />
          {/* Only for an admin the server would accept: a doctor is not in `admins` at all. */}
          {row.admins.map((admin) => (
            <Button key={admin.userId} size="sm" variant="ghost" loading={busy} data-testid={`reset-${admin.userId}`} onClick={() => void onReset(admin)}>
              {t("platform.resetPassword")} · {admin.fullName}
            </Button>
          ))}
        </div>
      </Card>

      <ClinicCommercial tenantId={row.tenantId} />
      <ClientFilePanel clinic={row} operators={operators} onClose={onBack} />
      <ClinicBranchLimit tenantId={row.tenantId} clinicName={t("platform.branchLimits")} now={new Date()} onChanged={() => void refresh()} />
      <OperatorMessagesPanel only={row} />
    </div>
  );
}
