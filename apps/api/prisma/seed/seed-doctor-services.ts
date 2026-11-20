// Ruled 2026-11-20: the vaccination story's doctor offers only her two most-booked services, so the preview shows a narrowed doctor
// beside colleagues who offer all; the capped service is among the two, because caps are seeded on her most-booked one.
import { uuidv7 } from "uuidv7";
import { injected } from "../../src/prisma/injected.ts";
import { type ActorContext, withTenant } from "../../src/prisma/with-tenant.ts";
import type { ClinicBlueprint } from "./blueprint.ts";
import type { SeededStaff } from "./seed-staff.ts";

export async function seedNarrowedDoctor(clinic: ClinicBlueprint, staff: SeededStaff, actor: ActorContext): Promise<void> {
  const doctorId = clinic.vaccinationStory === undefined ? undefined : staff.doctorIdByKey.get(clinic.vaccinationStory.doctorKey);
  if (doctorId === undefined) return;
  await withTenant(staff.tenantId, actor, async (tx) => {
    const booked = await tx.appointment.groupBy({ by: ["serviceId"], where: { doctorId }, _count: { _all: true } });
    const two = booked.sort((a, b) => b._count._all - a._count._all || a.serviceId.localeCompare(b.serviceId)).slice(0, 2);
    if (two.length < 2) return;
    await tx.doctorService.createMany({ data: two.map(({ serviceId }) => injected({ id: uuidv7(), doctorId, serviceId })) });
  });
}
