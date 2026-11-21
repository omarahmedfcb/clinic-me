// OFFLINE-ASSESSMENT §6 (ruled 2026-11-21): a write resent with the Idempotency-Key of an attempt that already ran is answered with that
// attempt's response, never run again; a refusal is replayed too, a crash frees the key, and a key kept a day or running a minute expires.
import {
  BadRequestException,
  CallHandler,
  ConflictException,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  NestInterceptor,
  StreamableFile,
  UnprocessableEntityException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { createHash } from "node:crypto";
import { catchError, from, mergeMap, of, throwError, type Observable } from "rxjs";
import { actorContext } from "./actor-context.ts";
import type { AuthenticatedRequest } from "./auth.guard.ts";
import { refusal } from "./refusals.ts";
import { withTenant, type ActorContext } from "../prisma/with-tenant.ts";

export const IDEMPOTENCY_HEADER = "idempotency-key";
export const IN_PROGRESS_TAKEOVER_MS = 60_000;
const HTTP_CODE_METADATA = "__httpCode__";
const WRITES = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Scope = { tenantId: string; userId: string; key: string };
type Claim = { kind: "fresh" } | { kind: "busy" } | { kind: "mismatch" } | { kind: "replay"; status: number; body: unknown };
interface Row { request_hash: string; status_code: number | null; response_body: unknown; created_at: Date }

export const requestHash = (method: string, url: string, body: unknown): string =>
  createHash("sha256").update(`${method} ${url}\n${JSON.stringify(body ?? null)}`).digest("hex");

const replayable = (body: unknown): boolean =>
  !(Buffer.isBuffer(body) || body instanceof StreamableFile || (typeof body === "object" && body !== null && typeof (body as { pipe?: unknown }).pipe === "function"));

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const claims = request.authClaims as AuthenticatedRequest["authClaims"] | undefined;
    const header = request.headers[IDEMPOTENCY_HEADER];
    if (claims === undefined || !WRITES.has(request.method) || header === undefined) return next.handle();
    const key = Array.isArray(header) ? (header[0] ?? "") : header;
    if (!UUID.test(key)) throw new BadRequestException(refusal("IDEMPOTENCY_KEY_INVALID"));

    const actor = actorContext.getOrThrow();
    const scope: Scope = { tenantId: claims.tenantId, userId: claims.sub, key };
    const declared = this.reflector.get<number | undefined>(HTTP_CODE_METADATA, context.getHandler());
    const success = declared ?? (request.method === "POST" ? HttpStatus.CREATED : HttpStatus.OK);
    const settle = (status: number | null, body: unknown) => (status === null ? release(scope, actor) : store(scope, actor, status, body));

    return from(claim(scope, actor, requestHash(request.method, request.originalUrl, request.body))).pipe(
      mergeMap((claimed): Observable<unknown> => {
        if (claimed.kind === "mismatch") return throwError(() => new UnprocessableEntityException(refusal("IDEMPOTENCY_KEY_REUSED")));
        if (claimed.kind === "busy") return throwError(() => new ConflictException(refusal("IDEMPOTENT_IN_PROGRESS")));
        if (claimed.kind === "replay") {
          return claimed.status >= 400 ? throwError(() => new HttpException(claimed.body as object, claimed.status)) : of(claimed.body);
        }
        return next.handle().pipe(
          mergeMap((body) => from(settle(replayable(body) ? success : null, body)).pipe(mergeMap(() => of(body)))),
          catchError((error: unknown) => {
            const answered = error instanceof HttpException && error.getStatus() < 500;
            return from(answered ? settle(error.getStatus(), error.getResponse()) : settle(null, null)).pipe(mergeMap(() => throwError(() => error)));
          }),
        );
      }),
    );
  }
}

const store = (scope: Scope, actor: ActorContext, status: number, body: unknown) =>
  withTenant(scope.tenantId, actor, (tx) => tx.$executeRaw`
    UPDATE idempotent_requests SET status_code = ${status}, response_body = ${JSON.stringify(body ?? null)}::jsonb, completed_at = now()
     WHERE user_id = ${scope.userId}::uuid AND key = ${scope.key}::uuid`);

const release = (scope: Scope, actor: ActorContext) =>
  withTenant(scope.tenantId, actor, (tx) => tx.$executeRaw`
    DELETE FROM idempotent_requests WHERE user_id = ${scope.userId}::uuid AND key = ${scope.key}::uuid AND completed_at IS NULL`);

function claim(scope: Scope, actor: ActorContext, hash: string): Promise<Claim> {
  return withTenant(scope.tenantId, actor, async (tx) => {
    await tx.$executeRaw`DELETE FROM idempotent_requests WHERE user_id = ${scope.userId}::uuid AND created_at < now() - interval '1 day'`;
    const inserted = await tx.$executeRaw`
      INSERT INTO idempotent_requests (tenant_id, user_id, key, request_hash)
      VALUES (${scope.tenantId}::uuid, ${scope.userId}::uuid, ${scope.key}::uuid, ${hash})
      ON CONFLICT (user_id, key) DO NOTHING`;
    if (inserted === 1) return { kind: "fresh" };
    const rows = await tx.$queryRaw<Row[]>`
      SELECT request_hash, status_code, response_body, created_at FROM idempotent_requests
       WHERE user_id = ${scope.userId}::uuid AND key = ${scope.key}::uuid FOR UPDATE`;
    const row = rows[0];
    if (row === undefined) return { kind: "busy" };
    if (row.request_hash !== hash) return { kind: "mismatch" };
    if (row.status_code !== null) return { kind: "replay", status: row.status_code, body: row.response_body };
    if (Date.now() - row.created_at.getTime() < IN_PROGRESS_TAKEOVER_MS) return { kind: "busy" };
    await tx.$executeRaw`UPDATE idempotent_requests SET created_at = now() WHERE user_id = ${scope.userId}::uuid AND key = ${scope.key}::uuid`;
    return { kind: "fresh" };
  });
}
