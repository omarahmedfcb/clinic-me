// Which audit events a branch view shows (BRANCHES-DESIGN §4.6, ruled 2026-10-29): per event, any entry ONE_BRANCH in
// the read set, or any entry UNSCOPED or BEFORE_BRANCHES. A HAVING clause over the rows of `a`; empty outside a request.
import { Prisma } from "../../generated/prisma/client.ts";
import { readSet } from "../../common/branch-read.ts";

export function eventInReadSet(): Prisma.Sql {
  const set = readSet();
  if (set === null) return Prisma.empty;
  const suspended = set.suspended.map((b) => Prisma.sql` OR (a.branch_id = ${b.id}::uuid AND a.created_at < ${b.suspendedAt})`);
  return Prisma.sql`HAVING bool_or(a.scope <> 'ONE_BRANCH' OR a.branch_id = ANY(${[...set.active]}::uuid[])${
    suspended.length === 0 ? Prisma.empty : Prisma.join(suspended, "")
  })`;
}
