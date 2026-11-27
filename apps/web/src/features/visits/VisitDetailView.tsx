import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { formatDate, NUMERIC_DATE } from "../../i18n/time.ts";
import { TrendsPanel } from "./TrendsPanel.tsx";
import { useSession } from "../auth/session.tsx";
import { SectionRows, useVisitSections } from "./SectionRows.tsx";
import { VisitPlanRows } from "./DentalPlanPanel.tsx";
import { VisitCorrection } from "./VisitCorrection.tsx";
import {
  loadVisit,
  type VisitDetail,
  type VisitRevision,
} from "./visit-api.ts";
import { VisitAddenda } from "./VisitAddenda.tsx";
import { VisitAttachmentsPanel } from "./VisitAttachmentsPanel.tsx";

/**
 * One past visit, opened from the history list — `PHASE-4.md` Q18.
 *
 * **This is the screen the defect was about.** `ClinicalSection` rendered history as a list of
 * dates and one-line summaries that could not be opened, because until `GET /visits/:id` existed
 * there was nowhere to open them to. History that cannot be opened is a list of dates.
 *
 * ## Why a refusal is rendered rather than thrown
 *
 * A doctor opening a visit belonging to a patient they have never treated gets 409, and that is the
 * rule working — R-B, 2026-09-14, opened this to a doctor's own past patients and to nobody else's.
 * Showing a broken screen would report a correct refusal as a fault and send them looking for one. So
 * it renders as a sentence, the same treatment `detail.history.locked` already gives the presence
 * rule on the history list.
 *
 * ## Empty sections say they are empty
 *
 * A visit where the doctor recorded a diagnosis and nothing else must not render as though the
 * examination section did not exist. A missing heading reads as "not part of this record"; an
 * explicit "nothing was recorded here" reads as what it is. That distinction is the same one
 * `ClinicalSection` makes for allergies, and it matters more the older the record gets.
 */
export function VisitDetailView({
  appointmentId,
  onBack,
}: {
  appointmentId: string;
  onBack: () => void;
}) {
  const { t, locale } = useLocale();
  const { authFetch, me } = useSession();

  const [visit, setVisit] = useState<VisitDetail | null>(null);
  const [failure, setFailure] = useState<"NOT_PRESENT" | "NOT_FOUND" | "ERROR" | null>(null);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const sections = useVisitSections(authFetch, appointmentId, visit?.id ?? null, version);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setVisit(null);
    setFailure(null);
    void (async () => {
      const result = await loadVisit(authFetch, appointmentId);
      if (cancelled) return;
      if (result.ok) setVisit(result.visit);
      else setFailure(result.reason);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [appointmentId, authFetch, version]);


  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <Button size="sm" variant="secondary" onClick={onBack}>
          {t("visit.back")}
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-ink-muted">
          <Spinner />
          <span>{t("visit.loading")}</span>
        </div>
      ) : failure !== null ? (
        <p className="text-sm text-ink-muted">
          {failure === "NOT_PRESENT"
            ? t("visit.notPermitted")
            : failure === "NOT_FOUND"
              ? t("visit.notFound")
              : t("visit.loadFailed")}
        </p>
      ) : visit !== null ? (
        <>
          <header className="flex flex-col gap-1">
            <h4 className="text-sm font-semibold text-ink">{t("visit.title")}</h4>
            <span className="numeric text-xs text-ink-subtle">
              {formatDate(visit.completedAt ?? visit.createdAt, locale, NUMERIC_DATE)}
            </span>
          </header>

          <Field label={t("visit.complaint")} value={visit.complaint} emptyLabel={t("visit.empty")} />
          <Field label={t("visit.medicalHistory")} value={visit.medicalHistory} emptyLabel={t("visit.empty")} />
          <Field label={t("visit.examination")} value={visit.examination} emptyLabel={t("visit.empty")} />
          <Field label={t("detail.diagnosis")} value={visit.diagnosis} emptyLabel={t("visit.empty")} />
          <Field label={t("visit.treatmentPlan")} value={visit.treatmentPlan} emptyLabel={t("visit.empty")} />
          <Field label={t("visit.doctorNotes")} value={visit.doctorNotes} emptyLabel={t("visit.empty")} />
          <SectionRows sections={sections} withTrail screen={{ t, locale }} />
          {sections.some((section) => section.code === "DENTISTRY") && <VisitPlanRows authFetch={authFetch} appointmentId={appointmentId} visitId={visit.id} />}
          <TrendsPanel authFetch={authFetch} appointmentId={appointmentId} currentVisitId={visit.id} />
          <VisitCorrection key={`${visit.id}-${version}`} authFetch={authFetch} appointmentId={appointmentId} visitId={visit.id} text={visit} vitals={visit.vitals ?? null} sections={sections} onSaved={() => setVersion((n) => n + 1)} />

          {visit.followUpDate !== null && (
            <div>
              <h5 className="text-xs font-semibold text-ink-muted">{t("visit.followUp")}</h5>
              <p className="numeric mt-1 text-sm text-ink">
                {formatDate(visit.followUpDate, locale, NUMERIC_DATE)}
              </p>
            </div>
          )}

          <Revisions revisions={visit.revisions} />
          <VisitAddenda authFetch={authFetch} appointmentId={appointmentId} visitId={visit.id} canAdd={visit.status === "COMPLETED" && me.permissions["visits.write"] === "full"} />
          <VisitAttachmentsPanel authFetch={authFetch} visit={visit} />
        </>
      ) : null}
    </section>
  );
}

/**
 * One clinical section.
 *
 * Renders the heading even when the value is null, with words saying so. See the note on the
 * component above: a silently absent heading and a genuinely empty section look identical, and only
 * one of them is true.
 */
function Field({
  label,
  value,
  emptyLabel,
}: {
  label: string;
  value: string | null;
  emptyLabel: string;
}) {
  return (
    <div>
      <h5 className="text-xs font-semibold text-ink-muted">{label}</h5>
      {value === null || value.trim() === "" ? (
        <p className="mt-1 text-sm text-ink-subtle">{emptyLabel}</p>
      ) : (
        // `whitespace-pre-wrap`: notes are typed with line breaks during a consultation, and
        // collapsing them turns a structured examination into a paragraph.
        <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{value}</p>
      )}
    </div>
  );
}

/**
 * Corrections made to this visit after it was finished — Q2, ruled 2026-09-05.
 *
 * *"A doctor reading a past visit needs to know whether the diagnosis was corrected afterwards and
 * why — that's clinical context, not an audit curiosity."*
 *
 * **Rendered only when there is something to render.** Nothing writes `visit_revisions` until the
 * amendment flow exists, so this is empty for every visit today — and an always-present heading
 * reading "no corrections" would assert that the record was checked and found unamended, which is
 * a stronger claim than "this feature is not built yet".
 */
function Revisions({ revisions }: { revisions: VisitRevision[] }) {
  const { t, locale } = useLocale();
  if (revisions.length === 0) return null;

  return (
    <div className="border-t border-border pt-3">
      <h5 className="text-xs font-semibold text-ink-muted">{t("visit.revisions")}</h5>
      <ul className="mt-2 flex flex-col gap-2">
        {revisions.map((revision) => (
          <li key={revision.id} className="rounded border border-border p-2 text-sm">
            <div className="numeric text-xs text-ink-subtle">
              {formatDate(revision.createdAt, locale, NUMERIC_DATE)}
            </div>
            {/* The reason is required by the schema, so it is always present and always the most
                useful line: it says why the record changed, which the diff alone does not. */}
            <p className="text-ink">{revision.reason}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
