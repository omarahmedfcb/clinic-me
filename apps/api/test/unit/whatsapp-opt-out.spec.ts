// Ruled 2026-11-18: every template Meta is given ends with «للإيقاف أرسل: إيقاف»; the five already approved keep sending under their
// approved names until WHATSAPP_OPT_OUT_TEMPLATES=approved switches all of them at once.
import { OPT_OUT_LINE, TEMPLATES, sendingName, submittedBody, templateSubmission, type TemplateKey } from "../../src/modules/whatsapp/whatsapp-templates.ts";

const keys = Object.keys(TEMPLATES) as TemplateKey[];

describe("the opt-out line on every WhatsApp template", () => {
  test("every submitted body ends with the opt-out line, on its own line", () => {
    expect(keys.length).toBeGreaterThanOrEqual(9);
    for (const key of keys) {
      expect(submittedBody(TEMPLATES[key]).endsWith(`\n${OPT_OUT_LINE}`)).toBe(true);
      const body = (templateSubmission(key, "https://app.example").components[0] as { text: string }).text;
      expect(body.endsWith(OPT_OUT_LINE)).toBe(true);
    }
  });

  test("the five approved templates send under their approved names until the switch, then all under the new ones", () => {
    const approved = keys.filter((key) => TEMPLATES[key].approvedName !== undefined);
    expect(approved.sort()).toEqual(["autoCancelled", "callIn", "reminderPlain", "reminderWithDeadline", "visitDocuments"]);
    for (const key of approved) {
      expect(sendingName(TEMPLATES[key], {})).toBe(TEMPLATES[key].approvedName);
      expect(sendingName(TEMPLATES[key], { WHATSAPP_OPT_OUT_TEMPLATES: "approved" })).toBe(TEMPLATES[key].name);
      expect(TEMPLATES[key].name).not.toBe(TEMPLATES[key].approvedName);
    }
  });

  test("a template never approved keeps one name either way", () => {
    for (const key of keys.filter((candidate) => TEMPLATES[candidate].approvedName === undefined)) {
      expect(sendingName(TEMPLATES[key], {})).toBe(TEMPLATES[key].name);
    }
  });
});
