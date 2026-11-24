// ATTENDANCE-DESIGN v2 §9: the daily clearing of staff positions and selfies older than 90 days, run by the server's cron. The cutoff is
// taken from `--before <ISO instant>` when given, so a run is reproducible; otherwise it is 90 days before now.
import { createStorageProvider } from "../src/modules/attachments/storage/storage.factory.ts";
import { clearPositionsBefore, positionCutoff } from "../src/modules/attendance/attendance-positions.ts";

async function main(): Promise<number> {
  const flag = process.argv.indexOf("--before");
  const before = flag === -1 ? positionCutoff(new Date()) : new Date(process.argv[flag + 1] ?? "");
  if (Number.isNaN(before.getTime())) {
    console.error("usage: npm run attendance:positions -- [--before <ISO instant>]");
    return 2;
  }
  const result = await clearPositionsBefore(before, createStorageProvider());
  console.log(`attendance: cleared ${result.sessions} session(s) checked in before ${before.toISOString()}, removed ${result.selfies} selfie(s)`);
  for (const key of result.failed) console.error(`attendance: selfie ${key} could not be removed; its key is already cleared, so remove it by hand`);
  return result.failed.length === 0 ? 0 : 1;
}

main().then((code) => process.exit(code), (error: unknown) => { console.error(error); process.exit(1); });
