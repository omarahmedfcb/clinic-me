// Every trend series the API can emit has a title in both languages, read from the API's own lists (2026-11-21): the hearing and
// nutrition series rendered records.series.ptaRight as a raw key because a template-literal key escaped the type check and no guard read them.
import { TREND_RECORD_KEYS, TREND_VITALS } from "../../src/modules/clinical/trend-series.ts";
import { translate } from "../../../web/src/i18n/strings.ts";

const keys = [...TREND_RECORD_KEYS.map((key) => `records.series.${key}`), ...TREND_VITALS.map((vital) => `vitals.${vital.key}`)];

describe("trend series titles", () => {
  test("the lists were read", () => {
    expect(TREND_RECORD_KEYS.length).toBeGreaterThan(5);
    expect(TREND_VITALS.length).toBeGreaterThan(3);
  });

  test.each(keys)("%s has an Arabic and an English title", (key) => {
    for (const locale of ["ar", "en"] as const) expect(translate(locale, key as never)).not.toBe(key);
  });
});
