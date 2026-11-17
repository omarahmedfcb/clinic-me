// CHARTS-DESIGN §6 (T): the patient's numbers over completed visits, on the past visit and the doctor's record, never the reception card.
// The last 12 visits by default and all on request; a read that failed says so rather than looking like an empty history.
import { useEffect, useState } from "react";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { TrendChart } from "./TrendChart.tsx";
import { loadTrends, RECENT_POINTS, windowed, type TrendSeries } from "./trends-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function TrendsPanel({ authFetch, appointmentId, currentVisitId }: { authFetch: AuthFetch; appointmentId: string; currentVisitId?: string }) {
  const { t } = useLocale();
  const [series, setSeries] = useState<TrendSeries[] | null | undefined>(undefined);
  const [all, setAll] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setSeries(undefined);
    void loadTrends(authFetch, appointmentId).then((loaded) => { if (!cancelled) setSeries(loaded); });
    return () => { cancelled = true; };
  }, [authFetch, appointmentId]);

  if (series === undefined) return null;
  const longest = Math.max(0, ...(series ?? []).map((s) => s.points.length));
  const title = (s: TrendSeries) => (s.source === "VITALS" ? t(`vitals.${s.key}` as TranslationKey)
    : s.source === "RECORD" ? t(`records.series.${s.key}` as TranslationKey) : (s.label ?? s.key));

  return (
    <section className="grid gap-3 border-t border-border pt-3" data-testid="trends">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h5 className="text-xs font-semibold text-ink-muted">{t("trends.title")}</h5>
        {longest > RECENT_POINTS && (
          <button type="button" className="text-xs text-primary underline" data-testid="trends-window" onClick={() => setAll((open) => !open)}>
            {all ? t("trends.showRecent") : t("trends.showAll")}
          </button>
        )}
      </div>
      {series === null ? (
        <p role="alert" className="text-sm text-danger" data-testid="trends-failed">{t("trends.loadFailed")}</p>
      ) : series.length === 0 ? (
        <p className="text-sm text-ink-subtle" data-testid="trends-empty">{t("trends.empty")}</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {series.map((s) => (
            <TrendChart key={s.id} testId={`trend-${s.id}`} title={title(s)} unit={s.unit} points={windowed(s.points, all)} currentVisitId={currentVisitId} />
          ))}
        </div>
      )}
    </section>
  );
}
