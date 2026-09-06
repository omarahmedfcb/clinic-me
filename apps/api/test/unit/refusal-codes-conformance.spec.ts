import { readFileSync } from "node:fs";
import path from "node:path";
import {
  DEVELOPER_FACING,
  REFUSAL_CODES,
  RESOURCE_NAMES,
  type RefusalCode,
} from "../../src/common/refusals.ts";
import { sourceFiles, stripComments } from "../../scripts/route-capabilities.ts";

/**
 * Every refusal the API can return has Arabic waiting for it on the client.
 *
 * The guard the founder asked for with the ruling: *"a test that every code emitted by the API has
 * an entry in the client table, and fails when one is missing."*
 *
 * ## The failure it exists to catch
 *
 * A new refusal ships, the client has no string for it, and `t()` renders the key — so a
 * receptionist reads `refusal.ALREADY_OPEN` in the middle of an Arabic screen. That fallback is
 * deliberate and correct (a dotted key is unmistakably "nobody wrote this yet", where a blank looks
 * like the server sent nothing), but it is a *last* line, not a plan. Nothing else in the build
 * would notice, because an untranslated refusal compiles, renders, and only looks wrong to whoever
 * meets it.
 *
 * This is the same shape as `route-capability-manifest.spec.ts`, and shares its source scanner:
 * enumerate one side from the code, assert the other side covers it, fail the build on the gap.
 */

const API_ROOT = path.resolve(__dirname, "..", "..");
const REPO_ROOT = path.resolve(API_ROOT, "..", "..");
const STRINGS = path.join(REPO_ROOT, "apps", "web", "src", "i18n", "strings.ts");

/** Keys defined in the Arabic catalogue. Arabic is the catalogue; `en` is deliberately sparse. */
function arabicKeys(): Set<string> {
  const text = readFileSync(STRINGS, "utf8");
  // `const AR = {` up to `const EN`, so a key that only exists in English cannot satisfy this.
  const arabic = text.slice(text.indexOf("const AR = {"), text.indexOf("const EN"));
  return new Set([...arabic.matchAll(/^\s*"([^"]+)":/gm)].map((match) => match[1] as string));
}

const KEYS = arabicKeys();

describe("every refusal code has Arabic on the client", () => {
  test("no code in REFUSAL_CODES is missing its `refusal.*` string", () => {
    // Developer-facing codes are exempt by ruling: they render one generic apology, because
    // translating "MARK_NO_SHOW needs now, scheduledStart and noShowGraceMinutes" would dress a bug
    // up as a decision somebody at the desk could act on.
    const needed = REFUSAL_CODES.filter((code) => !DEVELOPER_FACING.includes(code));
    const missing = needed.filter((code) => !KEYS.has(`refusal.${code}`));
    expect(missing).toEqual([]);
  });

  test("the generic apology those three fall back to exists", () => {
    expect(KEYS.has("refusal.INTERNAL")).toBe(true);
  });

  test("every resource noun `NOT_FOUND` can name has Arabic, plus the unknown fallback", () => {
    // `NOT_FOUND` is one code with a `resource` param by ruling, so its sentence is only as
    // complete as this table. A missing noun renders a sentence with a hole in it, which is worse
    // than a missing sentence because it looks finished.
    const missing = RESOURCE_NAMES.filter((name) => !KEYS.has(`resource.${name}`));
    expect(missing).toEqual([]);
    expect(KEYS.has("resource.unknown")).toBe(true);
  });

  test("no `refusal.*` string exists for a code the API cannot return", () => {
    // The other direction, and it is not pedantry: a leftover string is a code somebody removed or
    // renamed, and the rename is exactly the breaking change this contract forbids doing quietly.
    const known = new Set<string>([...REFUSAL_CODES, "INTERNAL"]);
    const orphans = [...KEYS]
      .filter((key) => key.startsWith("refusal."))
      .map((key) => key.slice("refusal.".length))
      .filter((code) => !known.has(code));
    expect(orphans).toEqual([]);
  });
});

/**
 * Which controllers still put an English sentence on the wire.
 *
 * **A migration register, in the shape `own-capability-enforcement.ts` already uses for
 * `NO_CONSUMER`.** The contract, the client renderer and both catalogues landed on 2026-09-06; the
 * 46 call sites that still throw `new …Exception(result.detail)` did not, and are the remaining
 * work. Every count here is a promise to be paid, not a permission to add another.
 *
 * The number is exact on purpose. Migrating a controller fails this test until its entry is
 * removed, and **adding a new English refusal anywhere fails it immediately** — which is the half
 * that matters, because the register would otherwise be a place for the problem to grow quietly.
 */
const NOT_YET_MIGRATED: Readonly<Record<string, number>> = {
  "apps/api/src/modules/appointments/appointments.controller.ts": 14,
  "apps/api/src/modules/attachments/attachments-summary.controller.ts": 2,
  "apps/api/src/modules/attachments/attachments.controller.ts": 6,
  "apps/api/src/modules/clinical/clinical.controller.ts": 5,
  "apps/api/src/modules/doctors/doctors.controller.ts": 2,
  "apps/api/src/modules/insurance/insurance.controller.ts": 4,
  "apps/api/src/modules/queue/queue.controller.ts": 4,
  "apps/api/src/modules/schedules/schedules.controller.ts": 5,
  "apps/api/src/modules/transfers/transfers.controller.ts": 4,
};

describe("the wire carries codes, not sentences", () => {
  /**
   * The rule: a controller refuses with `refusal(code, params)` and never with a string. Nest turns
   * a bare string into `{ message: "..." }`, which is the English sentence the ruling removes — and
   * it is one word away at every one of these sites.
   */
  const englishSentencesPerController = (): Record<string, number> => {
    const counts: Record<string, number> = {};
    for (const file of sourceFiles(path.join(API_ROOT, "src"), [".controller.ts"])) {
      const text = stripComments(readFileSync(file, "utf8"));
      const where = path.relative(REPO_ROOT, file).split(path.sep).join("/");
      for (const match of text.matchAll(/new \w*Exception\(\s*([^)]*)\)/g)) {
        if (/\.detail\b|\.message\b/.test(match[1] ?? "")) counts[where] = (counts[where] ?? 0) + 1;
      }
    }
    return counts;
  };

  test("no controller sends English except the ones the register admits, at the counts it admits", () => {
    // Asserted as whole objects so both directions fail loudly: a controller that grows a new
    // English refusal, and one that was migrated without its entry being removed.
    expect(englishSentencesPerController()).toEqual(NOT_YET_MIGRATED);
  });

  test("the register is a debt and is expected to reach zero", () => {
    // Stated as a test so the intent survives the next reader. 46 sites across 9 controllers, plus
    // the service-layer `params` each one needs, is the remaining half of the 2026-09-06 ruling.
    const total = Object.values(NOT_YET_MIGRATED).reduce((sum, n) => sum + n, 0);
    expect(total).toBe(46);
  });
});

/** Compile-time, not runtime: a code added to the union must be added to the array too. */
const _exhaustive: readonly RefusalCode[] = REFUSAL_CODES;
void _exhaustive;
