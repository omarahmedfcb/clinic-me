// The webhook's sender log lines never write a phone number or Meta's user id whole.
import { maskSender, notAPhoneWarning } from "./whatsapp-log-lines.ts";

describe("the webhook's sender log lines", () => {
  test("a sender id keeps only its last four characters", () => {
    expect(maskSender("201001234567")).toBe("***4567");
    expect(maskSender("12")).toBe("****");
    expect(maskSender(undefined)).toBe("unknown");
  });

  test("the not-a-phone warning masks both the sender and Meta's user id", () => {
    const line = notAPhoneWarning(new Date("2026-11-09T07:00:00Z"), "EG.1A2B3C4D5E", "EG.1A2B3C4D5E6F7G8H");
    expect(line).not.toContain("EG.1A2B3C4D5E6F7G8H");
    expect(line).not.toContain("EG.1A2B3C4D5E ");
    expect(line).toContain("***7G8H");
    expect(notAPhoneWarning(new Date("2026-11-09T07:00:00Z"), "EG.1A2B", undefined)).toContain("user_id absent");
  });
});
