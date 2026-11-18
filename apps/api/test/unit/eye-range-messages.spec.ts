// The eye record's refusals name the range a value must fall in (2026-11-18); each message carries its field's actual bounds, in Arabic and
// English, so a range changed in eye-exam.ts without its words fails here instead of telling a doctor the wrong limits.
import { RANGES } from "../../src/modules/ophthalmology/eye-exam.ts";
import { translate } from "../../../web/src/i18n/strings.ts";

describe("the eye record's range messages", () => {
  test.each(Object.entries(RANGES))("%s names its bounds in both languages", (field, { min, max }) => {
    for (const locale of ["ar", "en"] as const) {
      const message = translate(locale, `range.${field}` as never);
      expect(message).not.toBe(`range.${field}`);
      for (const bound of [min, max]) expect(message).toContain(String(Math.abs(bound)));
    }
  });

  test("PD reads exactly as the founder wrote it", () => {
    expect(translate("ar", "range.pd" as never)).toBe("المسافة بين الحدقتين: من 40 إلى 80 مم");
  });
});
