// DESIGN-SYSTEM.md v2 §2: the top bar's patient search, the existing search (`GET /patients?q=`, patients.write) behind one field;
// results drop down under it and a choice opens the patient. Debounced like the patient book, and shown only to who may search.
import { useEffect, useRef, useState } from "react";
import { SearchField } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { useSession } from "../auth/session.tsx";
import { searchPatients, type PatientSummary } from "../patients/patients-api.ts";

export function PatientSearch({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { t } = useLocale();
  const { authFetch, me } = useSession();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PatientSummary[] | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const maySearch = (me.permissions["patients.write"] ?? "none") !== "none";

  useEffect(() => {
    const trimmed = query.trim();
    if (!maySearch || trimmed === "") return setResults(null);
    let cancelled = false;
    const timer = setTimeout(() => {
      void searchPatients(authFetch, trimmed).then((rows) => { if (!cancelled) setResults(rows); }, () => { if (!cancelled) setResults([]); });
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [authFetch, maySearch, query]);

  useEffect(() => {
    if (results === null) return;
    const outside = (event: MouseEvent): void => { if (!root.current?.contains(event.target as Node)) setResults(null); };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, [results]);

  if (!maySearch) return null;
  const choose = (id: string): void => { setQuery(""); setResults(null); onNavigate(`/patients/${id}`); };
  return (
    <div className="relative w-full max-w-md" ref={root} data-testid="patient-search">
      <SearchField label={t("patients.search.label")} placeholder={t("patients.search.placeholder")} value={query} role="searchbox"
        aria-controls="patient-search-results" aria-expanded={results !== null} onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Escape") setResults(null); if (event.key === "Enter" && results?.[0] !== undefined) choose(results[0].id); }} />
      {results !== null && (
        <ul id="patient-search-results" role="listbox" aria-label={t("shell.search.results")}
          className="motion-fold absolute inset-x-0 top-full z-40 mt-1 max-h-80 overflow-y-auto rounded-card border border-border bg-surface-raised p-1.5 shadow-card">
          {results.length === 0 ? <li className="px-3 py-2 text-sm text-ink-muted">{t("shell.search.none")}</li> : results.map((patient) => (
            <li key={patient.id} role="option" aria-selected={false} tabIndex={0} onClick={() => choose(patient.id)} onKeyDown={(event) => { if (event.key === "Enter") choose(patient.id); }}
              className="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm hover:bg-primary-soft">
              <bdi className="font-semibold text-ink">{patient.fullNameAr}</bdi>
              <span className="numeric text-xs text-ink-muted">{patient.phoneE164}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
