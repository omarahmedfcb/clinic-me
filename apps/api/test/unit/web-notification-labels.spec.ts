// Every NotificationKind the schema can raise has a bell label in both languages; derived from the enum, so a new kind
// without one fails here rather than reaching a doctor's bell as a raw key (the TRANSFER_* kinds had none until 2026-11-17).
import { readFileSync } from "node:fs";
import path from "node:path";
import { translate } from "../../../web/src/i18n/strings.ts";

const schema = readFileSync(path.join(__dirname, "..", "..", "prisma", "schema.prisma"), "utf8");
const body = /enum NotificationKind \{([^}]*)\}/.exec(schema)?.[1] ?? "";
const kinds = body.split("\n").map((line) => line.trim()).filter((line) => /^[A-Z_]+$/.test(line));

describe("the bell's notification labels", () => {
  test("the enum was read", () => expect(kinds.length).toBeGreaterThan(10));

  test.each(kinds)("%s has an Arabic and an English label", (kind) => {
    const key = `notifications.kind.${kind}`;
    for (const locale of ["ar", "en"] as const) expect(translate(locale, key as never)).not.toBe(key);
  });
});
