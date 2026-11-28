// A refused refresh is "no session" (null); a dropped line is thrown and a 429 is waited out per Retry-After, a minute at most, said
// through `onWait` (QA 2026-11-28 B3), so neither an outage (OFFLINE-ASSESSMENT §6) nor the rate limit signs anyone out silently.
let pending: Promise<string | null> | null = null;

const ATTEMPTS = 4;
const DEFAULT_WAIT_SECONDS = 5;
const MAX_WAIT_SECONDS = 60;

const wait = (seconds: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

export function refreshAccessToken(onWait?: (seconds: number) => void): Promise<string | null> {
    pending ??= (async () => {
        try {
            for (let attempt = 1; ; attempt += 1) {
                const response = await fetch("/api/auth/refresh", { method: "POST", credentials: "include" });
                if (response.status === 429 && attempt < ATTEMPTS) {
                    const asked = Number(response.headers.get("retry-after"));
                    const seconds = Math.min(Number.isFinite(asked) && asked > 0 ? asked : DEFAULT_WAIT_SECONDS, MAX_WAIT_SECONDS);
                    onWait?.(seconds);
                    await wait(seconds);
                    continue;
                }
                if (!response.ok) return null;
                return ((await response.json()) as { accessToken: string }).accessToken;
            }
        } catch (error) {
            if (error instanceof TypeError) throw error;
            return null;
        } finally {
            pending = null;
        }
    })();
    return pending;
}
