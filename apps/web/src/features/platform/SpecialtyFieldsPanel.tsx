// Release F6 (TEMPLATES-DESIGN §8): the fields doctors added to their copies, per specialty, to improve the defaults. Labels
// and counts only; a label appears once two doctors added it (ruled 2026-11-03). Nothing names a doctor, clinic or patient.
import { useEffect, useState } from "react";
import { Card, EmptyState } from "../../design-system/display.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { translatorFor, type TranslationKey } from "../../i18n/strings.ts";
import { send } from "./platform-api.ts";

export interface AddedSpecialtyField {
  code: string;
  label: string;
  fieldType: string;
  doctors: number;
  clinics: number;
}

const EN = translatorFor("en");

export async function loadAddedSpecialtyFields(): Promise<AddedSpecialtyField[]> {
  const response = await send("/platform/specialty-fields");
  if (!response.ok) throw new Error(`GET /platform/specialty-fields -> ${response.status}`);
  const body = (await response.json()) as { fields?: unknown };
  if (!Array.isArray(body.fields)) throw new Error("GET /platform/specialty-fields -> unreadable payload");
  return body.fields as AddedSpecialtyField[];
}

export function SpecialtyFieldsPanel() {
  const { t } = useLocale();
  const [fields, setFields] = useState<AddedSpecialtyField[] | "failed" | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadAddedSpecialtyFields().then((rows) => { if (!cancelled) setFields(rows); }, () => { if (!cancelled) setFields("failed"); });
    return () => { cancelled = true; };
  }, []);

  if (fields === null) return <Spinner />;
  if (fields === "failed") return <p className="text-sm text-danger">{t("console.specialtyFields.failed")}</p>;
  const codes = [...new Set(fields.map((field) => field.code))];

  return (
    <div className="flex flex-col gap-4" data-testid="specialty-fields-panel">
      <p className="text-sm text-ink-muted">{t("console.specialtyFields.note")}</p>
      {codes.length === 0 ? (
        <EmptyState title={t("console.specialtyFields.empty")} message={t("console.specialtyFields.emptyMessage")} />
      ) : codes.map((code) => (
        <Card key={code} title={EN(`specialty.${code}` as TranslationKey)}>
          <table className="w-full text-sm" data-testid={`specialty-fields-${code}`}>
            <thead>
              <tr className="text-xs text-ink-muted">
                <th className="text-start">{t("console.specialtyFields.label")}</th>
                <th className="text-start">{t("console.specialtyFields.type")}</th>
                <th className="text-end">{t("console.specialtyFields.doctors")}</th>
                <th className="text-end">{t("console.specialtyFields.clinics")}</th>
              </tr>
            </thead>
            <tbody>
              {fields.filter((field) => field.code === code).map((field) => (
                <tr key={`${field.label}|${field.fieldType}`}>
                  <td dir="ltr" lang="en" className="text-start">{field.label}</td>
                  <td>{t(`sectionTemplates.type.${field.fieldType}` as TranslationKey)}</td>
                  <td className="numeric text-end">{field.doctors}</td>
                  <td className="numeric text-end">{field.clinics}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ))}
    </div>
  );
}
