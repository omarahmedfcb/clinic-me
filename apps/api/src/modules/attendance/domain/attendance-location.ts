// ATTENDANCE-DESIGN v2 §3, §10.5: a press is accepted only inside the branch's radius with a fix no less accurate than it; anything else
// is refused with the exact reason. Pure: the branch's point and what the device reported are both parameters.
export type Reported = { kind: "POSITION"; latitude: number; longitude: number; accuracyM: number } | { kind: "REFUSED" } | { kind: "UNAVAILABLE" };
export type LocationRefusal = "LOCATION_REFUSED" | "LOCATION_UNAVAILABLE" | "NO_POINT" | "OUTSIDE_RADIUS" | "LOCATION_INACCURATE";
export type LocationVerdict = { ok: true; distanceM: number } | { ok: false; reason: LocationRefusal; distanceM: number | null };

const EARTH_M = 6_371_000;
const rad = (degrees: number) => (degrees * Math.PI) / 180;

export function distanceM(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function locationVerdict(point: { latitude: number; longitude: number; radiusM: number } | null, reported: Reported): LocationVerdict {
  if (reported.kind === "REFUSED") return { ok: false, reason: "LOCATION_REFUSED", distanceM: null };
  if (reported.kind === "UNAVAILABLE") return { ok: false, reason: "LOCATION_UNAVAILABLE", distanceM: null };
  if (point === null) return { ok: false, reason: "NO_POINT", distanceM: null };
  const distance = Math.round(distanceM(point, reported));
  if (distance > point.radiusM) return { ok: false, reason: "OUTSIDE_RADIUS", distanceM: distance };
  if (reported.accuracyM > point.radiusM) return { ok: false, reason: "LOCATION_INACCURATE", distanceM: distance };
  return { ok: true, distanceM: distance };
}
