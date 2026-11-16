// The founder's review of the combined preview (03ceaac): the greeting uses the first name, keeping a compound Arabic first name whole.
import { describe, expect, test } from "vitest";
import { firstName } from "./home-api.ts";

describe("the first name the greeting uses", () => {
  test.each([
    ["منى سالم", "منى"],
    ["منى", "منى"],
    ["عبد الرحمن محمود الشناوي", "عبد الرحمن"],
    ["أبو بكر الصديق", "أبو بكر"],
    ["أم كلثوم إبراهيم", "أم كلثوم"],
    ["أبي العلا ماضي", "أبي العلا"],
    ["عبدالله حسن", "عبدالله"],
    ["  Amal   Hassan ", "Amal"],
    ["", ""],
  ])("%s → %s", (fullName, expected) => {
    expect(firstName(fullName)).toBe(expected);
  });

  test("a compound prefix standing alone is the whole name, not half of one", () => {
    expect(firstName("عبد")).toBe("عبد");
  });
});
