// Ruled 2026-11-19: the services a doctor offers. None linked means every active service, so nothing changes until a doctor is narrowed;
// booking, the chatbot, the web chat and the caps editor all ask `offeredServiceIds`, and the API refuses a service outside it.
import { uuidv7 } from "uuidv7";
import { injected } from "../../prisma/injected.ts";
import { withTenant, type TransactionClient } from "../../prisma/with-tenant.ts";
import { resolveWritableDoctor, type ScheduleCaller } from "../schedules/schedules.service.ts";

export async function offeredServiceIds(tx: TransactionClient, doctorId: string): Promise<string[] | null> {
  const rows = await tx.doctorService.findMany({ where: { doctorId }, select: { serviceId: true } });
  return rows.length === 0 ? null : rows.map((row) => row.serviceId);
}

export async function offersService(tx: TransactionClient, doctorId: string, serviceId: string): Promise<boolean> {
  const offered = await offeredServiceIds(tx, doctorId);
  return offered === null || offered.includes(serviceId);
}

export interface DoctorServicesView { offersAll: boolean; serviceIds: string[]; services: { id: string; nameAr: string; nameEn: string }[] }

export async function getDoctorServices(caller: ScheduleCaller, doctorId: string): Promise<DoctorServicesView | null> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const doctor = await resolveWritableDoctor(tx, caller, doctorId);
    if (doctor === null) return null;
    const offered = await offeredServiceIds(tx, doctor.id);
    const services = await tx.service.findMany({ where: { isActive: true }, select: { id: true, nameAr: true, nameEn: true }, orderBy: { nameAr: "asc" } });
    return { offersAll: offered === null, serviceIds: offered ?? services.map((service) => service.id), services };
  });
}

export type ReplaceResult = { ok: true; value: DoctorServicesView } | { ok: false; code: "NOT_FOUND" | "INVALID_FIELD"; params: Record<string, unknown> };

export async function replaceDoctorServices(caller: ScheduleCaller, doctorId: string, serviceIds: string[]): Promise<ReplaceResult> {
  const done = await withTenant(caller.tenantId, caller.actor, async (tx) => {
    const doctor = await resolveWritableDoctor(tx, caller, doctorId);
    if (doctor === null) return { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "doctor" } };
    const unique = [...new Set(serviceIds)];
    if (unique.length > 0 && (await tx.service.count({ where: { id: { in: unique }, isActive: true } })) !== unique.length) {
      return { ok: false as const, code: "INVALID_FIELD" as const, params: { field: "serviceIds" } };
    }
    await tx.doctorService.deleteMany({ where: { doctorId: doctor.id } });
    if (unique.length > 0) await tx.doctorService.createMany({ data: unique.map((serviceId) => injected({ id: uuidv7(), doctorId: doctor.id, serviceId })) });
    return { ok: true as const };
  });
  if (!done.ok) return done;
  return { ok: true, value: (await getDoctorServices(caller, doctorId))! };
}
