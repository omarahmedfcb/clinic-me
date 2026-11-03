// Step 9 A: the console's branch-limit tab — requests to raise a limit, graces running out, and any clinic's limit.
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Card, EmptyState } from "../../design-system/display.tsx";
import { Select, Textarea } from "../../design-system/fields.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { intlLocale } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { decideRequest, loadGraces, loadRequestQueue, type Grace, type QueuedRequest } from "./branch-limits-api.ts";
import { ClinicBranchLimit } from "./ClinicBranchLimit.tsx";
import type { Clinic } from "./platform-api.ts";
import { refusalText } from "./refusal-text.ts";

export function BranchLimitsPanel({ clinics, now = new Date() }: { clinics: Clinic[]; now?: Date }) {
  const { t, locale } = useLocale();
  const [requests, setRequests] = useState<QueuedRequest[] | null>(null);
  const [graces, setGraces] = useState<Grace[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string>("");
  const [declining, setDeclining] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const day = new Intl.DateTimeFormat(intlLocale(locale), { year: "numeric", month: "short", day: "numeric" });

  const refresh = useCallback(async () => {
    try {
      const [queue, running] = await Promise.all([loadRequestQueue(), loadGraces()]);
      setRequests(queue);
      setGraces(running);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function decide(request: QueuedRequest, approve: boolean): Promise<void> {
    setBusy(true);
    setRefusal(null);
    const result = await decideRequest(request.id, approve ? { approve } : { approve, reason });
    setBusy(false);
    if (!result.ok) {
      setRefusal(refusalText(t, result.code, result.params));
      return;
    }
    setDeclining(null);
    setReason("");
    await refresh();
  }

  if (failed) return <p role="alert" className="text-sm text-danger" data-testid="limits-failed">{t("console.limits.loadFailed")}</p>;
  if (requests === null || graces === null) return <Spinner />;
  const openClinic = clinics.find((clinic) => clinic.tenantId === open);

  return (
    <div className="space-y-4" data-testid="branch-limits-panel">
      {refusal !== null && <p role="alert" className="text-sm text-danger" data-testid="limits-refusal">{refusal}</p>}

      <Card title={t("console.limits.requests")} padded={false}>
        {requests.length === 0 ? (
          <EmptyState title={t("console.limits.noRequests")} message="" />
        ) : (
          <ul className="divide-y divide-border text-sm" data-testid="request-queue">
            {requests.map((request) => (
              <li key={request.id} className="space-y-2 p-3" data-testid={`request-${request.id}`}>
                <p className="text-ink">
                  <span className="font-medium">{request.clinicName}</span>{" · "}
                  <span className="numeric">{request.currentLimit} → {request.requestedLimit}</span>{" · "}
                  {t("console.limits.activeNow")} <span className="numeric">{request.activeBranches}</span>
                </p>
                <p className="text-ink-muted">
                  {request.requestedByName} · <span className="numeric">{day.format(new Date(request.createdAt))}</span>
                  {request.note !== null && ` · ${request.note}`}
                </p>
                {request.status === "PENDING" ? (
                  declining === request.id ? (
                    <div className="space-y-2">
                      <Textarea label={t("console.limits.declineReason")} rows={2} value={reason} data-testid="decline-reason" onChange={(e) => setReason(e.target.value)} />
                      <div className="flex gap-2">
                        <Button size="sm" variant="danger" loading={busy} disabled={reason.trim() === ""} data-testid="decline-confirm" onClick={() => void decide(request, false)}>
                          {t("console.limits.decline")}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setDeclining(null)}>{t("platform.dismiss")}</Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <Button size="sm" loading={busy} data-testid={`approve-${request.id}`} onClick={() => void decide(request, true)}>
                        {t("console.limits.approve")}
                      </Button>
                      <Button size="sm" variant="secondary" data-testid={`decline-${request.id}`} onClick={() => { setDeclining(request.id); setReason(""); }}>
                        {t("console.limits.decline")}
                      </Button>
                    </div>
                  )
                ) : (
                  <p className="text-xs text-ink-subtle">
                    {t(`console.limits.status.${request.status}` as TranslationKey)}
                    {request.decisionReason !== null && ` · ${request.decisionReason}`}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title={t("console.limits.graces")} padded={false}>
        {graces.length === 0 ? (
          <EmptyState title={t("console.limits.noGraces")} message="" />
        ) : (
          <ul className="divide-y divide-border text-sm" data-testid="grace-list">
            {graces.map((grace) => (
              <li key={grace.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <span>
                  <span className="font-medium text-ink">{grace.clinicName}</span>{" · "}
                  <span className={grace.status === "DEFERRED" ? "text-danger" : "text-warning"}>
                    {t(grace.status === "DEFERRED" ? "console.limits.graceDeferred" : "console.limits.graceOpen")}
                  </span>{" · "}
                  <span className="numeric">{day.format(new Date(grace.endsAt))}</span>
                </span>
                <Button size="sm" variant="ghost" onClick={() => setOpen(grace.tenantId)}>{t("console.limits.open")}</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Select
        label={t("console.limits.clinic")}
        value={open}
        placeholder={t("console.limits.pickClinic")}
        options={clinics.map((clinic) => ({ value: clinic.tenantId, label: clinic.name }))}
        data-testid="limit-clinic"
        onChange={(e) => setOpen(e.target.value)}
      />
      {openClinic !== undefined && <ClinicBranchLimit tenantId={openClinic.tenantId} clinicName={openClinic.name} now={now} onChanged={() => void refresh()} />}
    </div>
  );
}
