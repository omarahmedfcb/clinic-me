// ATTENDANCE-DESIGN v2 §9: sessions checked in before the cutoff lose their positions and selfie keys through clear_attendance_positions(),
// as the system actor, and then their selfies are removed from storage; the cutoff is a parameter, and "90 days" is written once, here.
import { prisma } from "../../prisma/client.ts";
import type { StorageProvider } from "../attachments/storage/storage-provider.ts";

export const POSITION_DAYS = 90;
export const positionCutoff = (now: Date): Date => new Date(now.getTime() - POSITION_DAYS * 86_400_000);

export async function clearPositionsBefore(before: Date, storage: StorageProvider): Promise<{ sessions: number; selfies: number; failed: string[] }> {
  const rows = await prisma.$queryRaw<{ session_id: string; selfie_key: string | null }[]>`SELECT session_id, selfie_key FROM clear_attendance_positions(${before}::timestamptz)`;
  const keys = rows.flatMap((row) => (row.selfie_key === null ? [] : [row.selfie_key]));
  const failed: string[] = [];
  for (const key of keys) {
    try {
      await storage.remove(key);
    } catch {
      failed.push(key);
    }
  }
  return { sessions: new Set(rows.map((row) => row.session_id)).size, selfies: keys.length - failed.length, failed };
}
