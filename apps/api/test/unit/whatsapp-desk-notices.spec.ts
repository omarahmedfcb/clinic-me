// The four later messages: the desk moved or cancelled a booking, a patient was marked absent, a waiting patient is nearly next.
// Each is a template Meta must approve before it is sent, held until its name is in the environment, and recorded as an intent kind the
// database accepts.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { HELD_TEMPLATE_ENV, heldTemplateName, isHeldKind } from "../../src/modules/whatsapp/held-templates.ts";
import { OPT_OUT_LINE, TEMPLATES, buildTemplateSend, templateSubmission, type TemplateKey } from "../../src/modules/whatsapp/whatsapp-templates.ts";

const NEW: { key: TemplateKey; kind: keyof typeof HELD_TEMPLATE_ENV; env: string; name: string; params: number }[] = [
  { key: "bookingRescheduled", kind: "BOOKING_RESCHEDULED", env: "WHATSAPP_BOOKING_RESCHEDULED_TEMPLATE", name: "booking_rescheduled_v1", params: 4 },
  { key: "bookingCancelled", kind: "BOOKING_CANCELLED", env: "WHATSAPP_BOOKING_CANCELLED_TEMPLATE", name: "booking_cancelled_v1", params: 4 },
  { key: "noShowFollowup", kind: "NO_SHOW_FOLLOWUP", env: "WHATSAPP_NO_SHOW_FOLLOWUP_TEMPLATE", name: "no_show_followup_v1", params: 4 },
  { key: "queueTurnNear", kind: "QUEUE_TURN_NEAR", env: "WHATSAPP_QUEUE_TURN_NEAR_TEMPLATE", name: "queue_turn_near_v1", params: 3 },
];

const API = path.resolve(__dirname, "..", "..");

describe("the desk's notices as WhatsApp templates", () => {
  test.each(NEW)("$key: submitted as a UTILITY template with the right number of examples and the opt-out line", ({ key, name, params }) => {
    const definition = TEMPLATES[key];
    expect(definition.name).toBe(name);
    expect(definition.examples).toHaveLength(params);
    const placeholders = [...definition.body.matchAll(/\{\{(\d+)\}\}/g)].map((match) => Number(match[1]));
    expect(placeholders).toEqual(Array.from({ length: params }, (_, index) => index + 1));
    // Meta refuses a body that starts or ends with a variable.
    expect(definition.body.startsWith("{{")).toBe(false);
    expect(definition.body.endsWith("}}")).toBe(false);
    const submission = templateSubmission(key, "https://app.example");
    expect(submission.category).toBe("UTILITY");
    expect((submission.components[0] as { text: string }).text.endsWith(OPT_OUT_LINE)).toBe(true);
    // A first-time template has no previously approved name to keep sending under.
    expect(definition.approvedName).toBeUndefined();
  });

  test.each(NEW)("$key: a send takes exactly its parameters", ({ key, params }) => {
    expect(buildTemplateSend(key, { params: Array.from({ length: params }, () => "x") }).bodyParams).toHaveLength(params);
    expect(() => buildTemplateSend(key, { params: ["x"] })).toThrow();
  });

  test.each(NEW)("$kind: held until $env names an approved template", ({ kind, env }) => {
    expect(HELD_TEMPLATE_ENV[kind]).toBe(env);
    expect(isHeldKind(kind)).toBe(true);
    expect(heldTemplateName(kind, {})).toBeNull();
    expect(heldTemplateName(kind, { [env]: "  " })).toBeNull();
    expect(heldTemplateName(kind, { [env]: " approved_name " })).toBe("approved_name");
  });

  test.each(NEW)("$env is a known setting and is listed in .env.example", ({ env }) => {
    expect(readFileSync(path.join(API, "src/config/server-env.ts"), "utf8")).toContain(`"${env}"`);
    expect(readFileSync(path.join(API, ".env.example"), "utf8")).toMatch(new RegExp(`^${env}=""$`, "m"));
  });

  test("the database accepts all four kinds, and the previous list is still accepted", () => {
    const migrations = path.join(API, "prisma/migrations");
    const dir = readdirSync(migrations).find((name) => name.endsWith("_more_whatsapp_messages"));
    expect(dir).toBeDefined();
    const up = readFileSync(path.join(migrations, dir as string, "migration.sql"), "utf8");
    for (const { kind } of NEW) expect(up).toContain(`'${kind}'`);
    for (const kind of ["APPOINTMENT_REMINDER", "REMINDER_AUTO_CANCELLED", "CALL_IN", "VISIT_DOCUMENTS", "VACCINE_DUE", "BOOKING_CONFIRMED", "DOCTOR_DAY_OFF", "PATIENT_SHEET"]) {
      expect(up).toContain(`'${kind}'`);
    }
    const down = readFileSync(path.join(migrations, dir as string, "down.sql"), "utf8");
    for (const { kind } of NEW) expect(down).toContain(`'${kind}'`);
    // Down leaves only the older list in the constraint it re-adds.
    expect(down.slice(down.indexOf("ADD CONSTRAINT"))).not.toContain("QUEUE_TURN_NEAR");
  });
});
