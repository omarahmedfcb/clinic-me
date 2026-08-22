import { AsyncLocalStorage } from "node:async_hooks";
import type { AuditAction } from "../generated/prisma/client.ts";

export interface AuditDetails {
  entityType: string;
  entityId: string;
  previousState?: unknown;
  newState?: unknown;
  /** Overrides AuditInterceptor's HTTP-verb-inferred action, for a write that isn't a plain CRUD verb. */
  action?: AuditAction;
}

/**
 * Carries the current mutation's audit detail from the service that performs it to
 * AuditInterceptor, which is the only thing that actually writes to audit_logs. An interceptor
 * sees the HTTP request and whatever the handler returns -- nothing about what happened to a
 * database row in between. It cannot know a created row's id (assigned by the database) or an
 * updated row's *before* state (never present in the request, and the response typically only
 * carries *after*). Only the service performing the mutation knows those, so it reports them here.
 *
 * Mirrors tenant-context.ts's shape deliberately, with one difference: record() silently does
 * nothing if called with no container bound (outside AuditInterceptor's run() scope), rather than
 * throwing the way tenantContext.getOrThrow() does. A missing tenant binding risks a query running
 * fully unscoped -- a correctness/security failure worth crashing over. A missing audit-context
 * binding just means detail has nowhere to go; the interceptor already logs that loudly on its
 * own (AuditInterceptor.writeAuditRow) once the request completes, and a business mutation must
 * not fail merely because its audit trail couldn't be recorded.
 */
const storage = new AsyncLocalStorage<{ value?: AuditDetails }>();

export const auditContext = {
  /** AuditInterceptor calls this once per mutating request, wrapping the handler's execution. */
  run<T>(fn: () => T): T {
    return storage.run({}, fn);
  },

  /** The service performing the mutation calls this to report what it did. */
  record(details: AuditDetails): void {
    const box = storage.getStore();
    if (box) box.value = details;
  },

  /** AuditInterceptor calls this after the handler completes, to read what was reported. */
  get(): AuditDetails | undefined {
    return storage.getStore()?.value;
  },
};
