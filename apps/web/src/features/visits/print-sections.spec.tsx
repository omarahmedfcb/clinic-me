// Release F5, ruled 2026-11-09: the report sheet prints the filled specialty sections after the diagnosis and before the plan,
// in English (Q45) whichever language the interface is in. The patient's documents link never carries a section.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { LOCALE_STORAGE_KEY } from "../../i18n/locale-store.ts";
import { toPrintable } from "../documents/documents-api.ts";
import { PrintDocuments, type PrintableVisit } from "./PrintDocuments.tsx";
import type { VisitSection } from "./sections-api.ts";

const OBGYN: VisitSection = {
  id: "s1", code: "OBGYN", basedOnVersion: 1, revision: 0,
  fields: [
    { key: "lmp", label: "LMP", type: "date", source: "default" },
    { key: "gravida", label: "Gravida", type: "number", source: "default" },
    { key: "foetal_heart", label: "Foetal heart", type: "choice", choices: ["Not assessed", "Heard", "Not heard"], source: "default" },
    { key: "contraception", label: "Contraception", type: "text", source: "default" },
  ],
  values: { lmp: "2026-02-03", gravida: 2, foetal_heart: "Heard" },
};
const UNFILLED: VisitSection = { ...OBGYN, id: "s2", code: "OPHTHALMOLOGY", values: {} };

const VISIT: PrintableVisit = {
  patient: {
    patientId: "0192f2c3-4a5b-7c8d-9e0f-112233445566", fileNumber: 42, fullNameAr: "مريم حسن", fullNameEn: "Maryam Hassan", nameSearchLatin: "maryam hassan",
    dateOfBirth: "1990-04-02", gender: "FEMALE", phoneE164: "+201000000000", missingIntakeFields: [], allergies: [], allergiesReviewedAt: null,
    coverage: { standing: "NONE" }, visitCount: 1, lastVisitAt: null,
  } as never,
  doctorId: "d1",
  visitDate: "2026-11-09T10:00:00Z",
  complaint: "COMPLAINT-TEXT",
  diagnosis: "DIAGNOSIS-TEXT",
  treatmentPlan: "PLAN-TEXT",
  prescription: { notes: null, items: [] },
  investigations: { freeText: null, items: [] },
  followUpDate: null,
  sickLeave: { days: null, from: null, note: null },
  sections: [OBGYN, UNFILLED],
};

function renderReport(locale: "ar" | "en") {
  window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
  render(<LocaleProvider><PrintDocuments authFetch={async () => new Response("{}", { status: 404 })} visit={VISIT} /></LocaleProvider>);
  return document.body.textContent ?? "";
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("the report sheet's specialty sections (F5)", () => {
  test.each(["ar", "en"] as const)("from the %s interface: after the diagnosis, before the plan, in English, as written", (locale) => {
    const text = renderReport(locale);
    const at = (needle: string) => text.indexOf(needle);
    expect(at("DIAGNOSIS-TEXT")).toBeGreaterThan(-1);
    expect(at("Gynaecological examination")).toBeGreaterThan(at("DIAGNOSIS-TEXT"));
    expect(at("PLAN-TEXT")).toBeGreaterThan(at("Foetal heart:Heard"));
    expect(text).toContain("LMP:03 Feb 2026");
    expect(text).toContain("Gravida:2");
    expect(text).not.toContain("الفحص النسائي");
  });

  test("an empty field and a section opened but never filled are not printed", () => {
    renderReport("ar");
    expect(screen.queryByTestId("section-rows-OPHTHALMOLOGY")).toBeNull();
    expect(screen.getByTestId("section-rows-OBGYN").textContent).not.toContain("Contraception");
  });

  test("the patient's documents link never carries a section", () => {
    const printable = toPrintable({ patient: VISIT.patient, doctor: { doctorId: "d1" }, visitDate: VISIT.visitDate, diagnosis: null, treatmentPlan: null, complaint: null,
      prescription: VISIT.prescription, investigations: VISIT.investigations, followUpDate: null, sickLeave: VISIT.sickLeave, sections: [OBGYN] } as never);
    expect(printable.sections).toBeUndefined();
  });
});
