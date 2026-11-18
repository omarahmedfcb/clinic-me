// CHARTS-DESIGN §12.1, pinned: quarter-diopter steps and ranges, the axis exactly with a non-zero cylinder, ADD positive only, a binocular PD
// of 40-80 mm in half millimetres (as Egyptian prescriptions write it), every invalid field reported at once, and the acuity scale.
import { eyeProblems, hasRx, pdProblems, VISUAL_ACUITY, type EyeRx } from "./eye-exam.ts";

const eye = (patch: Partial<EyeRx>): EyeRx => ({ iop: null, sphere: null, cylinder: null, axis: null, add: null, ...patch });

describe("the eye record's rules", () => {
  test("a prescription in quarter diopters within range is valid, and an empty one too", () => {
    expect(eyeProblems(eye({ iop: 15, sphere: -2.75, cylinder: -0.5, axis: 180, add: 1.25 }))).toEqual([]);
    expect(eyeProblems(eye({}))).toEqual([]);
    expect(eyeProblems(eye({ sphere: 0, cylinder: 0 }))).toEqual([]);
  });

  test("the axis is given exactly when the cylinder is not zero", () => {
    expect(eyeProblems(eye({ cylinder: -0.75 }))).toEqual(["axis"]);
    expect(eyeProblems(eye({ cylinder: 0, axis: 90 }))).toEqual(["axis"]);
    expect(eyeProblems(eye({ sphere: -1, axis: 90 }))).toEqual(["axis"]);
    expect(eyeProblems(eye({ cylinder: -0.75, axis: 0 }))).toEqual(["axis"]);
    expect(eyeProblems(eye({ cylinder: -0.75, axis: 181 }))).toEqual(["axis"]);
  });

  test("the near ADD is +0.25 to +4.00: negative or zero is refused", () => {
    expect(eyeProblems(eye({ add: -0.75 }))).toEqual(["add"]);
    expect(eyeProblems(eye({ add: 0 }))).toEqual(["add"]);
    expect(eyeProblems(eye({ add: 4.25 }))).toEqual(["add"]);
    expect(eyeProblems(eye({ add: 2.5 }))).toEqual([]);
  });

  test("steps and ranges: off-quarter powers and IOP out of range", () => {
    expect(eyeProblems(eye({ sphere: -2.3 }))).toEqual(["sphere"]);
    expect(eyeProblems(eye({ sphere: 30.25 }))).toEqual(["sphere"]);
    expect(eyeProblems(eye({ cylinder: -10.25, axis: 10 }))).toEqual(["cylinder"]);
    expect(eyeProblems(eye({ iop: 81 }))).toEqual(["iop"]);
  });

  test("every invalid field of an eye is reported at once, not only the first", () => {
    expect(eyeProblems(eye({ iop: 90, sphere: -2.3, add: -0.75 }))).toEqual(["iop", "sphere", "add"]);
  });

  test("PD is one binocular distance of 40 to 80 mm in half millimetres, with an optional near PD", () => {
    expect(pdProblems(64, 61)).toEqual([]);
    expect(pdProblems(62.5, null)).toEqual([]);
    expect(pdProblems(30, null)).toEqual(["pd"]);
    expect(pdProblems(81, null)).toEqual(["pd"]);
    expect(pdProblems(64.2, null)).toEqual(["pd"]);
    expect(pdProblems(30, 30)).toEqual(["pd", "nearPd"]);
  });

  test("a prescription exists when a sphere, cylinder or add is given; IOP alone is not one", () => {
    expect(hasRx(eye({ iop: 15 }))).toBe(false);
    expect(hasRx(eye({ sphere: 0 }))).toBe(true);
  });

  test("the acuity scale runs best to worst and ends at no perception of light", () => {
    expect(VISUAL_ACUITY[0]).toBe("6/4");
    expect(VISUAL_ACUITY.at(-1)).toBe("NPL");
    expect(VISUAL_ACUITY).toContain("6/7.5");
  });
});
