// ATTENDANCE-DESIGN v2 §2: the staff link has no login, so the address is the identity the limit counts. Pure, so the throttler
// registry can import it without reaching the database; the guard that records a throttled request is staff-link-throttle.guard.ts.
import type { ThrottlerOptions } from "@nestjs/throttler";

export const STAFF_LINK_THROTTLER = "staff-link";

export const STAFF_LINK_THROTTLERS: ThrottlerOptions[] = [
  { name: STAFF_LINK_THROTTLER, ttl: 60_000, limit: 30, getTracker: (request: Record<string, unknown>) => `ip:${String(request["ip"] ?? "unknown")}` },
];
