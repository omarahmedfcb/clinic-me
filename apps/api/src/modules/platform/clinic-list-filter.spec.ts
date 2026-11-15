import { matches, subscriptionState, type ClinicFacts } from "./clinic-list-filter.ts";

const NOW = new Date("2026-11-04T10:00:00Z");
const TZ = "Africa/Cairo";
const clinic = (over: Partial<ClinicFacts> = {}): ClinicFacts => ({
  tenantId: "t", name: "عيادة النيل", nameEn: "Nile Clinic", status: "ACTIVE", timezone: TZ,
  subscriptionStartsOn: "2026-01-01", renewalOn: "2026-12-31", whatsappEnabled: true, whatsappConnected: false, vaccineRemindersWaiting: 0,
  activeBranches: 1, activeDoctors: 2, maxDoctors: 3, specialties: ["DERMATOLOGY"], city: "Giza",
  accountOwnerUserId: "u1", accountOwnerName: "Sales", lastActivity: null, ...over,
});

describe("the subscription state (running / ending within 14 days / ended / no range / not started)", () => {
  test.each([
    [null, null, "NONE"],
    ["2026-01-01", "2026-12-31", "RUNNING"],
    ["2026-01-01", "2026-11-18", "ENDING"],
    ["2026-01-01", "2026-11-19", "RUNNING"],
    ["2026-01-01", "2026-11-04", "ENDING"],
    ["2026-01-01", "2026-11-03", "ENDED"],
    ["2026-12-01", "2027-11-30", "NOT_STARTED"],
  ])("%s to %s is %s", (startsOn, endsOn, expected) => {
    expect(subscriptionState(startsOn, endsOn, NOW, TZ)).toBe(expected);
  });
});

describe("every filter given must hold", () => {
  test("no filter keeps everything", () => expect(matches(clinic(), {}, NOW)).toBe(true));
  test("name search, either name, case and spaces ignored", () => {
    expect(matches(clinic(), { q: "النيل" }, NOW)).toBe(true);
    expect(matches(clinic(), { q: "  NILE " }, NOW)).toBe(true);
    expect(matches(clinic(), { q: "Shifa" }, NOW)).toBe(false);
  });
  test.each([
    [{ status: "SUSPENDED" }, false],
    [{ subscription: "RUNNING" as const }, true],
    [{ subscription: "ENDED" as const }, false],
    [{ whatsapp: "ENABLED" as const }, true],
    [{ whatsapp: "CONNECTED" as const }, false],
    [{ branches: "SINGLE" as const }, true],
    [{ branches: "MULTI" as const }, false],
    [{ specialty: "DERMATOLOGY" }, true],
    [{ specialty: "PEDIATRICS" }, false],
    [{ city: " giza" }, true],
    [{ city: "Cairo" }, false],
    [{ accountOwner: "u1" }, true],
    [{ accountOwner: "u2" }, false],
  ])("%j keeps it: %s", (query, expected) => {
    expect(matches(clinic(), query, NOW)).toBe(expected);
  });
  test("filters combine: one failing is enough", () => {
    expect(matches(clinic(), { city: "Giza", branches: "MULTI" }, NOW)).toBe(false);
  });
});
