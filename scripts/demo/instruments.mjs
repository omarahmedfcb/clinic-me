// Each specialty's minute on the visit screen, in English, with values a clinic would really enter; a missing control is logged
// and skipped, so one changed testid costs a shot, not the take.
import { choose, click, type, wait } from "./stage.mjs";
import { HOLD_MS } from "./scenarios.mjs";

async function soft(label, step) {
  try { await step(); } catch (error) { console.log(`  skipped ${label}: ${error.message.split("\n")[0]}`); }
}

async function field(page, key, value) {
  let control = page.getByTestId(`section-field-${key}`).first();
  await control.waitFor({ timeout: 3000 });
  const tag = await control.evaluate((element) => element.tagName);
  if (!["INPUT", "SELECT", "TEXTAREA"].includes(tag)) control = control.locator("input, select, textarea").first();
  if ((await control.evaluate((element) => element.tagName)) === "SELECT") await choose(page, control, value);
  else await type(page, control, value);
  await wait(700);
}

const fields = async (page, pairs) => { for (const [key, value] of pairs) await soft(key, () => field(page, key, value)); };
const fill = (page, testId, value) => type(page, page.getByTestId(testId), value);

async function vitals(page, pairs) {
  const card = page.getByTestId("visit-vitals");
  for (const [label, value] of pairs) {
    await soft(`vitals ${label}`, () => type(page, card.getByLabel(new RegExp(`^${label}`)).first(), value));
    await wait(500);
  }
}

async function examTab(page) {
  await click(page, page.getByRole("tab", { name: "Clinical examination" }));
  await wait(900);
}

async function drawer(page, opener, steps) {
  await click(page, page.getByTestId(opener));
  await wait(1200);
  try {
    await steps();
    await wait(HOLD_MS);
  } finally {
    await page.keyboard.press("Escape");
    await wait(800);
    const close = page.getByRole("dialog").getByRole("button", { name: "Close" }).first();
    if (await close.isVisible().catch(() => false)) { await click(page, close); await wait(800); }
  }
}

export const NOTES = {
  FAMILY_MEDICINE: { complaint: "Headaches, 2 weeks", examination: "BP 150/95", diagnosis: "Hypertension, new" },
  PAEDIATRICS: { complaint: "Routine check, 18 months", examination: "Well, active", diagnosis: "Healthy growth" },
  OBGYN: { complaint: "Antenatal follow-up", examination: "Fundus at 28 cm", diagnosis: "Pregnancy, 28 weeks" },
  OPHTHALMOLOGY: { complaint: "Blurred distance vision", examination: "Clear media", diagnosis: "Myopia" },
  DENTISTRY: { complaint: "Pain upper right molar", examination: "Deep caries 16", diagnosis: "Dental caries" },
  NUTRITION: { complaint: "Weight loss plan", examination: "BMI 31", diagnosis: "Obesity, class I" },
  ENT: { complaint: "Hearing loss, right ear", examination: "Intact drums", diagnosis: "Sensorineural loss" },
  DERMATOLOGY: { complaint: "Itchy rash, forearms", examination: "Papules, both forearms", diagnosis: "Contact dermatitis" },
};

export const INSTRUMENTS = {
  FAMILY_MEDICINE: async (page, take) => {
    take.shot("instrument");
    await vitals(page, [["Weight", "84"], ["Height", "175"], ["Systolic", "150"], ["Diastolic", "95"], ["Pulse", "82"], ["Temperature", "37"]]);
    await wait(HOLD_MS);
    await examTab(page);
    take.shot("instrument-section");
    await fields(page, [["problem_duration", "2 weeks"], ["chronic_conditions", "None known"], ["smoking", "Current"], ["bmi", "27.4"],
      ["screening_due", "Lipids, HbA1c"], ["referral_needed", "no"]]);
    await wait(HOLD_MS);
  },
  PAEDIATRICS: async (page, take) => {
    await examTab(page);
    take.shot("instrument");
    await fields(page, [["weight", "11"], ["height", "82"], ["head_circumference", "47"], ["feeding", "Family diet"],
      ["vaccination_up_to_date", "no"], ["developmental_concerns", "None, walking well"]]);
    await wait(HOLD_MS);
    take.shot("instrument-vaccinations");
    await soft("vaccinations", () => drawer(page, "vaccinations-open", async () => {
      await wait(1500);
      const due = page.locator('[data-testid^="vaccination-given-"]:not([data-testid^="vaccination-given-on-"]):not(:disabled):not(:checked)');
      for (let index = 0; index < 2; index += 1) {
        const given = due.first();
        if (!(await given.isVisible().catch(() => false))) break;
        const dose = (await given.getAttribute("data-testid")).replace("vaccination-given-", "");
        await click(page, given);
        await wait(800);
        await click(page, page.getByTestId(`vaccination-save-${dose}`));
        await wait(1500);
      }
    }));
  },
  OBGYN: async (page, take) => {
    take.shot("instrument");
    await soft("pregnancy", () => drawer(page, "record-pregnancy-open", async () => {
      await wait(1500);
      take.shot("instrument-antenatal");
      await click(page, page.getByTestId("antenatal-toggle-new"));
      await fill(page, "antenatal-weightKg-new", "68");
      await fill(page, "antenatal-fundal-new", "28");
      await fill(page, "antenatal-fhr-new", "146");
      await click(page, page.getByTestId("antenatal-save-new"));
      await wait(1500);
    }));
    await examTab(page);
    take.shot("instrument-section");
    await vitals(page, [["Systolic", "110"], ["Diastolic", "70"], ["Pulse", "84"]]);
    await fields(page, [["contraception", "Not applicable"], ["pregnancy_test", "Positive"]]);
    await wait(HOLD_MS);
  },
  OPHTHALMOLOGY: async (page, take) => {
    take.shot("instrument");
    await soft("refraction", () => drawer(page, "record-eyes-open", async () => {
      await click(page, page.getByTestId("eye-toggle-new"));
      for (const [id, value] of [["eye-od-iop-new", "15"], ["eye-os-iop-new", "16"], ["eye-od-sphere-new", "-1.25"], ["eye-od-cylinder-new", "-0.50"],
        ["eye-od-axis-new", "180"], ["eye-os-sphere-new", "-1.00"], ["eye-os-cylinder-new", "-0.25"], ["eye-os-axis-new", "170"], ["eye-pd-distance-new", "62"]]) {
        await soft(id, () => fill(page, id, value));
        await wait(400);
      }
      await click(page, page.getByTestId("eye-save-new"));
      await wait(1500);
    }));
    await examTab(page);
    take.shot("instrument-section");
    await fields(page, [["anterior_segment", "Clear cornea, quiet AC"], ["fundus", "Healthy disc, flat macula"], ["glasses_worn", "no"]]);
    await wait(HOLD_MS);
  },
  DENTISTRY: async (page, take) => {
    await examTab(page);
    take.shot("instrument");
    for (const [tooth, pick] of [["16", "surface-O-CARIES"], ["26", "surface-M-FILLED"], ["36", "tooth-condition-CROWN"], ["46", "tooth-condition-MISSING"]]) {
      await soft(`tooth ${tooth}`, async () => {
        await click(page, page.getByTestId(`tooth-${tooth}`));
        await wait(700);
        await click(page, page.getByTestId(pick));
        await wait(700);
        await click(page, page.getByTestId("tooth-panel-close"));
        await wait(700);
      });
    }
    await wait(HOLD_MS);
    take.shot("instrument-section");
    await fields(page, [["chief_dental_complaint", "Pain on chewing"], ["oral_hygiene", "Fair"], ["procedure_done", "Composite filling 16"]]);
    await wait(HOLD_MS);
  },
  NUTRITION: async (page, take) => {
    take.shot("instrument");
    await vitals(page, [["Weight", "92"], ["Height", "172"]]);
    await soft("body measures", () => drawer(page, "record-nutrition-open", async () => {
      await fill(page, "nutrition-waist", "104");
      await fill(page, "nutrition-fat", "33");
      await fill(page, "nutrition-target", "78");
      await click(page, page.getByTestId("nutrition-save"));
      await wait(1500);
    }));
    await examTab(page);
    take.shot("instrument-section");
    await fields(page, [["activity_level", "Light"], ["diet_history", "Skips breakfast, late dinners"], ["dietary_notes", "1,600 kcal, high protein"]]);
    await wait(HOLD_MS);
  },
  ENT: async (page, take) => {
    take.shot("instrument");
    await soft("audiogram", () => drawer(page, "record-hearing-open", async () => {
      const right = ["20", "25", "35", "45", "55", "60"];
      const left = ["10", "10", "15", "15", "20", "25"];
      for (const [index, hz] of ["250", "500", "1000", "2000", "4000", "8000"].entries()) {
        await soft(`right ${hz}`, () => fill(page, `hearing-right.air.${hz}`, right[index]));
        await soft(`left ${hz}`, () => fill(page, `hearing-left.air.${hz}`, left[index]));
      }
      await click(page, page.getByTestId("hearing-save"));
      await wait(1500);
    }));
    await examTab(page);
    take.shot("instrument-section");
    await fields(page, [["ear_findings", "Both drums intact"], ["hearing_complaint", "yes"], ["tinnitus", "yes"], ["vertigo", "no"]]);
    await wait(HOLD_MS);
  },
  DERMATOLOGY: async (page, take) => {
    await examTab(page);
    take.shot("instrument");
    await fields(page, [["lesion_site", "Both forearms"], ["morphology", "Papule"], ["distribution", "Symmetrical"], ["duration", "10 days"],
      ["itch", "yes"], ["fitzpatrick_type", "III"], ["previous_treatment", "None"], ["photos_taken", "yes"]]);
    await wait(HOLD_MS);
  },
};
