import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { useSession } from "../auth/session.tsx";
import { loadHistory, type ClinicalHistory, type ClinicalSummary } from "./detail-api.ts";

/**
 * The doctor's clinical view — `PHASE-4.md`. Rendered only when the summary request succeeded,
 * which only happens for a doctor.
 *
 * ## Level 1 is never behind a button
 *
 * The summary renders immediately. A safety signal behind a click is one a busy doctor does not
 * see, and allergies are the case that decides it.
 *
 * ## An empty allergy list is not a negative finding
 *
 * "No known allergies" and "nobody has asked" are opposite answers and an empty list alone cannot
 * tell them apart. `allergiesReviewedAt` is what separates them, and the wording changes
 * accordingly — a blank box must not read as reassurance it has not earned.
 *
 * ## Medication is shown as derived
 *
 * Each line carries the prescription it came from and its date, because it was read out of a
 * prescription rather than entered by anyone. Presenting it as an entered fact is exactly what
 * makes a stale list dangerous.
 */
export function ClinicalSection({
  appointmentId,
  summary,
}: {
  appointmentId: string;
  summary: ClinicalSummary;
}) {
  const { t } = useLocale();
  const { authFetch } = useSession();
  const [history, setHistory] = useState<ClinicalHistory | null>(null);
  const [blocked, setBlocked] = useState<"NOT_PRESENT" | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const result = await loadHistory(authFetch, appointmentId);
      if (cancelled) return;
      if (result.ok) {
        setHistory(result.history);
        setBlocked(null);
      } else {
        setHistory(null);
        setBlocked(result.reason === "NOT_PRESENT" ? "NOT_PRESENT" : null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [appointmentId, authFetch]);

  const age =
    summary.dateOfBirth === null
      ? null
      : String(Math.floor((Date.now() - Date.parse(summary.dateOfBirth)) / 31_557_600_000));

  return (
    <section className="flex flex-col gap-4 border-t border-border pt-4">
      <h4 className="text-sm font-semibold text-ink">{t("detail.clinical")}</h4>

      <div className="flex gap-4 text-sm">
        {age !== null && (
          <span className="text-ink-muted">
            {t("detail.age")} <span className="numeric text-ink">{age}</span>
          </span>
        )}
        {summary.gender !== null && <span className="text-ink-muted">{summary.gender}</span>}
      </div>

      {/* Allergies first, and visually loudest. It is the reason this section is not gated. */}
      <div>
        <h5 className="text-xs font-semibold text-ink-muted">{t("detail.allergies")}</h5>
        {summary.allergies.length > 0 ? (
          <ul className="mt-1 flex flex-col gap-1">
            {summary.allergies.map((allergy) => (
              <li
                key={allergy.id}
                className="rounded border border-danger bg-danger-soft px-2 py-1 text-sm text-danger"
              >
                <span className="font-medium">{allergy.substance}</span>
                {allergy.reaction !== null && <span> — {allergy.reaction}</span>}
              </li>
            ))}
          </ul>
        ) : summary.allergiesReviewedAt !== null ? (
          <p className="mt-1 text-sm text-ink">
            {t("detail.allergies.none")}{" "}
            <span className="numeric text-ink-subtle">
              {new Date(summary.allergiesReviewedAt).toLocaleDateString()}
            </span>
          </p>
        ) : (
          // Never "no known allergies" — nobody has asked, and saying otherwise would invent a
          // negative finding that no clinician recorded.
          <p className="mt-1 text-sm text-warning">{t("detail.allergies.unknown")}</p>
        )}
      </div>

      <div>
        <h5 className="text-xs font-semibold text-ink-muted">{t("detail.medication")}</h5>
        {summary.currentMedication.length === 0 ? (
          // Correct, and it will look broken until prescriptions ship — hence explicit words
          // rather than an empty div.
          <p className="mt-1 text-sm text-ink-subtle">{t("detail.medication.none")}</p>
        ) : (
          <ul className="mt-1 flex flex-col gap-1 text-sm">
            {summary.currentMedication.map((med) => (
              <li key={`${med.sourcePrescriptionId}-${med.medicationName}`}>
                <span className="text-ink">
                  {med.medicationName} — {med.dose}, {med.frequency}
                </span>{" "}
                <span className="text-xs text-ink-subtle">
                  {t("detail.medication.from")}{" "}
                  <span className="numeric">{new Date(med.issuedAt).toLocaleDateString()}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {summary.activeTreatmentPlans.length > 0 && (
        <div>
          <h5 className="text-xs font-semibold text-ink-muted">{t("detail.plans")}</h5>
          <ul className="mt-1 flex flex-col gap-1 text-sm text-ink">
            {summary.activeTreatmentPlans.map((plan) => (
              <li key={plan.id}>
                {plan.title}{" "}
                <span className="numeric text-ink-subtle">
                  {plan.completedSessions}/{plan.totalSessions}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <h5 className="text-xs font-semibold text-ink-muted">{t("detail.visits")}</h5>
        {summary.recentVisits.length === 0 ? (
          <p className="mt-1 text-sm text-ink-subtle">{t("detail.visits.none")}</p>
        ) : (
          <ul className="mt-1 flex flex-col gap-1 text-sm text-ink">
            {summary.recentVisits.map((visit) => (
              <li key={visit.id} className="numeric">
                {new Date(visit.at).toLocaleDateString()}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Level 2. Explained rather than hidden, so the doctor knows it exists and what opens it. */}
      <div className="border-t border-border pt-3">
        {history !== null ? (
          <div className="flex flex-col gap-2">
            <h5 className="text-xs font-semibold text-ink-muted">{t("detail.history")}</h5>
            {history.visits.length === 0 ? (
              <p className="text-sm text-ink-subtle">{t("detail.visits.none")}</p>
            ) : (
              history.visits.slice(0, 5).map((visit) => (
                <article key={visit.id} className="rounded border border-border p-2 text-sm">
                  <div className="numeric text-xs text-ink-subtle">
                    {new Date(visit.completedAt ?? visit.createdAt).toLocaleDateString()}
                  </div>
                  {visit.diagnosis !== null && (
                    <p className="text-ink">
                      <span className="text-ink-muted">{t("detail.diagnosis")}: </span>
                      {visit.diagnosis}
                    </p>
                  )}
                  {visit.complaint !== null && <p className="text-ink-muted">{visit.complaint}</p>}
                </article>
              ))
            )}
          </div>
        ) : blocked === "NOT_PRESENT" ? (
          <p className="text-sm text-ink-muted">{t("detail.history.locked")}</p>
        ) : (
          <p className="text-sm text-ink-subtle">{t("detail.history.none")}</p>
        )}
      </div>
    </section>
  );
}

/** Kept for the panel's footer wiring; the actions live on the panel itself. */
export const ClinicalSectionActions = Button;
