// CHARTS-DESIGN §3: a newer default version is offered, never applied silently, naming what it adds and what it removes.
// Adopting keeps the doctor's order, hides and own fields; a past visit keeps the fields it was opened with.
import { useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../../i18n/refusals.ts";
import { adoptLatest, versionChanges, type SpecialtyTemplateView } from "./section-templates-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function AdoptionOffer({ authFetch, view, onAdopted }: { authFetch: AuthFetch; view: SpecialtyTemplateView; onAdopted: () => void }) {
  const { t, locale } = useLocale();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changes = versionChanges(view);
  if (changes === null || view.copy === null) return null;
  const copyId = view.copy.id;

  async function adopt(): Promise<void> {
    setBusy(true);
    setError(null);
    const result = await adoptLatest(authFetch, copyId);
    setBusy(false);
    if (!result.ok) return setError(refusalText(result, t));
    onAdopted();
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface-sunken p-3 text-sm" data-testid={`adoption-${view.code}`}>
      <p className="font-medium text-ink">{t("sectionTemplates.newerVersion")}</p>
      {changes.added.length > 0 && (
        <p data-testid={`adoption-adds-${view.code}`}>{t("sectionTemplates.adds")}{" "}
          <span dir="ltr" lang="en">{changes.added.map((field) => field.label).join(", ")}</span>
        </p>
      )}
      {changes.removed.length > 0 && (
        <div data-testid={`adoption-removes-${view.code}`}>
          <p>{t("sectionTemplates.removes")}</p>
          <ul className="ms-4 list-disc">
            {changes.removed.map((field) => {
              const note = view.removalNotes[field.key]?.[locale === "ar" ? "ar" : "en"];
              return (
                <li key={field.key} data-testid={`adoption-removed-${field.key}`}>
                  <span dir="ltr" lang="en">{field.label}</span>{note === undefined ? null : <span className="text-ink-muted">{` — ${note}`}</span>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {changes.vitals !== null && (
        <p data-testid={`adoption-vitals-${view.code}`}>{t(changes.vitals === "hides" ? "sectionTemplates.vitalsHidden" : "sectionTemplates.vitalsShown")}</p>
      )}
      <p className="text-xs text-ink-muted">{t("sectionTemplates.adoptKeeps")}</p>
      {error !== null && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div>
        <Button size="sm" loading={busy} data-testid={`adopt-${view.code}`} onClick={() => void adopt()}>{t("sectionTemplates.adopt")}</Button>
      </div>
    </div>
  );
}
