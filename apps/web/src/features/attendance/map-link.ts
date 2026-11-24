// ATTENDANCE-DESIGN v2 §1 (the v2 preview ruling): coordinates out of a shared Google Maps link or a plain "lat, lng". A place's
// own pin (!3d..!4d..) wins over the view centre (@..); a short link carries no coordinates and says so rather than guessing.
export type MapLinkResult = { ok: true; latitude: number; longitude: number } | { ok: false; reason: "SHORT_LINK" | "NOT_FOUND" };

const NUMBER = "(-?\\d{1,3}(?:\\.\\d+)?)";
const PATTERNS: RegExp[] = [
  new RegExp(`!3d${NUMBER}!4d${NUMBER}`),
  new RegExp(`[?&](?:q|ll|query|destination|center|daddr)=(?:loc:)?${NUMBER},\\s*${NUMBER}`),
  new RegExp(`@${NUMBER},${NUMBER}`),
  new RegExp(`^\\s*${NUMBER}\\s*,\\s*${NUMBER}\\s*$`),
];

const ARABIC_COMMA = 0x060c;
const ARABIC_DECIMAL = 0x066b;
function latin(text: string): string {
  return Array.from(text, (ch) => {
    const code = ch.charCodeAt(0);
    if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660);
    if (code >= 0x06f0 && code <= 0x06f9) return String(code - 0x06f0);
    if (code === ARABIC_COMMA) return ",";
    if (code === ARABIC_DECIMAL) return ".";
    return ch;
  }).join("");
}

export function parseMapLink(input: string): MapLinkResult {
  const text = latin(input.trim());
  let decoded = text;
  try { decoded = decodeURIComponent(text); } catch { decoded = text; }
  for (const pattern of PATTERNS) {
    const match = pattern.exec(decoded);
    if (match === null) continue;
    const latitude = Number(match[1]);
    const longitude = Number(match[2]);
    if (Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) return { ok: true, latitude, longitude };
  }
  if (/(?:maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(decoded)) return { ok: false, reason: "SHORT_LINK" };
  return { ok: false, reason: "NOT_FOUND" };
}
