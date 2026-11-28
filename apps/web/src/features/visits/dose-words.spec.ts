// QA 2026-11-28 B4: a line with units reads in words; a line from before units reads as written, marked when a part is missing.
import { describe, expect, test } from "vitest";
import { doseWords, incompleteDose } from "./dose-words.ts";

const line = (patch: Record<string, string | null>) => ({
  dose: "1", doseUnit: "TABLET", frequency: "3", frequencyUnit: "PER_DAY", duration: "7", durationUnit: "DAYS", ...patch,
});

describe("a prescription line in words", () => {
  test("the founder's line: «قرص · 3 مرات يوميًا · 7 أيام»", () => {
    const words = doseWords(line({}));
    expect([words.dosage, words.duration].join(" · ")).toBe("قرص · 3 مرات يوميًا · 7 أيام");
    expect(words.noDose).toBe(false);
  });

  test("Arabic counting: one, two, three to ten, eleven and more, a half, and units that do not inflect", () => {
    expect(doseWords(line({ dose: "2" })).dosage).toBe("قرصان · 3 مرات يوميًا");
    expect(doseWords(line({ dose: "0.5" })).dosage).toBe("نصف قرص · 3 مرات يوميًا");
    expect(doseWords(line({ dose: "5", doseUnit: "ML", frequency: "2" })).dosage).toBe("5 مل · مرتين يوميًا");
    expect(doseWords(line({ frequency: "8", frequencyUnit: "EVERY_HOURS" })).dosage).toBe("قرص · كل 8 ساعات");
    expect(doseWords(line({ frequency: "", frequencyUnit: "AS_NEEDED" })).dosage).toBe("قرص · عند اللزوم");
    expect(doseWords(line({ duration: "14" })).duration).toBe("14 يومًا");
    expect(doseWords(line({ duration: "2", durationUnit: "WEEKS" })).duration).toBe("أسبوعين");
    expect(doseWords(line({ duration: "", durationUnit: "ONGOING" })).duration).toBe("مستمر");
  });

  test("a line from before units prints as it was written", () => {
    const words = doseWords({ dose: "1 tab", frequency: "3x", duration: "7 days" });
    expect(words).toEqual({ dosage: "1 tab · 3x", duration: "7 days", noDose: false });
  });

  test("and is marked «بدون جرعة» when a part is missing, rather than leaving a silent gap", () => {
    expect(doseWords({ dose: "", frequency: "", duration: "" }).noDose).toBe(true);
    expect(doseWords({ dose: "1", frequency: "3", duration: "" }).noDose).toBe(true);
  });

  test("the form refuses the same lines the API does", () => {
    expect(incompleteDose(line({}))).toEqual([]);
    expect(incompleteDose({ dose: "", frequency: "", duration: "" })).toEqual(["dose", "frequency", "duration"]);
    expect(incompleteDose(line({ dose: "0" }))).toEqual(["dose"]);
    expect(incompleteDose(line({ frequencyUnit: "AS_NEEDED" }))).toEqual(["frequency"]);
  });
});
