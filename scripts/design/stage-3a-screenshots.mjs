// Screenshots of the screens stage 3a restyles, at 1366×768 and 1024 px, into docs/design/stage-3a/, against seeded review data.
// `node scripts/design/stage-3a-screenshots.mjs [baseUrl]`; it also prints each screen's horizontal overflow at both widths.
import path from "node:path";
import { clickFirst, ROOT, run } from "./screenshots-lib.mjs";

await run({
  base: process.argv[2] ?? "http://localhost:4173",
  out: path.join(ROOT, "docs", "design", "stage-3a"),
  groups: [
    [null, [["/", "01-sign-in"]]],
    ["reception", [
      ["/queue", "02-queue"],
      ["/patients", "03-patients"],
      ["/patients", "04-patient-file", clickFirst("tbody tr button")],
      ["/appointments", "05-appointments"],
      ["/day", "06-day-view"],
      ["/payments", "07-payments"],
      ["/payments", "08-collection-desk", clickFirst('[data-testid^="open-"]')],
    ]],
    ["doctor", [
      ["/visits/patients", "12-doctor-patient-file", clickFirst('[data-testid^="my-patient-"]:not([data-testid^="my-patients"])')],
    ]],
    ["owner", [
      ["/", "09-owner-home-timeline"],
      ["/schedules", "10-schedules"],
      ["/reports", "11-reports"],
      ["/reports", "11b-reports-payments", clickFirst('[data-testid="accounting-tab-payments"]')],
    ]],
  ],
});
