// A scoped single-row read that missed (BRANCHES-DESIGN §5, ruled 2026-10-29): if the row sits in a branch the caller may select,
// say which, so the screen can offer the switch; anywhere else it stays the plain 404, which confirms nothing.
import { Prisma } from "../generated/prisma/client.ts";
import type { TransactionClient } from "../prisma/with-tenant.ts";
import { branchContext } from "./branch-context.ts";
import type { ResourceName } from "./refusals.ts";

const TABLES = { appointments: Prisma.sql`appointments`, visit_charges: Prisma.sql`visit_charges`, visits: Prisma.sql`visits` } as const;

export type BranchMiss<R extends ResourceName> =
  | { code: "NOT_FOUND"; params: { resource: R } }
  | { code: "RECORD_IN_OTHER_BRANCH"; params: { resource: R; branchId: string } };

export async function branchMiss<R extends ResourceName>(tx: TransactionClient, table: keyof typeof TABLES, id: string, resource: R): Promise<BranchMiss<R>> {
  const selectable = (branchContext.tryGet()?.branches ?? []).map((b) => b.id);
  const rows = await tx.$queryRaw<{ branch_id: string }[]>`SELECT branch_id FROM ${TABLES[table]} WHERE id = ${id}::uuid`;
  const branchId = rows[0]?.branch_id;
  if (branchId !== undefined && selectable.includes(branchId)) return { code: "RECORD_IN_OTHER_BRANCH", params: { resource, branchId } };
  return { code: "NOT_FOUND", params: { resource } };
}
