import { injected } from "../../prisma/injected.ts";
import { withTenant, type ActorContext } from "../../prisma/with-tenant.ts";

/**
 * Doctors — the clinic's own roster, not global identity.
 *
 * A `Doctor` row hangs off a `Membership`, which is what makes the same person able to work at two
 * clinics (ARCHITECTURE.md §4) without either clinic seeing the other's row. `membershipId` is
 * `@unique`, so one membership is one doctor record.
 *
 * Plain functions, no `@Injectable()`, absence as a value — the same shape as
 * `patients.service.ts` and for the same reason: ARCHITECTURE.md §12's tool registry names
 * `get_doctor_information()`, and it calls this without a Nest container.
 */

export interface CallerContext {
  tenantId: string;
  actor: ActorContext;
}

export interface DoctorSummary {
  id: string;
  membershipId: string;
  fullName: string;
  title: string;
  specialty: string;
  licenseNumber: string;
  isActive: boolean;
}

export interface CreateDoctorInput {
  membershipId: string;
  specialty: string;
  licenseNumber: string;
  title: string;
}

export interface UpdateDoctorInput {
  specialty?: string;
  licenseNumber?: string;
  title?: string;
  isActive?: boolean;
}

export type CreateDoctorResult =
  | { ok: true; doctor: DoctorSummary }
  | { ok: false; reason: "UNKNOWN_MEMBERSHIP" | "ALREADY_A_DOCTOR"; detail: string };

/**
 * `include` rather than a join on `users` directly: `users` is not tenant-scoped, and reaching it
 * through `membership` keeps the traversal inside rows RLS has already constrained.
 */
const WITH_NAME = { membership: { select: { user: { select: { fullName: true } } } } };

interface DoctorRow {
  id: string;
  membershipId: string;
  title: string;
  specialty: string;
  licenseNumber: string;
  isActive: boolean;
  membership: { user: { fullName: string } };
}

const toSummary = (row: DoctorRow): DoctorSummary => ({
  id: row.id,
  membershipId: row.membershipId,
  fullName: row.membership.user.fullName,
  title: row.title,
  specialty: row.specialty,
  licenseNumber: row.licenseNumber,
  isActive: row.isActive,
});

/** Inactive doctors are included: a management screen has to be able to reactivate one. */
export async function listDoctors(caller: CallerContext): Promise<DoctorSummary[]> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const rows = await tx.doctor.findMany({ include: WITH_NAME, orderBy: { createdAt: "asc" } });
    return rows.map(toSummary);
  });
}

export async function getDoctor(
  caller: CallerContext,
  doctorId: string,
): Promise<DoctorSummary | null> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const row = await tx.doctor.findFirst({ where: { id: doctorId }, include: WITH_NAME });
    return row === null ? null : toSummary(row);
  });
}

export async function createDoctor(
  caller: CallerContext,
  input: CreateDoctorInput,
): Promise<CreateDoctorResult> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    // The membership must exist *in this tenant*. RLS makes another clinic's membership invisible
    // here, so a cross-tenant id is indistinguishable from one that never existed — which is what
    // lets the controller answer 404 without an ownership check.
    const membership = await tx.membership.findFirst({ where: { id: input.membershipId } });
    if (membership === null) {
      return {
        ok: false as const,
        reason: "UNKNOWN_MEMBERSHIP" as const,
        detail: "No membership with that id in this clinic.",
      };
    }

    const existing = await tx.doctor.findFirst({ where: { membershipId: input.membershipId } });
    if (existing !== null) {
      return {
        ok: false as const,
        reason: "ALREADY_A_DOCTOR" as const,
        detail: "That membership already has a doctor record.",
      };
    }

    const created = await tx.doctor.create({
      data: injected({
        membershipId: input.membershipId,
        specialty: input.specialty,
        licenseNumber: input.licenseNumber,
        title: input.title,
      }),
    });

    // Read back rather than using `include` on the create. `injected<T>()` erases the literal
    // create-input type that Prisma's conditional return type needs in order to narrow an
    // `include`, so the created row types as the bare model and `membership` is missing. Fighting
    // that with a cast would reintroduce exactly the unchecked-write hole `injected()` exists to
    // close (see its doc comment on `as never`). One extra read inside the same transaction is a
    // better trade than an assertion.
    const withName = await tx.doctor.findFirst({ where: { id: created.id }, include: WITH_NAME });
    if (withName === null) {
      throw new Error("Doctor vanished between insert and read inside one transaction.");
    }
    return { ok: true as const, doctor: toSummary(withName) };
  });
}

/**
 * Deactivation is an update, never a delete.
 *
 * A doctor row is referenced by appointments, visits and prescriptions, and CLAUDE.md forbids
 * hard-deleting medical records — `ON DELETE RESTRICT` would refuse it anyway. `isActive: false`
 * removes them from availability (the engine's inputs are filtered on it) while every historical
 * record keeps pointing at a row that still exists.
 */
export async function updateDoctor(
  caller: CallerContext,
  doctorId: string,
  input: UpdateDoctorInput,
): Promise<DoctorSummary | null> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const existing = await tx.doctor.findFirst({ where: { id: doctorId } });
    if (existing === null) return null;

    const updated = await tx.doctor.update({
      where: { id: doctorId },
      data: input,
      include: WITH_NAME,
    });
    return toSummary(updated);
  });
}
