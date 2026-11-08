// How long the bot stays quiet on a chat after a staff reply, measured from the LAST reply.
// Import-free so its unit spec pins it without a database; the value is pinned at 2 minutes.
export const HANDOFF_PAUSE_MS = 2 * 60 * 1000;

export function staffPauseUntil(lastStaffReply: Date): Date {
  return new Date(lastStaffReply.getTime() + HANDOFF_PAUSE_MS);
}
