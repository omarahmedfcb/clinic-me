// DESIGN-SYSTEM.md v2 §2: the sidebar's count on «قائمة الانتظار»: who is checked in and not yet seen, read only by whoever sees
// the queue entry, again on each navigation and on the 15-second poll every screen uses; a failed read shows no badge.
import { useEffect, useState } from "react";
import { clinicToday } from "../../lib/clinic-clock.ts";
import { useSession } from "../auth/session.tsx";
import { loadQueue } from "../queue/queue-api.ts";

const CHECKED_IN = new Set(["ARRIVED", "WAITING"]);
const POLL_MS = 15_000;

export function useQueueCount(enabled: boolean, path: string): number {
  const { authFetch } = useSession();
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) return setCount(0);
    let cancelled = false;
    const read = (): void => {
      void loadQueue(authFetch, clinicToday()).then(
        (queue) => {
          const entries = Array.isArray(queue?.entries) ? queue.entries : [];
          if (!cancelled) setCount(entries.filter((entry) => CHECKED_IN.has(entry.status)).length);
        },
        () => { if (!cancelled) setCount(0); },
      );
    };
    read();
    const timer = setInterval(read, POLL_MS);
    return () => { cancelled = true; clearInterval(timer); };
  }, [authFetch, enabled, path]);
  return count;
}
