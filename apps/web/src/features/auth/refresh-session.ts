// A refused refresh is "no session" (null); a dropped line is not, and is thrown, so a write waiting for the connection (OFFLINE-ASSESSMENT
// §6) is never signed out by the outage it is waiting on. Concurrent callers share one refresh.
let pending: Promise<string | null> | null = null;

export function refreshAccessToken(): Promise<string | null> {
    pending ??= (async () => {
        try {
            const response = await fetch("/api/auth/refresh", { method: "POST", credentials: "include" });
            if (!response.ok) return null;
            return ((await response.json()) as { accessToken: string }).accessToken;
        } catch (error) {
            if (error instanceof TypeError) throw error;
            return null;
        } finally {
            pending = null;
        }
    })();
    return pending;
}
