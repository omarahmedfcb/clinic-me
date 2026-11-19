// CHARTS-DESIGN §13.6: a plan starts empty, from a template, or from the patient's previous plan, and saves as a template («خاص بي»);
// its author or an admin updates one in place, and anyone else saves their own copy, «نسخة من …», the original untouched.
import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../../i18n/refusals.ts";
import { EMPTY_PLAN, type DietPlan } from "./diet-totals.ts";
import { archiveTemplate, loadTemplates, saveTemplate, type DietTemplate } from "./nutrition-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function TemplateBar({ authFetch, plan, previous, disabled, onStart }: {
  authFetch: AuthFetch; plan: DietPlan; previous: DietPlan | null; disabled: boolean; onStart: (plan: DietPlan) => void;
}) {
  const { t } = useLocale();
  const [templates, setTemplates] = useState<DietTemplate[]>([]);
  const [from, setFrom] = useState("");
  const [loaded, setLoaded] = useState<DietTemplate | null>(null);
  const [name, setName] = useState("");
  const [only, setOnly] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { void loadTemplates(authFetch).then(setTemplates); }, [authFetch]);

  const options = [
    { value: "", label: t("nutrition.startEmpty") },
    ...(previous === null ? [] : [{ value: "previous", label: t("nutrition.previous") }]),
    ...templates.map((template) => ({ value: template.id, label: t("nutrition.template.by").replace("{name}", template.name).replace("{author}", template.authorName) })),
  ];
  const start = () => {
    const template = templates.find((candidate) => candidate.id === from) ?? null;
    setLoaded(template);
    if (template !== null) {
      setName(template.mayEdit ? template.name : t("nutrition.template.copyOf").replace("{name}", template.name));
      setOnly(template.mayEdit ? template.private : false);
    }
    onStart(from === "previous" && previous !== null ? previous : template?.plan ?? EMPTY_PLAN);
  };
  const save = async (asNew: boolean) => {
    const result = await saveTemplate(authFetch, { ...(asNew || loaded === null ? {} : { id: loaded.id }), name, private: only, plan });
    if (!result.ok) { setError(refusalText(result, t)); return; }
    setError(null); setLoaded(result.template);
    setTemplates(await loadTemplates(authFetch));
  };
  const archive = async () => {
    if (loaded === null) return;
    const result = await archiveTemplate(authFetch, loaded.id);
    if (!result.ok) { setError(refusalText(result, t)); return; }
    setLoaded(null); setTemplates(await loadTemplates(authFetch));
  };

  return (
    <div className="grid gap-2 rounded-lg border border-border p-3" data-testid="template-bar">
      <div className="flex flex-wrap items-end gap-2">
        <Select label={t("nutrition.startFrom")} value={from} disabled={disabled} options={options} data-testid="plan-start-from" onChange={(event) => setFrom(event.target.value)} />
        <Button size="sm" variant="secondary" disabled={disabled} data-testid="plan-start" onClick={start}>{t("nutrition.apply")}</Button>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <TextInput label={t("nutrition.template.name")} value={name} disabled={disabled} data-testid="template-name" onChange={(event) => setName(event.target.value)} />
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={only} disabled={disabled} data-testid="template-private" onChange={(event) => setOnly(event.target.checked)} />
          {t("nutrition.template.private")}
        </label>
        <Button size="sm" variant="ghost" disabled={disabled || name.trim() === ""} data-testid="template-save" onClick={() => void save(true)}>
          {t(loaded !== null && !loaded.mayEdit ? "nutrition.template.saveCopy" : "nutrition.template.save")}
        </Button>
        {loaded?.mayEdit === true && (
          <>
            <Button size="sm" variant="ghost" disabled={disabled} data-testid="template-update" onClick={() => void save(false)}>{t("nutrition.template.update")}</Button>
            <Button size="sm" variant="ghost" disabled={disabled} data-testid="template-archive" onClick={() => void archive()}>{t("nutrition.template.archive")}</Button>
          </>
        )}
      </div>
      {error !== null && <p role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  );
}
