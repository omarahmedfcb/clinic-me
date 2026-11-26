// ATTENDANCE-DESIGN v2 §2, LOCAL-ARCHIVE-DESIGN §1: one random key per browser, made once and kept in its storage; the staff link and the
// local archive both name this device by it. Clearing the browser's data makes a new key, which the server reads as a new device.
const DEVICE_KEY = "nomed.attendance-device";
let ephemeral: string | null = null;

const randomKey = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

export function deviceKey(): string {
  try {
    const stored = window.localStorage.getItem(DEVICE_KEY);
    if (stored !== null && /^[A-Za-z0-9_-]{43}$/.test(stored)) return stored;
    const made = randomKey();
    window.localStorage.setItem(DEVICE_KEY, made);
    return made;
  } catch {
    ephemeral ??= randomKey();
    return ephemeral;
  }
}
