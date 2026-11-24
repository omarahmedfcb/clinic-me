// ATTENDANCE-DESIGN v2 §3: a staff member's enrolled face and each press's selfie, under the staff member, tenant first like every key.
// Its own validator, so no other read path's guard is widened by this one.
export type AttendancePhotoKind = "face" | "selfie";

export const attendanceKeyFor = (input: { tenantId: string; staffMemberId: string; kind: AttendancePhotoKind; id: string }): string =>
  `${input.tenantId}/attendance/${input.staffMemberId}/${input.kind}-${input.id}.jpg`;

const SAFE_ATTENDANCE_KEY = /^[0-9a-f-]{36}\/attendance\/[0-9a-f-]{36}\/(?:face|selfie)-[0-9a-f-]{36}\.jpg$/;

export const isSafeAttendanceKey = (key: string): boolean => SAFE_ATTENDANCE_KEY.test(key);
