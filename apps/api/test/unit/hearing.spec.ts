// CHARTS-DESIGN §14.1 and §14.3: the audiogram's cells and PTA (WHO, four frequencies), pinned, and none when a frequency is missing.
import { audiogramProblems, isEmptyAudiogram, pta, EMPTY_AUDIOGRAM, type EarThresholds } from "../../src/modules/ent/hearing.ts";

const cell = (db: number, extra: Partial<{ masked: boolean; noResponse: boolean }> = {}) => ({ db, masked: false, noResponse: false, ...extra });
const ear = (air: Record<string, ReturnType<typeof cell>>): EarThresholds => ({ air, bone: {} });

describe("PTA (WHO, 4 frequencies)", () => {
  test("the mean of air at 500, 1000, 2000 and 4000 Hz, one decimal; 250 and 8000 do not count", () => {
    expect(pta(ear({ 250: cell(0), 500: cell(10), 1000: cell(15), 2000: cell(25), 4000: cell(45), 8000: cell(70) }))).toEqual({ value: 23.8, missing: [] });
    expect(pta(ear({ 500: cell(20), 1000: cell(20), 2000: cell(20), 4000: cell(20) }))).toEqual({ value: 20, missing: [] });
  });

  test("a blank or no-response frequency gives no PTA, naming each one missing", () => {
    expect(pta(ear({ 500: cell(10), 1000: cell(15), 2000: cell(25) }))).toEqual({ value: null, missing: [4000] });
    expect(pta(ear({ 500: cell(10), 1000: cell(15, { noResponse: true }), 2000: cell(25), 4000: cell(110, { noResponse: true }) }))).toEqual({ value: null, missing: [1000, 4000] });
    expect(pta(ear({}))).toEqual({ value: null, missing: [500, 1000, 2000, 4000] });
  });

  test("bone conduction never enters PTA", () => {
    expect(pta({ air: { 500: cell(30), 1000: cell(30), 2000: cell(30), 4000: cell(30) }, bone: { 500: cell(0) } })).toEqual({ value: 30, missing: [] });
  });
});

describe("the audiogram's cells", () => {
  test("−10 to 120 dB HL in 5 dB steps at the six frequencies; every invalid cell named at once", () => {
    const { fields } = audiogramProblems({ right: { air: { 1000: cell(-15), 2000: cell(12), 3000: cell(20) } }, left: { bone: { 4000: cell(125) } } });
    expect(fields).toEqual(["right.air.1000", "right.air.2000", "right.air.3000", "left.bone.4000"]);
  });

  test("a well-formed audiogram keeps blanks blank, and masked and no-response marks", () => {
    const { audiogram, fields } = audiogramProblems({ right: { air: { 500: cell(-10), 8000: cell(120, { noResponse: true }) }, bone: { 500: cell(5, { masked: true }) } } });
    expect(fields).toEqual([]);
    expect(audiogram?.right.air["8000"]).toEqual({ db: 120, masked: false, noResponse: true });
    expect(audiogram?.right.bone["500"]).toEqual({ db: 5, masked: true, noResponse: false });
    expect(audiogram?.left).toEqual({ air: {}, bone: {} });
  });

  test("an audiogram with no cell is empty, so it prints nothing", () => {
    expect(isEmptyAudiogram(EMPTY_AUDIOGRAM)).toBe(true);
    expect(isEmptyAudiogram({ ...EMPTY_AUDIOGRAM, left: { air: { 500: cell(10) }, bone: {} } })).toBe(false);
  });
});
