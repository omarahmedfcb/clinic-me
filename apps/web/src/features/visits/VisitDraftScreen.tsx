// The visit screen (Q1-Q7, Q17, Q21-Q27): free text autosaved under compare-and-set, laid out after visit.png (DESIGN-SYSTEM.md v2
// §5.1) as a strip, three columns that stack in reading order below 1200 px, and the action bar that ends the visit.
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { ClipboardList, FileText, FlaskConical, Paperclip, Pill, Receipt, Stethoscope } from "lucide-react";
import { ActionBar, type SaveTone } from "../../design-system/ActionBar.tsx";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { Tabs } from "../../design-system/Tabs.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { formatMinor } from "../../i18n/format.ts";
import { formatDateTime, formatTime } from "../../i18n/time.ts";
import type { TranslationKey } from "../../i18n/strings.ts";
import { DRAFT_FIELDS, openDraft, type DraftField, type VisitDraft } from "./draft-api.ts";
import { releaseSaver, saverFor, subscribeToSaveStates, type SaveState } from "./draft-autosave.ts";
import { OpenVisitTabs } from "./OpenVisitTabs.tsx";
import { recall, recoverable, remember, type DraftText } from "./draft-store.ts";
import { VitalsSection } from "./VitalsSection.tsx";
import { ClinicalProfileSection } from "./ClinicalProfileSection.tsx";
import { PatientHeader, usePatientHeader } from "./PatientHeader.tsx";
import { PatientHistoryModal } from "./PatientHistoryModal.tsx";
import { InvestigationsSection, PrescriptionSection } from "./OrdersSection.tsx";
import { DietButton } from "../nutrition/DietButton.tsx";
import { ProceduresSection } from "./ProceduresSection.tsx";
import { ConsumablesSection } from "../inventory/ConsumablesSection.tsx";
import { AttachmentsSection } from "./AttachmentsSection.tsx";
import { SickLeaveSection } from "./SickLeaveSection.tsx";
import { SpecialtySections } from "./SpecialtySections.tsx";
import { NO_SICK_LEAVE, type SickLeave } from "./sick-leave-api.ts";
import { EndVisitButton, EndVisitMessage, FollowUpCard, PauseControl, useEndVisit } from "./EndVisitSection.tsx";
import { VisitTotalSection } from "./VisitTotalSection.tsx";
import { PrintSection } from "./PrintSection.tsx";
import { PrintSheetButton } from "./PrintSheetButton.tsx";
import { withoutBlanks, type Vitals } from "../../domain/vitals.ts";
import { SectionLayoutContext, SectionMemory, type SectionLayout } from "./CollapsibleSection.tsx";
import { DETAIL_FIELDS, DraftNotes } from "./DraftNotes.tsx";
import { sectionsShowVitals, vitalsShown } from "./vitals-visibility.ts";
import { PreviousVisitsCard, VisitSummaryCard, VitalsCard } from "./VisitStartColumn.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export const AUTOSAVE_DELAY_MS = 2000;

const IDLE: SaveState = { kind: "idle" };
const VISIT_LAYOUT: SectionLayout = {
  embedded: new Set(["notes", "prescription", "investigations", "procedures", "consumables", "visit-total", "vitals", "attachments"]),
  headed: new Set(["procedures", "consumables", "visit-total"]),
  openByDefault: true,
};

function TotalText({ total, currency, testId, className }: { total: number | null | undefined; currency: string; testId?: string; className: string }) {
  const { t, locale } = useLocale();
  if (total === undefined) return null;
  return <span data-testid={testId} className={total === null ? "text-sm font-semibold text-danger" : `numeric ${className}`}>{total === null ? t("visitTotal.loadFailed") : formatMinor(total, currency, locale)}</span>;
}
const UNSAVED = new Set<SaveState["kind"]>(["unsaved", "saving", "failed", "stale"]);
const saveTone = (state: SaveState): SaveTone => (state.kind === "saved" ? "success" : state.kind === "failed" || state.kind === "stale" ? "danger" : "progress");

export type { SaveState };

const SAVE_KEYS: Record<SaveState["kind"], TranslationKey> = {
  idle: "draft.status.idle", unsaved: "draft.status.unsaved", saving: "draft.status.saving",
  saved: "draft.status.saved", failed: "draft.status.failed", stale: "draft.status.stale",
};
export const saveStateKey = (state: SaveState): TranslationKey => SAVE_KEYS[state.kind];

interface Props {
  authFetch: AuthFetch;
  appointmentId: string;
  currency?: string;
  delayMs?: number;
  onOpenPatient?: (patientId: string) => void;
  onOpenVisits?: () => void;
}

export function VisitDraftScreen({ authFetch, appointmentId, currency = "EGP", delayMs = AUTOSAVE_DELAY_MS, onOpenPatient, onOpenVisits }: Props) {
  const { t, locale } = useLocale();
  const [draft, setDraft] = useState<VisitDraft | null>(null);
  const [openError, setOpenError] = useState<TranslationKey | null>(null);
  const [text, setText] = useState<DraftText>({});
  const [recovered, setRecovered] = useState(false);
  const [vitals, setVitals] = useState<Vitals>({});
  const [completed, setCompleted] = useState(false);
  const [followUpDate, setFollowUpDate] = useState<string | null>(null);
  const [sickLeave, setSickLeave] = useState<SickLeave>(NO_SICK_LEAVE);
  const [showVitals, setShowVitals] = useState(true);
  const [history, setHistory] = useState<{ visit: string | null } | null>(null);
  const [totalMinor, setTotalMinor] = useState<number | null | undefined>(undefined);
  const [specialties, setSpecialties] = useState<number | null>(null);
  const [barHeight, setBarHeight] = useState(0);
  const [visitDate] = useState(() => new Date());
  const { header, reload } = usePatientHeader(authFetch, appointmentId);

  const saver = draft === null ? null : saverFor(draft.id, { authFetch, appointmentId, delayMs });
  const state = useSyncExternalStore(subscribeToSaveStates, () => saver?.state ?? IDLE, () => saver?.state ?? IDLE);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const result = await openDraft(authFetch, appointmentId);
      if (cancelled) return;
      if (!result.ok) {
        setOpenError(result.reason === "NOT_PRESENT" ? "draft.notPresent" : result.reason === "NOT_A_DOCTOR" ? "draft.notADoctor" : "draft.openFailed");
        return;
      }
      const server: DraftText = {};
      for (const field of DRAFT_FIELDS) server[field] = result.draft[field] ?? "";
      const restored = recoverable(recall(result.draft.id), result.draft.revision, server);
      saverFor(result.draft.id, { authFetch, appointmentId, delayMs }).revision = result.draft.revision;
      setDraft(result.draft);
      setText(restored.text);
      setVitals((result.draft.vitals ?? {}) as Vitals);
      setRecovered(restored.recovered);
      if (restored.recovered) saverFor(result.draft.id, { authFetch, appointmentId, delayMs }).queue(restored.text);
    })();
    return () => { cancelled = true; };
  }, [authFetch, appointmentId]);

  const flush = useCallback(async () => { await saver?.flush(); }, [saver]);
  const endVisit = useEndVisit({
    currency, authFetch, appointmentId, visitId: draft?.id ?? "", revision: () => saver?.revision ?? 0, flush,
    onCompleted: (finished) => { setCompleted(true); setFollowUpDate(finished.followUpDate); releaseSaver(finished.visitId); },
  });

  const edit = (field: DraftField, value: string) => {
    if (saver === null) return;
    setText((previous) => {
      const next = { ...previous, [field]: value };
      remember(saver.visitId, saver.revision, next, new Date());
      return next;
    });
    saver.queue({ [field]: value });
  };

  if (openError !== null) {
    return <main className="mx-auto max-w-3xl p-6"><p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{t(openError)}</p></main>;
  }
  if (draft === null) return <main className="mx-auto max-w-3xl p-6 text-sm text-ink-muted">{t("draft.opening")}</main>;

  const savedAt = state.kind === "saved" ? formatTime(state.at, locale) : "";
  const changeVitals = (next: Vitals) => { setVitals(next); saver?.queue({ vitals: next }); };
  const unsaved = !completed && UNSAVED.has(state.kind);
  const notes = (id: string, fields: readonly DraftField[]) => <DraftNotes id={id} fields={fields} text={text} completed={completed} unsaved={unsaved} onEdit={edit} />;

  return (
    <SectionMemory.Provider value={draft.doctorId}>
    <SectionLayoutContext.Provider value={VISIT_LAYOUT}>
    <main className="mx-auto min-w-0 max-w-[1600px]">
      <OpenVisitTabs authFetch={authFetch} currentAppointmentId={appointmentId} />
      <nav data-testid="visit-breadcrumb" aria-label={t("shell.nav.visits")} className="mb-1 flex flex-wrap items-center gap-2 text-sm text-ink-muted">
        {onOpenVisits === undefined ? <span>{t("shell.nav.visits")}</span>
          : <button type="button" className="hover:text-primary hover:underline" onClick={onOpenVisits}>{t("shell.nav.visits")}</button>}
        <span aria-hidden="true">/</span>
        <span aria-current="page" className="text-ink">{header?.fullNameAr ?? t("draft.title")}</span>
      </nav>
      <h2 className="mb-4 flex items-center gap-2 font-heading text-2xl font-bold text-ink">
        <Stethoscope size={24} strokeWidth={1.75} aria-hidden="true" className="text-primary" />{t("draft.title")}
      </h2>

      {header !== null && (
        <PatientHeader authFetch={authFetch} appointmentId={appointmentId} header={header} onReload={reload} visitDate={visitDate}
          status={completed ? "COMPLETED" : endVisit.paused ? "PAUSED" : "IN_CONSULTATION"} onOpenHistory={() => setHistory({ visit: null })}
          vitals={vitals} onVitals={(next) => changeVitals(withoutBlanks({ ...vitals, ...next }))} />
      )}
      {draft.resumed && !recovered && (
        <p className="mb-3 rounded-lg bg-surface-sunken px-3 py-2 text-xs text-ink-muted">{t("draft.resumed").replace("{at}", formatDateTime(draft.updatedAt, locale))}</p>
      )}
      {recovered && <p className="mb-3 rounded-lg bg-warning-soft px-3 py-2 text-xs text-ink" data-testid="recovered">{t("draft.recovered")}</p>}

      <div data-testid="visit-columns" style={{ paddingBottom: barHeight }} className="grid items-start gap-4 min-[1200px]:grid-cols-[288px_minmax(0,1fr)] min-[1366px]:grid-cols-[300px_minmax(0,1fr)_320px]">
        <div data-testid="visit-start" className="grid min-w-0 gap-4">
          <VisitSummaryCard header={header} onOpenFile={onOpenPatient}><ClinicalProfileSection authFetch={authFetch} appointmentId={appointmentId} /></VisitSummaryCard>
          {vitalsShown(showVitals, vitals) && (
            <VitalsCard>
              <VitalsSection vitals={vitals} previous={(draft.previousVitals ?? {}) as Vitals} patientDateOfBirth={draft.patientDateOfBirth ?? null} onChange={changeVitals} />
            </VitalsCard>
          )}
          <PreviousVisitsCard authFetch={authFetch} patientId={header?.patientId ?? null} currentAppointmentId={appointmentId} onOpen={(visit) => setHistory({ visit })} />
        </div>

        <div data-testid="visit-centre" className="grid min-w-0 gap-4 min-[1200px]:row-span-2 min-[1366px]:row-span-1">
          <Card padded={false} testId="visit-record">
            <Tabs testId="visit-tabs" items={[
              { id: "details", label: t("visit.tab.details"), icon: FileText, testId: "visit-tab-details", content: notes("notes", DETAIL_FIELDS) },
              ...(specialties === 0 ? [] : [{ id: "exam", label: t("visit.tab.exam"), icon: Stethoscope, testId: "visit-tab-exam", content: (
                <SpecialtySections authFetch={authFetch} appointmentId={appointmentId} visitId={draft.id} completed={completed} currency={currency}
                  onSections={(rows) => { setShowVitals(sectionsShowVitals(rows)); setSpecialties(rows.length); }} />
              ) }]),
              { id: "attachments", label: t("attachments.title"), icon: Paperclip, testId: "visit-tab-attachments",
                content: <AttachmentsSection authFetch={authFetch} appointmentId={appointmentId} visitId={draft.id} /> },
            ]} />
          </Card>
          <SickLeaveSection authFetch={authFetch} appointmentId={appointmentId} visitId={draft.id} onChange={setSickLeave} />
          <DietButton authFetch={authFetch} appointmentId={appointmentId} />
        </div>

        <div data-testid="visit-end" className="grid min-w-0 gap-4">
          <Card title={t("visit.orders.title")} icon={ClipboardList} testId="visit-orders">
            <Tabs compact items={[
              { id: "prescription", label: t("prescription.title"), icon: Pill, content: <PrescriptionSection authFetch={authFetch} appointmentId={appointmentId} visitId={draft.id} /> },
              { id: "investigations", label: t("visit.orders.investigations"), icon: FlaskConical,
                content: <InvestigationsSection authFetch={authFetch} appointmentId={appointmentId} visitId={draft.id} /> },
            ]} />
          </Card>
          <Card title={t("visit.billing.title")} icon={Receipt} testId="visit-billing"
            actions={<TotalText total={totalMinor} currency={currency} testId="visit-billing-total" className="font-heading text-2xl font-bold text-primary" />}>
            <div className="grid gap-4">
              <ProceduresSection authFetch={authFetch} appointmentId={appointmentId} visitId={draft.id} currency={currency} />
              <ConsumablesSection authFetch={authFetch} appointmentId={appointmentId} visitId={draft.id} />
              <VisitTotalSection authFetch={authFetch} appointmentId={appointmentId} visitId={draft.id} currency={currency} onTotal={setTotalMinor} />
            </div>
          </Card>
          <FollowUpCard visit={endVisit} />
        </div>
      </div>

      <ActionBar onHeight={setBarHeight}
        status={{ tone: saveTone(state), label: t(saveStateKey(state)).replace("{at}", savedAt), testId: "save-state", state: state.kind }}
        summary={totalMinor === undefined ? undefined : (
          <span data-testid="action-bar-total" className="flex items-baseline gap-2 text-sm">
            <span className="text-ink-muted">{t("visitTotal.total")}</span><TotalText total={totalMinor} currency={currency} className="font-bold text-ink" />
          </span>
        )}
        secondary={<>
          {!completed && (state.kind === "failed" || state.kind === "stale") && <Button type="button" variant="secondary" onClick={() => void flush()}>{t("draft.retry")}</Button>}
          <PauseControl visit={endVisit} />
          <PrintSheetButton kind="report" />
        </>}
        primary={<EndVisitButton visit={endVisit} />}
        notice={<EndVisitMessage visit={endVisit} />}
      />

      <PrintSection authFetch={authFetch} appointmentId={appointmentId} visitId={draft.id} doctorId={draft.doctorId} text={text} followUpDate={followUpDate} sickLeave={sickLeave} />
      {history !== null && header !== null && (
        <SectionLayoutContext.Provider value={null}>
          <PatientHistoryModal authFetch={authFetch} patientId={header.patientId} patientName={header.fullNameAr} currentAppointmentId={appointmentId}
            initialVisit={history.visit} onClose={() => setHistory(null)} />
        </SectionLayoutContext.Provider>
      )}
    </main>
    </SectionLayoutContext.Provider>
    </SectionMemory.Provider>
  );
}
