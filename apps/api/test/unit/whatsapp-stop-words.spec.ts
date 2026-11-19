// The inbound «إيقاف» (ruled 2026-11-18) matches the whole message only. The false negatives below are deliberate: a sentence that
// merely contains the word is a question for the bot, not a withdrawal of consent.
import { isStopRequest } from "../../src/modules/patients/stop-words.ts";

describe("which inbound messages withdraw WhatsApp consent", () => {
  test.each(["إيقاف", " إيقاف ", "ايقاف", "أيقاف", "إيـقـاف", "إيقاف.", "إيقاف!", "STOP", "stop"])("«%s» stops", (text) => {
    expect(isStopRequest(text)).toBe(true);
  });

  test.each(["إيقاف الموعد", "عايز أعمل إيقاف", "وقف", "لا", "إلغاء", "", "stop please"])("«%s» does not", (text) => {
    expect(isStopRequest(text)).toBe(false);
  });
});
