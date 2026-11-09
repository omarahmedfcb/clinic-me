// G1c: the operator's inbox of requests to raise a clinic's doctor limit (G1a), the branch queue's shape; each row opens the file.
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Card, EmptyState } from "../../design-system/display.tsx";
import { Textarea } from "../../design-system/fields.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { intlLocale } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { decideDoctorLimitRequest, loadDoctorLimitQueue, type QueuedDoctorLimitRequest } from "./clinic-file-api.ts";
import { refusalText } from "./refusal-text.ts";

export function DoctorLimitQueue({ onOpen }: { onOpen: (tenantId: string) => void }) {
  const { t, locale } = useLocale();
  const [requests, setRequests] = useState<QueuedDoctorLimitRequest[] | "failed" | null>(null);
  const [declining, setDeclining] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const day = new Intl.DateTimeFormat(intlLocale(locale), { year: "numeric", month: "short", day: "numeric" });

  const refresh = useCallback(async () => {
    try {
      setRequests(await loadDoctorLimitQueue());
    } catch {
      setRequests("failed");
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function decide(request: QueuedDoctorLimitRequest, approve: boolean): Promise<void> {
    setBusy(true);
    setRefusal(null);
    const result = await decideDoctorLimitRequest(request.id, approve ? { approve } : { approve, reason });
    setBusy(false);
    if (!result.ok) {
      setRefusal(refusalText(t, result.code, result.params));
      return;
    }
    setDeclining(null);
    setReason("");
    await refresh();
  }

  return (
    <Card title={t("console.inbox.doctorRequests")} padded={false}>
      {refusal !== null && <p role="alert" className="p-3 text-sm text-danger" data-testid="doctor-queue-refusal">{refusal}</p>}
      {requests === "failed" ? (
        <p role="alert" className="p-3 text-sm text-danger" data-testid="doctor-queue-failed">{t("console.inbox.doctorRequestsFailed")}</p>
      ) : requests === null ? (
        <Spinner />
      ) : requests.length === 0 ? (
        <EmptyState title={t("console.limits.noRequests")} message="" />
      ) : (
        <ul className="divide-y divide-border text-sm" data-testid="doctor-request-queue">
          {requests.map((request) => (
            <li key={request.id} className="space-y-2 p-3" data-testid={`doctor-request-${request.id}`}>
              <p className="text-ink">
                <Button size="sm" variant="ghost" data-testid={`open-file-${request.tenantId}`} onClick={() => onOpen(request.tenantId)}>{request.clinicName}</Button>{" · "}
                <span className="numeric">{request.currentLimit} → {request.requestedLimit}</span>{" · "}
                {t("console.inbox.activeDoctors")} <span className="numeric">{request.activeDoctors}</span>
              </p>
              <p className="text-ink-muted">
                {request.requestedByName} · <span className="numeric">{day.format(new Date(request.createdAt))}</span>
                {request.note !== null && ` · ${request.note}`}
              </p>
              {request.status !== "PENDING" ? (
                <p className="text-xs text-ink-subtle">
                  {t(`console.limits.status.${request.status}` as TranslationKey)}
                  {request.decisionReason !== null && ` · ${request.decisionReason}`}
                </p>
              ) : declining === request.id ? (
                <div className="space-y-2">
                  <Textarea label={t("console.limits.declineReason")} rows={2} value={reason} data-testid="doctor-decline-reason" onChange={(e) => setReason(e.target.value)} />
                  <div className="flex gap-2">
                    <Button size="sm" variant="danger" loading={busy} disabled={reason.trim() === ""} data-testid="doctor-decline-confirm" onClick={() => void decide(request, false)}>{t("console.limits.decline")}</Button>
                    <Button size="sm" variant="ghost" onClick={() => setDeclining(null)}>{t("platform.dismiss")}</Button>
                  </div>
                </div>
              ) : (
                <div className="flex gap-2">
                  <Button size="sm" loading={busy} data-testid={`doctor-approve-${request.id}`} onClick={() => void decide(request, true)}>{t("console.limits.approve")}</Button>
                  <Button size="sm" variant="secondary" data-testid={`doctor-decline-${request.id}`} onClick={() => { setDeclining(request.id); setReason(""); }}>{t("console.limits.decline")}</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
