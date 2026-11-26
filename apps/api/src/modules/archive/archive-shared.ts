// LOCAL-ARCHIVE-DESIGN §1, §3: a device is the browser key the attendance page makes, sent as X-Archive-Device and kept only as its
// SHA-256; the archive's refusals, and the database's own constraints turned into them so a race reads like the rule.
import { createHash } from "node:crypto";
import { HttpException } from "@nestjs/common";
import { refusal } from "../../common/refusals.ts";
import { refused, type AttendanceResult } from "../attendance/attendance-shared.ts";
export { ok, refused, type AttendanceCaller as ArchiveCaller, type AttendanceResult as ArchiveResult } from "../attendance/attendance-shared.ts";

export const DEVICE_HEADER = "x-archive-device";
const KEY = /^[A-Za-z0-9_-]{43}$/;

export function deviceKeyHash(raw: string | string[] | undefined): string | null {
  const key = Array.isArray(raw) ? raw[0] : raw;
  return key !== undefined && KEY.test(key) ? createHash("sha256").update(key).digest("hex") : null;
}

export async function guardedArchive<T>(work: () => Promise<AttendanceResult<T>>): Promise<AttendanceResult<T>> {
  try {
    return await work();
  } catch (error) {
    const text = `${(error as Error | null)?.message ?? ""} ${JSON.stringify((error as { meta?: unknown }).meta ?? null)}`;
    if ((error as { code?: unknown }).code === "P2002") {
      if (text.includes("sha256") || text.includes("archive_entries_one_live_file")) return refused("ARCHIVE_STUDY_EXISTS");
      return refused("ALREADY_IN_THAT_STATE");
    }
    if (text.includes("archive_entries_frozen")) return refused("ALREADY_IN_THAT_STATE");
    throw error;
  }
}

const STATUS: Record<string, number> = {
  NOT_FOUND: 404, INVALID_FIELD: 422, VISIT_MISMATCH: 422, ALREADY_IN_THAT_STATE: 409, NOT_PERMITTED: 403, ALREADY_COMPLETED: 409,
  ARCHIVE_STUDY_EXISTS: 409, ARCHIVE_DEVICE_IN_USE: 409, ARCHIVE_SEVERAL_DEVICES: 409,
};
export function unwrap<T>(result: AttendanceResult<T>): T {
  if (result.ok) return result.value;
  throw new HttpException(refusal(result.code, result.params), STATUS[result.code] ?? 422);
}
