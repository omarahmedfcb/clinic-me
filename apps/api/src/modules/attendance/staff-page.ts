// ATTENDANCE-DESIGN v2 §3-4: what the staff page does once its link is resolved: consent, enrolment, a press refused with its exact
// reason or recorded with its selfie and face flag (a mismatch never refuses), requests, and the person's own record.
import { uuidv7 } from "uuidv7";
import { todayInClinic } from "../../common/clinic-time.ts";
import type { StaffLinkRefusalReason } from "../../generated/prisma/enums.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import { attendanceKeyFor } from "../attachments/domain/attendance-key.ts";
import type { StorageProvider } from "../attachments/storage/storage-provider.ts";
import { locationVerdict, type Reported } from "./domain/attendance-location.ts";
import { asDate, clinicTimeZone, dateOnly, guarded, ok, refused, type AttendanceResult } from "./attendance-shared.ts";
import { recordLinkRefusal, type Facts, type Link } from "./staff-link.ts";

export const CONSENT_VERSION = "2026-11-24";
export const FACE_THRESHOLD = 0.55;
export const MAX_PHOTO_BYTES = 60_000;

export interface PressInput {
  direction: "IN" | "OUT"; location: Reported; camera: "GRANTED" | "REFUSED"; face: { found: boolean; distance: number | null }; selfie: string | null;
}

const PRESS_CODE = {
  LOCATION_REFUSED: "PRESS_LOCATION_REFUSED", LOCATION_UNAVAILABLE: "PRESS_LOCATION_UNAVAILABLE", LOCATION_INACCURATE: "PRESS_LOCATION_INACCURATE",
  OUTSIDE_RADIUS: "PRESS_OUTSIDE_RADIUS", NO_POINT: "PRESS_NO_POINT", CAMERA_REFUSED: "PRESS_CAMERA_REFUSED", NO_FACE: "PRESS_NO_FACE",
} as const;

export function jpegBytes(base64: string | null): Buffer | null {
  if (base64 === null) return null;
  const bytes = Buffer.from(base64, "base64");
  return bytes.length > 3 && bytes.length <= MAX_PHOTO_BYTES && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? bytes : null;
}

export async function staffHome(link: Link, now: Date) {
  return withTenant(link.tenantId, link.actor, async (tx) => {
    const staff = await tx.staffMember.findFirstOrThrow({ where: { id: link.staffMemberId },
      select: { fullName: true, enrolledAt: true, faceDescriptor: true, shiftStart: true, shiftEnd: true, branch: { select: { name: true } } } });
    const consented = (await tx.staffConsent.count({ where: { linkId: link.linkId } })) > 0;
    const today = todayInClinic(await clinicTimeZone(tx), now);
    const sessions = await tx.attendanceSession.findMany({ where: { staffMemberId: link.staffMemberId, OR: [{ clinicDate: asDate(today) }, { checkedOutAt: null }] },
      orderBy: { checkedInAt: "asc" }, select: { checkedInAt: true, checkedOutAt: true, inFaceMatch: true, outFaceMatch: true } });
    const since = asDate(dateOnly(new Date(now.getTime() - 62 * 86_400_000)));
    const requests = await tx.attendanceRequest.findMany({ where: { staffMemberId: link.staffMemberId, clinicDate: { gte: since } }, orderBy: { createdAt: "desc" },
      select: { id: true, kind: true, clinicDate: true, expectedTime: true, note: true, decision: { select: { decision: true, note: true } } } });
    const marks = await tx.attendanceMark.findMany({ where: { OR: [{ staffMemberId: link.staffMemberId }, { staffMemberId: null, branchId: (await tx.staffMember.findFirstOrThrow({ where: { id: link.staffMemberId }, select: { branchId: true } })).branchId }], clinicDate: { gte: since } },
      orderBy: { createdAt: "desc" }, take: 100, include: { markedBy: { select: { fullName: true } } } });
    return {
      fullName: staff.fullName, branchName: staff.branch.name, consented, consentVersion: CONSENT_VERSION, enrolled: staff.enrolledAt !== null,
      descriptor: staff.faceDescriptor.length === 128 ? staff.faceDescriptor : null, threshold: FACE_THRESHOLD,
      shift: { start: staff.shiftStart.toISOString().slice(11, 16), end: staff.shiftEnd.toISOString().slice(11, 16) },
      open: sessions.some((s) => s.checkedOutAt === null),
      sessions: sessions.map((s) => ({ inAt: s.checkedInAt.toISOString(), outAt: s.checkedOutAt?.toISOString() ?? null, faceMismatch: s.inFaceMatch === "MISMATCH" || s.outFaceMatch === "MISMATCH" })),
      requests: requests.map((r) => ({ id: r.id, kind: r.kind, clinicDate: dateOnly(r.clinicDate), expectedTime: r.expectedTime?.toISOString().slice(11, 16) ?? null, note: r.note,
        status: r.decision?.decision ?? "PENDING", decisionNote: r.decision?.note ?? null })),
      history: marks.map((m) => ({ id: m.id, kind: m.kind, state: m.dayState, clinicDate: dateOnly(m.clinicDate), at: m.at?.toISOString() ?? null, withdrawsMarkId: m.withdrawsMarkId,
        note: m.note, by: m.markedBy.fullName, createdAt: m.createdAt.toISOString() })),
    };
  });
}

export async function consent(link: Link, facts: Facts): Promise<AttendanceResult<{ consented: true }>> {
  return withTenant(link.tenantId, link.actor, async (tx) => {
    if ((await tx.staffConsent.count({ where: { linkId: link.linkId } })) === 0) {
      await tx.staffConsent.create({ data: injected({ id: uuidv7(), staffMemberId: link.staffMemberId, linkId: link.linkId, textVersion: CONSENT_VERSION,
        ipAddress: facts.ip.slice(0, 64), userAgent: facts.userAgent.slice(0, 300) }) });
    }
    return ok({ consented: true as const });
  });
}

export async function enrol(link: Link, input: { photo: string; descriptor: number[] }, storage: StorageProvider, now: Date): Promise<AttendanceResult<{ enrolled: true }>> {
  const bytes = jpegBytes(input.photo);
  if (bytes === null || input.descriptor.length !== 128 || input.descriptor.some((v) => !Number.isFinite(v))) return refused("PRESS_NO_FACE");
  return withTenant(link.tenantId, link.actor, async (tx) => {
    if ((await tx.staffConsent.count({ where: { linkId: link.linkId } })) === 0) return refused("CONSENT_REQUIRED");
    const staff = await tx.staffMember.findFirstOrThrow({ where: { id: link.staffMemberId }, select: { enrolledAt: true } });
    if (staff.enrolledAt !== null) return refused("ALREADY_IN_THAT_STATE");
    const key = attendanceKeyFor({ tenantId: link.tenantId, staffMemberId: link.staffMemberId, kind: "face", id: uuidv7() });
    await storage.put(key, bytes);
    await tx.staffMember.update({ where: { id: link.staffMemberId }, data: { faceDescriptor: input.descriptor, facePhotoKey: key, enrolledAt: now } });
    return ok({ enrolled: true as const });
  });
}

async function refusePress(link: Link, reason: keyof typeof PRESS_CODE, facts: Facts, distanceM: number | null): Promise<AttendanceResult<never>> {
  await recordLinkRefusal(link.tenantId, link.staffMemberId, reason as StaffLinkRefusalReason, facts);
  return refused(PRESS_CODE[reason], reason === "OUTSIDE_RADIUS" && distanceM !== null ? { actual: distanceM } : {});
}

export async function press(link: Link, input: PressInput, storage: StorageProvider, facts: Facts, now: Date) {
  const gate = await withTenant(link.tenantId, link.actor, async (tx) => {
    const staff = await tx.staffMember.findFirstOrThrow({ where: { id: link.staffMemberId },
      select: { branchId: true, enrolledAt: true, branch: { select: { latitude: true, longitude: true, attendanceLatitude: true, attendanceLongitude: true, attendanceRadiusM: true } } } });
    const consented = (await tx.staffConsent.count({ where: { linkId: link.linkId } })) > 0;
    return { staff, consented };
  });
  if (!gate.consented) return refused("CONSENT_REQUIRED");
  if (gate.staff.enrolledAt === null) return refused("ENROLMENT_REQUIRED");
  if (input.camera === "REFUSED") return refusePress(link, "CAMERA_REFUSED", facts, null);
  const selfie = jpegBytes(input.selfie);
  if (!input.face.found || selfie === null || input.face.distance === null) return refusePress(link, "NO_FACE", facts, null);
  const b = gate.staff.branch;
  const lat = b.attendanceLatitude ?? b.latitude;
  const lng = b.attendanceLongitude ?? b.longitude;
  const verdict = locationVerdict(lat === null || lng === null ? null : { latitude: Number(lat), longitude: Number(lng), radiusM: b.attendanceRadiusM }, input.location);
  if (!verdict.ok) return refusePress(link, verdict.reason, facts, verdict.distanceM);
  const position = input.location.kind === "POSITION" ? input.location : null;
  const faceMatch = input.face.distance <= FACE_THRESHOLD ? ("MATCHED" as const) : ("MISMATCH" as const);

  return guarded(() => withTenant(link.tenantId, link.actor, async (tx) => {
    const open = await tx.attendanceSession.findFirst({ where: { staffMemberId: link.staffMemberId, checkedOutAt: null }, select: { id: true } });
    if ((input.direction === "IN") !== (open === null)) return refused("ALREADY_IN_THAT_STATE");
    const key = attendanceKeyFor({ tenantId: link.tenantId, staffMemberId: link.staffMemberId, kind: "selfie", id: uuidv7() });
    await storage.put(key, selfie);
    const end = { latitude: position!.latitude, longitude: position!.longitude, accuracyM: Math.round(position!.accuracyM), distanceM: verdict.distanceM, selfieKey: key,
      faceMatch, faceDistance: Math.round(input.face.distance! * 10_000) / 10_000, linkId: link.linkId, ip: facts.ip.slice(0, 64), userAgent: facts.userAgent.slice(0, 300) };
    if (open === null) {
      const clinicDate = todayInClinic(await clinicTimeZone(tx), now);
      await tx.attendanceSession.create({ data: injected({ id: uuidv7(), staffMemberId: link.staffMemberId, branchId: gate.staff.branchId, clinicDate: asDate(clinicDate), checkedInAt: now,
        inMode: "LINK", inActorUserId: link.actor.userId, inLinkId: end.linkId, inLatitude: end.latitude, inLongitude: end.longitude, inAccuracyM: end.accuracyM, inDistanceM: end.distanceM,
        inSelfieKey: key, inFaceMatch: faceMatch, inFaceDistance: end.faceDistance, inIp: end.ip, inUserAgent: end.userAgent }) });
    } else {
      await tx.attendanceSession.update({ where: { id: open.id }, data: { checkedOutAt: now, outMode: "LINK", outActorUserId: link.actor.userId, outLinkId: end.linkId,
        outLatitude: end.latitude, outLongitude: end.longitude, outAccuracyM: end.accuracyM, outDistanceM: end.distanceM, outSelfieKey: key, outFaceMatch: faceMatch,
        outFaceDistance: end.faceDistance, outIp: end.ip, outUserAgent: end.userAgent } });
    }
    return ok({ direction: input.direction, at: now.toISOString(), distanceM: verdict.distanceM, faceMatch });
  }));
}

export async function askRequest(link: Link, input: { kind: "LEAVE" | "LATE"; clinicDate: string; expectedTime?: string; note?: string }): Promise<AttendanceResult<{ id: string }>> {
  if (input.kind === "LATE" && input.expectedTime === undefined) return refused("INVALID_FIELD", { field: "expectedTime" });
  return withTenant(link.tenantId, link.actor, async (tx) => {
    const staff = await tx.staffMember.findFirstOrThrow({ where: { id: link.staffMemberId }, select: { branchId: true } });
    const id = uuidv7();
    await tx.attendanceRequest.create({ data: injected({ id, staffMemberId: link.staffMemberId, branchId: staff.branchId, kind: input.kind, clinicDate: asDate(input.clinicDate),
      expectedTime: input.kind === "LATE" ? new Date(`1970-01-01T${input.expectedTime}:00Z`) : null, note: input.note?.trim() ? input.note.trim() : null }) });
    return ok({ id });
  });
}
