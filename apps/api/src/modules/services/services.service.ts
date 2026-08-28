import type { ServiceType } from "../../generated/prisma/client.ts";
import { injected } from "../../prisma/injected.ts";
import { withTenant, type ActorContext } from "../../prisma/with-tenant.ts";

/**
 * Services — what a clinic offers, how long it takes, and what it costs.
 *
 * Two fields here are load-bearing for the slot engine and easy to mistake for cosmetic:
 * `durationMinutes` is the length of a bookable slot, and `bufferMinutes` (Q20) is turnaround
 * added to the *occupied* footprint of an appointment of this service — never to the slot offered
 * for it.
 *
 * `priceMinor` is integer minor units (CLAUDE.md). There is no currency column here on purpose:
 * currency lives on `tenants`, so a clinic cannot end up with two services priced in different
 * ones.
 */

export interface CallerContext {
  tenantId: string;
  actor: ActorContext;
}

export interface ServiceSummary {
  id: string;
  nameAr: string;
  nameEn: string;
  type: ServiceType;
  durationMinutes: number;
  bufferMinutes: number;
  priceMinor: number;
  isActive: boolean;
}

export interface CreateServiceInput {
  nameAr: string;
  nameEn: string;
  type: ServiceType;
  durationMinutes: number;
  bufferMinutes: number;
  priceMinor: number;
}

export type UpdateServiceInput = Partial<CreateServiceInput> & { isActive?: boolean };

export async function listServices(caller: CallerContext): Promise<ServiceSummary[]> {
  return withTenant(caller.tenantId, caller.actor, (tx) =>
    tx.service.findMany({ orderBy: { createdAt: "asc" } }),
  ).then((rows) => rows.map(toSummary));
}

export async function getService(
  caller: CallerContext,
  serviceId: string,
): Promise<ServiceSummary | null> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const row = await tx.service.findFirst({ where: { id: serviceId } });
    return row === null ? null : toSummary(row);
  });
}

export async function createService(
  caller: CallerContext,
  input: CreateServiceInput,
): Promise<ServiceSummary> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const created = await tx.service.create({ data: injected({ ...input }) });
    return toSummary(created);
  });
}

/**
 * Deactivation rather than deletion, for the same reason as doctors: appointments reference this
 * row, and the engine filters availability on `isActive` (Q28) so a deactivated service simply
 * stops being bookable while its history stays intact.
 *
 * Changing `durationMinutes` deliberately does **not** touch existing appointments. Their
 * `scheduled_start`/`scheduled_end` were fixed when they were booked, and silently restretching a
 * booked appointment because a setting changed is how a patient's time moves without anyone
 * telling them.
 */
export async function updateService(
  caller: CallerContext,
  serviceId: string,
  input: UpdateServiceInput,
): Promise<ServiceSummary | null> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const existing = await tx.service.findFirst({ where: { id: serviceId } });
    if (existing === null) return null;
    const updated = await tx.service.update({ where: { id: serviceId }, data: input });
    return toSummary(updated);
  });
}

interface ServiceRow {
  id: string;
  nameAr: string;
  nameEn: string;
  type: ServiceType;
  durationMinutes: number;
  bufferMinutes: number;
  priceMinor: number;
  isActive: boolean;
}

const toSummary = (row: ServiceRow): ServiceSummary => ({
  id: row.id,
  nameAr: row.nameAr,
  nameEn: row.nameEn,
  type: row.type,
  durationMinutes: row.durationMinutes,
  bufferMinutes: row.bufferMinutes,
  priceMinor: row.priceMinor,
  isActive: row.isActive,
});
