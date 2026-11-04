// Release item C: up to five free lines per language (specialty, fellowships, ...), one per row, printed under the doctor's
// name on the sheets and letterhead. Blank rows are dropped; a sixth line is shown as an error and blocks the save.
import { Textarea } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";

export const PROFILE_LINES_MAX = 5;

/** The rows as the server stores them: trimmed, blank ones dropped. */
export const toLines = (text: string): string[] => text.split("\n").map((line) => line.trim()).filter((line) => line !== "");

export const sameLines = (a: string[], b: string[]): boolean => a.length === b.length && a.every((line, i) => line === b[i]);

export function ProfileLinesFields({ ar, en, disabled, onAr, onEn }: { ar: string; en: string; disabled: boolean; onAr: (text: string) => void; onEn: (text: string) => void }) {
  const { t } = useLocale();
  const tooMany = (text: string) => (toLines(text).length > PROFILE_LINES_MAX ? t("doctors.field.profileLinesTooMany") : undefined);
  return (
    <>
      <Textarea label={t("doctors.field.profileLinesAr")} hint={t("doctors.field.profileLinesHint")} rows={3} dir="rtl" disabled={disabled}
        value={ar} error={tooMany(ar)} data-testid="doctor-profile-lines-ar" onChange={(event) => onAr(event.target.value)} />
      <Textarea label={t("doctors.field.profileLinesEn")} rows={3} dir="ltr" disabled={disabled}
        value={en} error={tooMany(en)} data-testid="doctor-profile-lines-en" onChange={(event) => onEn(event.target.value)} />
    </>
  );
}
