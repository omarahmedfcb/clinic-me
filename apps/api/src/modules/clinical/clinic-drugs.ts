// Ruled 2026-11-21: a drug the public list lacks, added inline by a doctor (a name and a strength) to the clinic's own list for reuse.
// Searched beside the public list and marked clinic-added; adding one that exists returns it, never a second copy.
import { uuidv7 } from "uuidv7";
import { injected } from "../../prisma/injected.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";

export interface ClinicDrugHit { name: string; arabic: string; scientific: null; strength: string | null; clinicAdded: true }

const hit = (row: { name: string; strength: string | null }): ClinicDrugHit => ({ name: row.name, arabic: "", scientific: null, strength: row.strength, clinicAdded: true });

export async function searchClinicDrugs(caller: CallerContext, query: string, limit = 6): Promise<ClinicDrugHit[]> {
  const text = query.trim();
  if (text === "") return [];
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const rows = await tx.clinicDrug.findMany({
      where: { name: { contains: text, mode: "insensitive" } },
      orderBy: [{ name: "asc" }, { createdAt: "asc" }],
      take: limit,
      select: { name: true, strength: true },
    });
    return rows.map(hit);
  });
}

export async function addClinicDrug(caller: CallerContext, input: { name: string; strength: string | null }): Promise<ClinicDrugHit> {
  const name = input.name.trim().replace(/\s+/g, " ");
  const strength = input.strength === null || input.strength.trim() === "" ? null : input.strength.trim().replace(/\s+/g, " ");
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const existing = await tx.clinicDrug.findFirst({
      where: { name: { equals: name, mode: "insensitive" }, strength: strength === null ? null : { equals: strength, mode: "insensitive" } },
      select: { name: true, strength: true },
    });
    if (existing !== null) return hit(existing);
    const row = await tx.clinicDrug.create({ data: injected({ id: uuidv7(), name, strength, createdByUserId: caller.actor.userId }), select: { name: true, strength: true } });
    return hit(row);
  });
}
