// CHARTS-DESIGN §11: a patient's pregnancies, newest first: the facts, ACOG's redating advice (never applied), and the antenatal rows. A new
// row only from today's visit (Q2), its weight and BP bound to the visit screen's vitals. One row expanded at a time.
import { useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../../i18n/refusals.ts";
import type { TranslationKey } from "../../i18n/strings.ts";
import { AntenatalRow, type VisitVitals } from "./AntenatalRow.tsx";
import { EpisodeForm } from "./EpisodeForm.tsx";
import { ga, saveAntenatal, saveEpisode, type AntenatalInput, type Episode, type EpisodeInput, type PregnancyRecord as Record_, type Saved } from "./pregnancy-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

function EpisodeFacts({ episode }: { episode: Episode }) {
  const { t } = useLocale();
  const c = episode.current;
  const fact = (label: string, value: string, testId?: string) => (
    <div><span className="block text-[11px] text-ink-muted">{label}</span><span className="numeric text-sm text-ink" data-testid={testId}>{value}</span></div>
  );
  return (
    <div className="grid gap-2">
      <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
        {fact(t("pregnancy.lmp"), c.lmp ?? "—")}
        {fact(t("pregnancy.edd"), c.edd, "pregnancy-edd")}
        {fact(t("pregnancy.dating"), t(`pregnancy.dating.${c.dating}`))}
        {fact("G / P / A", `G${c.gravida} P${c.para}+${c.abortions}`)}
      </div>
      {c.dating === "ULTRASOUND" && c.lmpEdd !== null && <p className="numeric text-xs text-ink-muted">{t("pregnancy.eddFromLmp").replace("{date}", c.lmpEdd)}</p>}
      {episode.advice !== null && (
        <p className="text-xs text-ink-muted" data-testid="pregnancy-advice">
          {t(episode.advice.supportsRedating ? "pregnancy.advice.supports" : "pregnancy.advice.within")
            .replace("{n}", String(Math.abs(episode.advice.differenceDays))).replace("{limit}", String(episode.advice.thresholdDays))}
        </p>
      )}
      {episode.gestationalAgeToday !== null && <p className="text-sm font-semibold text-ink" data-testid="pregnancy-ga-today">{t("pregnancy.gaToday").replace("{ga}", ga(episode.gestationalAgeToday))}</p>}
      {c.closed && c.outcome !== null && (
        <p className="text-sm text-ink" data-testid="pregnancy-closed">
          {t("pregnancy.closedSummary").replace("{outcome}", t(`pregnancy.outcome.${c.outcome}` as TranslationKey)).replace("{date}", c.outcomeOn ?? "")}
        </p>
      )}
    </div>
  );
}

export function PregnancyRecord({ authFetch, record, readOnly, vitals, onVitals, onRecord }: {
  authFetch: AuthFetch; record: Record_; readOnly: boolean; vitals?: VisitVitals; onVitals?: (next: VisitVitals) => void; onRecord: (next: Record_) => void;
}) {
  const { t } = useLocale();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [form, setForm] = useState<{ episodeId?: string; closing?: boolean } | null>(null);
  const done = (result: Saved): string | null => {
    if (!result.ok) return refusalText(result, t);
    onRecord(result.record);
    setForm(null);
    return null;
  };
  const episodeSave = async (input: EpisodeInput) => done(await saveEpisode(authFetch, record.patientId, input));
  const open = record.episodes.find((episode) => !episode.current.closed) ?? null;
  const toggle = (key: string) => setExpanded((current) => (current === key ? null : key));
  const visit = record.currentVisit;

  return (
    <div className="grid max-w-[720px] gap-4" data-testid="pregnancy-record">
      {record.episodes.length === 0 && <p className="text-sm text-ink-muted" data-testid="pregnancy-none">{t("pregnancy.none")}</p>}
      {!readOnly && open === null && form === null && (record.sex === "FEMALE"
        ? <div><Button size="sm" variant="secondary" data-testid="pregnancy-open" onClick={() => setForm({})}>{t("pregnancy.open")}</Button></div>
        : <p className="text-xs text-ink-muted">{t("pregnancy.notFemale")}</p>)}
      {form !== null && form.episodeId === undefined && <EpisodeForm state={null} onSave={episodeSave} onCancel={() => setForm(null)} />}

      {record.episodes.map((episode) => {
        const visitRow = visit === null ? undefined : episode.rows.find((row) => row.visitId === visit.visitId);
        const save = async (input: Omit<AntenatalInput, "episodeId">) =>
          done(await saveAntenatal(authFetch, record.patientId, { ...input, episodeId: episode.episodeId, ...(input.visitId === undefined && visit !== null ? { appointmentId: visit.appointmentId } : {}) }));
        return (
          <section key={episode.episodeId} className="grid gap-3 rounded-xl border border-border p-3" data-testid={`pregnancy-episode-${episode.episodeId}`}>
            <EpisodeFacts episode={episode} />
            {form?.episodeId === episode.episodeId
              ? <EpisodeForm episodeId={episode.episodeId} state={episode.current} closing={form.closing} onSave={episodeSave} onCancel={() => setForm(null)} />
              : !readOnly && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="ghost" data-testid="pregnancy-edit" onClick={() => setForm({ episodeId: episode.episodeId })}>{t("pregnancy.edit")}</Button>
                  {!episode.current.closed && <Button size="sm" variant="ghost" data-testid="pregnancy-close" onClick={() => setForm({ episodeId: episode.episodeId, closing: true })}>{t("pregnancy.close")}</Button>}
                </div>
              )}
            <h3 className="text-xs font-semibold text-ink-muted">{t("pregnancy.visits")}</h3>
            <ul className="grid gap-1.5">
              {!readOnly && !episode.current.closed && visit !== null && visitRow === undefined && (
                <AntenatalRow row={null} date={visit.date} age={episode.gestationalAgeToday} expanded={expanded === "new"} readOnly={false}
                  vitals={vitals} onVitals={onVitals} onToggle={() => toggle("new")} onSave={save} />
              )}
              {episode.rows.map((row) => (
                <AntenatalRow key={`${row.visitId}-${row.trail.length}`} row={row} date={row.date} age={row.gestationalAge} expanded={expanded === row.visitId} readOnly={readOnly}
                  {...(row.visitId === visit?.visitId ? { vitals, onVitals } : {})} onToggle={() => toggle(row.visitId)} onSave={save} />
              ))}
            </ul>
            {episode.rows.length === 0 && visit === null && <p className="text-xs text-ink-muted">{t("pregnancy.noVisits")}</p>}
            {!readOnly && !episode.current.closed && visit === null && <p className="text-xs text-ink-muted">{t("pregnancy.addFromVisit")}</p>}
          </section>
        );
      })}
    </div>
  );
}
