// Release F3b (TEMPLATES-DESIGN §5): «حقول تخصصي», from the account menu. Per specialty on the doctor's profile: the vendor's
// default, and the doctor's own copy once made. Changes reach future visits only; a visit already opened keeps its snapshot.
import { useCallback, useEffect, useState } from "react";
import { LayoutList, Stethoscope } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { Card, EmptyState } from "../../design-system/display.tsx";
import { PageHeader } from "../../design-system/PageHeader.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../../i18n/refusals.ts";
import type { TranslationKey } from "../../i18n/strings.ts";
import { fieldLabel } from "../visits/section-labels.ts";
import { AdoptionOffer } from "./AdoptionOffer.tsx";
import { CopyEditor } from "./CopyEditor.tsx";
import { createOwnCopy, loadOwnTemplates, type SpecialtyTemplateView } from "./section-templates-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function SectionTemplatesPage({ authFetch }: { authFetch: AuthFetch }) {
  const { t, locale } = useLocale();
  const [views, setViews] = useState<SpecialtyTemplateView[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setViews(await loadOwnTemplates(authFetch));
    } catch {
      setFailed(true);
    }
  }, [authFetch]);
  useEffect(() => void reload(), [reload]);

  async function customise(code: string): Promise<void> {
    setError(null);
    const result = await createOwnCopy(authFetch, code);
    if (!result.ok) return setError(refusalText(result, t));
    await reload();
  }

  if (failed) return <p className="p-6 text-sm text-danger">{t("sectionTemplates.loadFailed")}</p>;
  if (views === null) return <p className="p-6 text-sm text-ink-muted">{t("sectionTemplates.loading")}</p>;

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-4" data-testid="section-templates-page">
      <PageHeader level={1} icon={LayoutList} title={t("sectionTemplates.title")} subtitle={t("sectionTemplates.subtitle")} />
      {error !== null && <p role="alert" className="text-sm text-danger">{error}</p>}
      {views.length === 0 && (
        <Card><div data-testid="no-specialty"><EmptyState icon={LayoutList} title={t("sectionTemplates.title")} message={t("sectionTemplates.noSpecialty")} /></div></Card>
      )}
      {views.map((view, index) => (
        <Card key={view.code} title={t(`specialty.${view.code}` as TranslationKey)} icon={Stethoscope} order={index}>
          <div data-testid={`template-${view.code}`}>
            {view.copy === null ? (
              <div className="flex flex-col gap-3">
                <p className="text-xs text-ink-muted">{t("sectionTemplates.usingDefault")}</p>
                <ol className="flex flex-col gap-1.5 text-sm" data-testid={`defaults-${view.code}`}>
                  {view.defaults.map((field) => <li key={field.key} className="rounded-lg border border-border bg-surface px-3 py-1.5">{fieldLabel(field, { t, locale })}<span className="ms-2 text-xs text-ink-subtle">{t(`sectionTemplates.type.${field.type}`)}{field.unit === undefined ? "" : ` · ${field.unit}`}</span></li>)}
                </ol>
                <Button variant="secondary" data-testid={`customise-${view.code}`} onClick={() => void customise(view.code)}>{t("sectionTemplates.customise")}</Button>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <AdoptionOffer authFetch={authFetch} view={view} onAdopted={() => void reload()} />
                <CopyEditor key={`${view.copy.id}-${view.copy.basedOnVersion}`} authFetch={authFetch} copy={view.copy} onSaved={() => void reload()} />
              </div>
            )}
          </div>
        </Card>
      ))}
    </main>
  );
}
