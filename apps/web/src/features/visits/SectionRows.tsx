// A visit's filled specialty sections as labelled English rows, read-only: the past visit's view now, the report sheet in F5.
// A section with no values, or a field left empty, is not shown at all.
import { useEffect, useState } from "react";
import { useLocale } from "../../i18n/locale-context.tsx";
import { formatDate as formatClinicDate, NUMERIC_DATE } from "../../i18n/time.ts";
import { translatorFor, type TranslationKey } from "../../i18n/strings.ts";
import { filledSections, isChart, loadSections, type SectionField, type SectionValue, type VisitSection } from "./sections-api.ts";
import { Odontogram } from "./odontogram/Odontogram.tsx";
import { asOdontogram, findingLines, type OdontogramValue } from "./odontogram/odontogram-model.ts";
import { Audiogram } from "../hearing/Audiogram.tsx";
import { height as chartHeight, width as chartWidth } from "../hearing/audiogram-geometry.ts";
import type { HearingState } from "../hearing/hearing-api.ts";
import { ptaText } from "../hearing/hearing-rules.ts";

// CHARTS-DESIGN §14.4: at most 60 mm high and 47 mm wide on the report, the chart's own aspect, with PTA per ear under it.
const REPORT_CHART_MM = Math.min(60, (47 * chartHeight) / chartWidth);
function PrintedAudiogram({ hearing }: { hearing: HearingState }) {
  return (
    <div className="mt-1 shrink-0" data-testid="report-audiogram" style={{ width: `${(REPORT_CHART_MM * chartWidth) / chartHeight}mm` }}>
      <Audiogram value={hearing.audiogram} style={{ width: "100%", height: `${REPORT_CHART_MM}mm` }} testId="report-audiogram-chart" />
      <p className="mt-1 text-[9px]">{ptaText("R PTA (WHO, 4f)", hearing.ptaRight)}</p>
      <p className="text-[9px]">{ptaText("L PTA (WHO, 4f)", hearing.ptaLeft)}</p>
    </div>
  );
}

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
const EN = translatorFor("en");

export function sectionValueText(field: SectionField, value: SectionValue, formatDate: (iso: string) => string = (iso) => iso): string {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "object") return findingLines(asOdontogram(value) ?? { dentition: "PERMANENT", teeth: {} }).join(" | ") || "nothing recorded";
  if (field.type === "date" && typeof value === "string") return formatDate(value);
  return field.unit === undefined ? String(value) : `${String(value)} ${field.unit}`;
}

function Trail({ section }: { section: VisitSection }) {
  const { t, locale } = useLocale();
  const revisions = section.revisions ?? [];
  if (revisions.length === 0) return null;
  const fieldOf = (key: string) => section.fields.find((field) => field.key === key);
  return (
    <ul className="mt-2 flex flex-col gap-1 border-t border-border pt-2 text-xs" dir="auto" data-testid={`section-trail-${section.code}`}>
      <li className="font-semibold text-ink-muted">{t("visit.revisions")}</li>
      {revisions.map((revision) => (
        <li key={revision.id} className="text-ink">
          <span className="numeric text-ink-subtle">{formatClinicDate(revision.createdAt, locale, NUMERIC_DATE)}</span>{" — "}
          {revision.reason}
          <span className="block text-ink-muted" dir="ltr" lang="en">
            {`Before: ${Object.entries(revision.previousValues).map(([key, value]) => {
              const field = fieldOf(key);
              return field === undefined ? `${key}: ${String(value)}` : `${field.label}: ${sectionValueText(field, value)}`;
            }).join("; ") || "empty"}`}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function SectionRows({ sections, formatDate, withTrail = false, hearing = null }: {
  sections: VisitSection[]; formatDate?: (iso: string) => string; withTrail?: boolean; hearing?: HearingState | null;
}) {
  return (
    <>
      {filledSections(sections).map((section) => (
        <div key={section.id} dir="ltr" lang="en" data-testid={`section-rows-${section.code}`}>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-600">{EN(`specialty.${section.code}` as TranslationKey)}</p>
          <div className="flex items-start gap-4 break-inside-avoid">
          {section.code === "ENT" && hearing !== null && <PrintedAudiogram hearing={hearing} />}
          <dl className="mt-1 grid min-w-0 flex-1 gap-1 text-sm">
            {section.fields.filter((field) => field.component === "odontogram" && asOdontogram(section.values[field.key]) !== undefined).map((field) => (
              <div key={field.key} data-testid={`section-chart-rows-${field.key}`}>
                <dt className="font-medium">{`${field.label}:`}</dt>
                <dd className="mt-1 flex items-start gap-4 break-inside-avoid" data-testid={`section-chart-record-${field.key}`}>
                  <div className="w-1/3 shrink-0"><Odontogram value={asOdontogram(section.values[field.key])} testId={`printed-chart-${field.key}`} /></div>
                  <ul className="min-w-0 flex-1 text-sm">{findingLines(asOdontogram(section.values[field.key]) as OdontogramValue).map((line) => <li key={line}>{line}</li>)}</ul>
                </dd>
              </div>
            ))}
            {section.fields.filter((field) => !isChart(field) && section.values[field.key] !== undefined).map((field) => (
              <div key={field.key} className="flex gap-2">
                <dt className="font-medium">{`${field.label}:`}</dt>
                <dd className="whitespace-pre-wrap">{sectionValueText(field, section.values[field.key] as SectionValue, formatDate)}</dd>
              </div>
            ))}
          </dl>
          </div>
          {withTrail && <Trail section={section} />}
        </div>
      ))}
    </>
  );
}

export function useVisitSections(authFetch: AuthFetch, appointmentId: string, visitId: string | null, version = 0): VisitSection[] {
  const [sections, setSections] = useState<VisitSection[]>([]);
  useEffect(() => {
    if (visitId === null) return;
    let cancelled = false;
    void loadSections(authFetch, appointmentId, visitId).then((rows) => { if (!cancelled) setSections(rows); });
    return () => { cancelled = true; };
  }, [authFetch, appointmentId, visitId, version]);
  return sections;
}
