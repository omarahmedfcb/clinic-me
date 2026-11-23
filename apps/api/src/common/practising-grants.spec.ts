// Release D: the exact capability union the founder approved on 2026-11-02, written out so any change to it fails here first.
import { CAPABILITIES, DOCTOR_RECORD_GRANTS, permissionLevel, pinnedToOwnDoctor, practisingLevel } from "./permissions.ts";

const CLINICAL = ["visits.readContent", "prescriptions.readItems", "visits.write", "prescriptions.write", "appointments.completeVisit"] as const;

describe("what a doctor record adds (release D)", () => {
  test("an ADMIN gains the five clinical capabilities and, ruled 2026-11-03, recording payments at own; nothing else changes", () => {
    for (const capability of CAPABILITIES) {
      const expected = (CLINICAL as readonly string[]).includes(capability) ? "full" : capability === "payments.record" ? "own" : permissionLevel("ADMIN", capability);
      expect([capability, practisingLevel("ADMIN", capability)]).toEqual([capability, expected]);
    }
  });

  // 2026-11-19: booking joins the own-level grants, for the owner's own doctor record only (appointments/own-booking.ts).
  test("an OWNER gains the five, plus queue actions, slot override, payments, booking and their own transfers at own, never patients.write", () => {
    const own = ["appointments.queueActions", "appointments.overrideSlotConflict", "payments.record", "appointments.write", "patients.transfer.read", "patients.transfer"];
    for (const capability of CAPABILITIES) {
      const expected = (CLINICAL as readonly string[]).includes(capability) ? "full" : own.includes(capability) ? "own" : permissionLevel("OWNER", capability);
      expect([capability, practisingLevel("OWNER", capability)]).toEqual([capability, expected]);
    }
    expect(practisingLevel("OWNER", "appointments.write")).toBe("own");
    expect(permissionLevel("OWNER", "appointments.write")).toBe("none");
    expect(practisingLevel("OWNER", "patients.write")).toBe("none");
  });

  test("reception, the bot and a plain doctor gain nothing from the record", () => {
    expect(Object.keys(DOCTOR_RECORD_GRANTS).sort()).toEqual(["ADMIN", "OWNER"]);
    for (const capability of CAPABILITIES) {
      for (const role of ["RECEPTIONIST", "AI_AGENT", "DOCTOR"] as const) expect(practisingLevel(role, capability)).toBe(permissionLevel(role, capability));
    }
  });

  test("the pin follows the level held for that capability: own narrows, full does not", () => {
    expect(pinnedToOwnDoctor("OWNER", "payments.record")).toBe(true);
    expect(pinnedToOwnDoctor("OWNER", "payments.read")).toBe(false);
    expect(pinnedToOwnDoctor("OWNER", "appointments.queueActions")).toBe(true);
    expect(pinnedToOwnDoctor("ADMIN", "appointments.queueActions")).toBe(false);
    expect(pinnedToOwnDoctor("ADMIN", "payments.record")).toBe(true);
    expect(pinnedToOwnDoctor("ADMIN", "payments.adjust")).toBe(false);
    expect(pinnedToOwnDoctor("DOCTOR", "payments.record")).toBe(true);
    expect(pinnedToOwnDoctor("DOCTOR", "payments.read")).toBe(true);
    expect(pinnedToOwnDoctor("DOCTOR", "appointments.queueActions")).toBe(false);
  });
});
