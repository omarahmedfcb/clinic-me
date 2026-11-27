// Ruled 2026-11-26: a specialty section speaks the screen's language alone, every string in it, and is named after what it holds.
// Rendered in each language with a field of every kind and the dental chart opened on a tooth; any word of the other script fails.
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { LOCALE_STORAGE_KEY } from "../../i18n/locale-store.ts";
import { translatorFor, type TranslationKey } from "../../i18n/strings.ts";
import { SPECIALTY_CODES } from "../doctors/SpecialtyPicker.tsx";
import { sectionTitle } from "./section-labels.ts";
import type { VisitSection } from "./sections-api.ts";
import { SpecialtySections } from "./SpecialtySections.tsx";
import { SectionRows } from "./SectionRows.tsx";
import { openSection } from "./open-section.ts";

const RULED: Record<string, string> = {
  DENTISTRY: "مخطط الأسنان", OBGYN: "الفحص النسائي", PAEDIATRICS: "فحص الطفل والنمو", INTERNAL_MEDICINE: "الفحص السريري",
  FAMILY_MEDICINE: "الفحص السريري", DERMATOLOGY: "الفحص الجلدي", OPHTHALMOLOGY: "فحص العين", ENT: "فحص الأنف والأذن والحنجرة",
  ORTHOPAEDICS: "فحص العظام والمفاصل", CARDIOLOGY: "فحص القلب", NUTRITION: "التقييم الغذائي",
};
const SECTIONS: VisitSection[] = [
  { id: "s1", code: "DERMATOLOGY", basedOnVersion: 1, revision: 0, values: { morphology: "Papule", itch: true }, fields: [
    { key: "lesion_site", label: "Lesion site", labelAr: "موضع الآفة", type: "text", source: "default" },
    { key: "morphology", label: "Morphology", labelAr: "شكل الآفة", type: "choice", choices: ["Macule", "Papule"], choicesAr: ["بقعة", "حطاطة"], source: "default" },
    { key: "itch", label: "Itch", labelAr: "الحكة", type: "yesno", source: "default" },
    { key: "weight", label: "Weight", labelAr: "الوزن", type: "number", unit: "kg", source: "default" },
  ] },
  { id: "s2", code: "DENTISTRY", basedOnVersion: 1, revision: 0, values: { dental_chart: { dentition: "PERMANENT", teeth: { "16": { tooth: ["CROWN"], note: "تاج قديم" } } } }, fields: [
    { key: "dental_chart", label: "Dental chart", labelAr: "مخطط الأسنان", type: "chart", component: "odontogram", source: "default" },
  ] },
];
// Units, FDI surface letters and the chart's own condition marks are notation, the same in either language.
const NOTATION = new Set(["kg", "M", "D", "O", "B", "L", "I", "P", "CR"]);
const LATIN_WORD = /[A-Za-z]+/g;
const ARABIC = /[؀-ۿ]/;
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const visibleText = (root: HTMLElement) => [root.textContent ?? "", ...[...root.querySelectorAll("option")].map((o) => o.textContent ?? ""),
  ...[...root.querySelectorAll("label")].map((l) => l.textContent ?? "")].join(" ");

afterEach(() => { cleanup(); window.localStorage.clear(); });

async function renderIn(locale: "ar" | "en") {
  window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  render(<LocaleProvider><SpecialtySections authFetch={async () => json(SECTIONS)} appointmentId="a1" visitId="v1" completed={false} /></LocaleProvider>);
  await screen.findByTestId("specialty-section-DENTISTRY");
  await openSection("specialty-DERMATOLOGY");
  await openSection("specialty-DENTISTRY");
  fireEvent.click(screen.getByTestId("tooth-16"));
  return screen.getByTestId("specialty-sections");
}

describe("each section is named after what it holds", () => {
  test.each([...SPECIALTY_CODES])("%s", (code) => {
    const ar = sectionTitle(code, translatorFor("ar"));
    const expected = RULED[code] ?? `فحص ${translatorFor("ar")(`specialty.${code}` as TranslationKey)}`;
    expect(ar).toBe(expected);
    expect(sectionTitle(code, translatorFor("en"))).not.toMatch(ARABIC);
  });
});

describe("a specialty section speaks the screen's language alone", () => {
  test("Arabic screen: Arabic labels, choices, answers, chart and tooth panel, with no English word beside them", async () => {
    const root = await renderIn("ar");
    expect(screen.getByTestId("section-specialty-DERMATOLOGY-toggle").textContent).toBe("الفحص الجلدي");
    expect(screen.getByLabelText("الوزن (kg)")).toBe(screen.getByTestId("section-field-weight"));
    const english = (visibleText(root).match(LATIN_WORD) ?? []).filter((word) => !NOTATION.has(word));
    expect(english).toEqual([]);
  });

  test("English screen: English alone, with no Arabic beside it", async () => {
    const root = await renderIn("en");
    expect(screen.getByTestId("section-specialty-DERMATOLOGY-toggle").textContent).toBe("Skin examination");
    expect(screen.getByLabelText("Weight (kg)")).toBe(screen.getByTestId("section-field-weight"));
    expect(visibleText(root)).not.toMatch(ARABIC);
  });

  test("a past visit's rows on an Arabic screen are Arabic alone too", () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, "ar");
    render(<LocaleProvider><SectionRows sections={SECTIONS} screen={{ t: translatorFor("ar"), locale: "ar" }} /></LocaleProvider>);
    const rows = screen.getByTestId("section-rows-DERMATOLOGY");
    expect(rows.textContent).toContain("الفحص الجلدي");
    expect(rows.textContent).toContain("حطاطة");
    expect((rows.textContent?.match(LATIN_WORD) ?? []).filter((word) => !NOTATION.has(word))).toEqual([]);
    const dental = screen.getByTestId("section-rows-DENTISTRY");
    expect((dental.textContent?.match(LATIN_WORD) ?? []).filter((word) => !NOTATION.has(word))).toEqual([]);
  });
});
