import { randomUUID } from "node:crypto";
import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from "@nestjs/common";
import { Observable } from "rxjs";
import { concatMap } from "rxjs/operators";
import type { AuditAction } from "../generated/prisma/client.ts";
import { PrismaService } from "../prisma/prisma.service.ts";
import type { AuthenticatedRequest } from "./auth.guard.ts";
import { auditContext } from "./audit-context.ts";

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function inferActionFromMethod(method: string): AuditAction {
  if (method === "POST") return "CREATE";
  if (method === "DELETE") return "DELETE";
  return "UPDATE"; // PUT, PATCH
}

/**
 * The sole write path to audit_logs -- see audit-context.ts for the full division of
 * responsibility between this interceptor and the service reporting into auditContext.
 *
 * - Reads (GET/HEAD) are not wrapped at all: no auditContext, no audit_logs row, ever.
 * - A write that throws never reaches the tap() below (RxJS only runs tap's next-callback on a
 *   successful emission), so a failed mutation writes no row. Deliberate, not an oversight: this
 *   schema has no "attempted but failed" column, no status enum value for it, and a failed
 *   create often has no entity_id at all to attach a row to (entity_id is NOT NULL) -- forcing
 *   one in would misrepresent a row that already reads as "this really happened." A different
 *   signal (failed-attempt monitoring) belongs in a different table if it's ever wanted, not
 *   shoehorned into this one.
 * - The write happens in a concatMap() after next.handle()'s Observable emits -- i.e. after the
 *   service's own withTenant() transaction has already committed. That makes the audit write
 *   independent of the mutation's transaction by construction, not by a special case: nothing
 *   about this code is inside that transaction, so there is nothing for a later, unrelated
 *   rollback to undo. If the mutation's own transaction rolled back, next.handle() throws instead
 *   of emitting, and per the point above, no row is written either way -- consistent with "no row
 *   represents a change that didn't happen."
 * - concatMap(), not tap(): tap()'s callback is fire-and-forget -- the stream emits (and the HTTP
 *   response goes out) without waiting for the returned promise, so "the audit row exists" would
 *   only be true *most* of the time, racing whatever else the process happens to be doing. Found
 *   by a genuinely flaky test, not by inspection: two tests using the same pattern, one with real
 *   extra DB round-trips before the write and one without, passed and failed respectively -- the
 *   round-trips were incidentally giving the fire-and-forget write enough of a head start.
 *   concatMap() makes the response wait for the write to actually finish. A write failure is
 *   caught and logged rather than propagated, though: the mutation itself already succeeded, and
 *   failing the client's response over a logging failure would be worse than a gap in the trail.
 */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger(AuditInterceptor.name);

  constructor(private readonly prisma: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!WRITE_METHODS.has(request.method)) {
      return next.handle();
    }

    // Constructed manually, not via next.handle().pipe(...) directly, so that the subscribe()
    // call -- and therefore the handler's actual execution -- happens synchronously inside
    // auditContext.run()'s callback. AsyncLocalStorage only reliably propagates through
    // continuations that were begun from inside run()'s own synchronous frame (the exact same
    // lesson from building with-tenant.ts: composing an Observable/Promise and returning it for
    // something else to subscribe/await *later* loses the binding before execution even starts).
    return new Observable((subscriber) => {
      auditContext.run(() => {
        const subscription = next
          .handle()
          .pipe(
            concatMap(async (value) => {
              await this.writeAuditRowSafely(request, inferActionFromMethod(request.method));
              return value;
            }),
          )
          .subscribe(subscriber);
        subscriber.add(subscription);
      });
    });
  }

  private async writeAuditRowSafely(request: AuthenticatedRequest, defaultAction: AuditAction): Promise<void> {
    try {
      await this.writeAuditRow(request, defaultAction);
    } catch (err) {
      this.logger.error(
        `Failed to write audit_logs row for ${request.method} ${request.originalUrl} -- the ` +
          "mutation itself already succeeded and its response is not blocked by this failure.",
        err instanceof Error ? err.stack : String(err),
      );
    }
  }

  private async writeAuditRow(request: AuthenticatedRequest, defaultAction: AuditAction): Promise<void> {
    const details = auditContext.get();
    if (!details) {
      this.logger.warn(
        `Mutation ${request.method} ${request.originalUrl} completed with no audit detail recorded -- ` +
          "entity_type/entity_id are NOT NULL on audit_logs, so nothing was written. The service " +
          "handling this route must call auditContext.record(...).",
      );
      return;
    }

    const { tenantId, sub: actorUserId, role } = request.authClaims;
    await this.prisma.client.auditLog.create({
      data: {
        id: randomUUID(),
        tenantId,
        actorUserId,
        actorRole: role,
        action: details.action ?? defaultAction,
        entityType: details.entityType,
        entityId: details.entityId,
        previousState: (details.previousState ?? null) as never,
        newState: (details.newState ?? null) as never,
        ipAddress: request.ip ?? "unknown",
        userAgent: request.headers["user-agent"] ?? "unknown",
      },
    });
  }
}
