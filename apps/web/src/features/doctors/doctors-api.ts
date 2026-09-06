/**
 * The doctors screen's view of the API. Types only, plus thin fetch wrappers.
 *
 * Mirrors `apps/api/src/modules/doctors/` — CLAUDE.md's rule that modules mirror between the two
 * trees. Hand-written rather than shared through a package, the same choice services and schedules
 * made.
 *
 * ## `futureAppointmentCount` is the deactivation warning
 *
 * Appointments still to happen that are booked with this doctor. Deactivation does nothing to them:
 * they stay on the board and somebody has to move them, which is precisely why the number is shown
 * before the admin confirms. It informs, it never blocks — the same ruling services follow, and for
 * a stronger reason. A service nobody can book still gets performed; a doctor taken off the board
 * has appointments with no one to see them.
 *
 * ## There is no `createDoctor` here, and that is a gap rather than an omission
 *
 * `POST /doctors` requires a `membershipId`, and **no endpoint in the API lists memberships or
 * users** — every `@Get` in the product was checked. So a create form could only offer a raw UUID
 * field, which is a control that looks complete and cannot be used without a database query.
 *
 * Building it properly needs a memberships-list endpoint under `users.manage`: new API surface, not
 * in any phase document, and touching an auth capability, which CLAUDE.md says to ask about. Ruled
 * on 2026-09-05: ship list and deactivate, defer create, write the gap down. This is where it is
 * written down.
 */

export interface Doctor {
  id: string;
  membershipId: string;
  fullName: string;
  title: string;
  specialty: string;
  licenseNumber: string;
  /** `YYYY-MM-DD`, or null when nobody has recorded it. A calendar day, never an instant. */
  licenseExpiry: string | null;
  roomNumber: string | null;
  isActive: boolean;
  futureAppointmentCount: number;
}

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export async function loadDoctors(authFetch: AuthFetch): Promise<Doctor[]> {
  const response = await authFetch("/api/doctors");
  if (!response.ok) throw new Error(`GET /doctors -> ${response.status}`);
  return (await response.json()) as Doctor[];
}

/**
 * A rejection is returned rather than thrown, the same shape services and the schedule editor use:
 * the API answers with a message naming what it refused, and that is more use to an admin than
 * "save failed".
 */
export type WriteResult = { ok: true; doctor: Doctor } | { ok: false; message: string };

/**
 * Deactivation and reactivation are the same call, because on the server they are the same write.
 *
 * There is deliberately no `deleteDoctor`: a doctor row is referenced by appointments, visits and
 * prescriptions, `ON DELETE RESTRICT` would refuse the delete, and CLAUDE.md forbids hard-deleting
 * medical records regardless. A client function that cannot exist should not be declared.
 */
export async function setDoctorActive(
  authFetch: AuthFetch,
  id: string,
  isActive: boolean,
): Promise<WriteResult> {
  const response = await authFetch(`/api/doctors/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ isActive }),
  });

  if (response.ok) return { ok: true, doctor: (await response.json()) as Doctor };

  const body = (await response.json().catch(() => null)) as { message?: string | string[] } | null;
  const message = Array.isArray(body?.message) ? body.message.join(", ") : body?.message;
  return { ok: false, message: message ?? `PATCH /doctors/${id} -> ${response.status}` };
}
