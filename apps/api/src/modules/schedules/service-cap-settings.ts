// SCHEDULE-DESIGN §3.1: a doctor's daily caps per branch, weekday and service, read and replaced a weekday at a time from the weekly
// template. No row means no cap; an empty field deletes the row. Caps are not dated with the templates (Q3) and list every active service (Q4).
import { uuidv7 } from "uuidv7";
import { readSet } from "../../common/branch-read.ts";
import { todayInClinic } from "../../common/clinic-time.ts";
import type { RefusalParams } from "../../common/refusals.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import { resolveWritableDoctor, type ScheduleCaller } from "./schedules.service.ts";
import { resolveTemplateBranch } from "./template-branch.ts";
import { offeredServiceIds } from "../doctors/doctor-services.ts";

export interface CapRow { branchId: string; weekday: number; serviceId: string; cap: number }

export async function getServiceCaps(
  caller: ScheduleCaller,
  doctorId: string,
): Promise<{
  caps: CapRow[];
  services: { id: string; nameAr: string; nameEn: string }[];
  days: { branchId: string; branchName: string; weekday: number }[];
} | null> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const doctor = await resolveWritableDoctor(tx, caller, doctorId);
    if (doctor === null) return null;
    const set = readSet();
    const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: caller.tenantId }, select: { timezone: true } });
    const today = new Date(`${todayInClinic(tenant.timezone)}T00:00:00Z`);
    const worked = await tx.scheduleTemplate.findMany({
      where: { doctorId: doctor.id, OR: [{ validTo: null }, { validTo: { gte: today } }], ...(set === null ? {} : { branchId: { in: [...set.active] } }) },
      select: { branchId: true, weekday: true, branch: { select: { name: true } } },
      orderBy: [{ branchId: "asc" }, { weekday: "asc" }],
    });
    const days = [...new Map(worked.map((row) => [`${row.branchId}:${row.weekday}`, { branchId: row.branchId, branchName: row.branch.name, weekday: row.weekday }])).values()];
    const [caps, services] = await Promise.all([
      tx.doctorServiceCap.findMany({
        where: { doctorId: doctor.id, ...(set === null ? {} : { branchId: { in: [...set.active] } }) },
        select: { branchId: true, weekday: true, serviceId: true, cap: true },
        orderBy: [{ branchId: "asc" }, { weekday: "asc" }],
      }),
      offeredServiceIds(tx, doctor.id).then((offered) => tx.service.findMany({
        where: { isActive: true, ...(offered === null ? {} : { id: { in: offered } }) }, select: { id: true, nameAr: true, nameEn: true }, orderBy: { nameAr: "asc" },
      })),
    ]);
    return { caps, services, days };
  });
}

type CapsWrite = { ok: true } | { ok: false; code: "NOT_FOUND" | "INVALID_FIELD"; params: RefusalParams };

export async function replaceWeekdayCaps(
  caller: ScheduleCaller,
  doctorId: string,
  input: { branchId: string; weekday: number; caps: { serviceId: string; cap: number | null }[] },
): Promise<CapsWrite> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const doctor = await resolveWritableDoctor(tx, caller, doctorId);
    if (doctor === null) return { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "doctor" } as const };
    const resolved = await resolveTemplateBranch(tx, input.branchId);
    if (!resolved.ok) return { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "branch" } as const };
    const branch = { id: resolved.branchId };
    const named = [...new Set(input.caps.map((row) => row.serviceId))];
    const known = await tx.service.count({ where: { id: { in: named } } });
    if (known !== named.length) return { ok: false as const, code: "NOT_FOUND" as const, params: { resource: "service" } as const };

    const key = { doctorId: doctor.id, branchId: branch.id, weekday: input.weekday };
    for (const row of input.caps) {
      if (row.cap === null) {
        await tx.doctorServiceCap.deleteMany({ where: { ...key, serviceId: row.serviceId } });
        continue;
      }
      await tx.doctorServiceCap.upsert({
        where: { doctorId_branchId_weekday_serviceId: { ...key, serviceId: row.serviceId } },
        update: { cap: row.cap },
        create: injected({ id: uuidv7(), ...key, serviceId: row.serviceId, cap: row.cap }),
      });
    }
    return { ok: true as const };
  });
}
