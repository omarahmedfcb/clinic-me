import { prisma } from "./client.ts";
import { tenantContext } from "./tenant-context.ts";

/**
 * UUID-shaped string, any version/variant. Deliberately permissive on the version nibble --
 * tenantId values in this codebase are always UUIDv7 (D6), but this check only needs to rule out
 * "not a UUID at all" before the value is interpolated into raw SQL. It is not a UUIDv7 validator.
 */
const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type TransactionClient = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/**
 * The one sanctioned way to run a tenant-scoped Prisma operation (ARCHITECTURE.md §6, Layers 2
 * and 3 together).
 *
 * Layer 2 (tenant-scoping.extension.ts) only knows about `tenantContext` -- it has no idea
 * Postgres RLS exists. Layer 3 (Postgres RLS, prisma/sql/01-constraints.sql) only knows about the
 * `app.current_tenant_id` session variable -- it has no idea the Prisma extension exists. Nothing
 * connects them automatically: a caller could bind one without the other, and either half missing
 * means a tenant-scoped query either gets rejected by RLS with an opaque error (Layer 3 bound,
 * Layer 2 not -- impossible via the extension, but very possible via a raw query) or runs with no
 * database-level enforcement at all (Layer 2 bound, Layer 3 not -- exactly what today's smoke
 * check demonstrated by hand-setting `app.current_tenant_id` outside any wrapper).
 *
 * `withTenant` closes that gap by construction: both bindings happen inside the same
 * `$transaction`, from the same validated `tenantId`, and there is no exported way to get one
 * without the other. `SET LOCAL` scopes the Postgres session variable to this transaction only,
 * per ARCHITECTURE.md §6's pooling caveat -- it is unset again the moment the transaction ends,
 * so a pooled connection can never leak one tenant's context into the next request that reuses it.
 */
export async function withTenant<T>(tenantId: string, fn: (tx: TransactionClient) => Promise<T>): Promise<T> {
  if (!UUID_SHAPE.test(tenantId)) {
    throw new Error(
      `withTenant: "${tenantId}" is not a well-formed UUID. This value is interpolated directly ` +
        "into a SET LOCAL statement -- Postgres has no bind-parameter support for SET -- so a " +
        "malformed tenantId is refused here rather than risk it reaching raw SQL. This should be " +
        "unreachable in practice: tenantId comes from a validated JWT claim, never user input. Do " +
        "not relax or remove this check to make SET LOCAL parameterised later; it cannot be.",
    );
  }

  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`SET LOCAL app.current_tenant_id = '${tenantId}'`);
    // The callback must be async and must await here, not just return the promise fn() produces.
    // AsyncLocalStorage only reliably tracks continuations that were awaited from inside the
    // run() callback's own execution -- returning an un-awaited PrismaPromise loses the bound
    // tenantId the instant run() itself returns, before the query actually executes. Verified by
    // smoke check: the first draft of this pattern in tenant-scoping.extension.ts's own tests hit
    // exactly this bug.
    return tenantContext.run(tenantId, async () => {
      return await fn(tx);
    });
  });
}
