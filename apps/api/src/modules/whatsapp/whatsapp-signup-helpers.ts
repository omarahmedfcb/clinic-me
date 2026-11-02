// Small pure pieces of WhatsApp onboarding, kept apart from whatsapp-connect.ts so they unit-test without a database.
import { randomInt } from "node:crypto";

/** The two-step verification PIN Meta asks for at registration: six digits, leading zeros allowed. */
export function randomRegistrationPin(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}
