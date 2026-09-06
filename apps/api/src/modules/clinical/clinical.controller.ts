import {
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Req,
  UseGuards,
} from "@nestjs/common";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { refusal } from "../../common/refusals.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import { getAppointmentDetail } from "../appointments/appointment-detail.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import { getClinicalHistory, getClinicalSummary } from "./clinical.service.ts";
import { getAppointmentVisit } from "./visit-detail.ts";

/**
 * The appointment detail panel's reads — `PHASE-4.md`.
 *
 * **Three endpoints, not one response shaped by role.** `CLAUDE.md` requires clinical content to be
 * separated "by separate endpoints and separate DTOs — never by filtering fields out of one
 * response". So:
 *
 * | route | capability | who |
 * |---|---|---|
 * | `/detail` | `appointments.write` | reception, admin, owner, doctor — no clinical content |
 * | `/clinical-summary` | `visits.readContent` | doctor only, enforced at the route |
 * | `/clinical-history` | `visits.readContent` | doctor only, **and** only while the patient is present |
 * | `/visit` | `visits.readContent` | doctor only, same gate as `/clinical-history` — Q18 |
 *
 * `visits.readContent` is NONE for OWNER, ADMIN and RECEPTIONIST, so `PermissionGuard` refuses the
 * clinical routes before any handler runs. Reception cannot reach either level, which is the
 * ruling — and it is refused by the matrix rather than by a branch someone could delete.
 */
@Controller("appointments/:id")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class ClinicalController {
  private caller(request: AuthenticatedRequest): CallerContext {
    return {
      tenantId: request.authClaims.tenantId,
      actor: actorContext.getOrThrow(),
      role: request.authClaims.role,
      membershipId: request.authClaims.membershipId,
    };
  }

  /** The non-clinical panel. Everything reception is entitled to, and nothing more. */
  @Get("detail")
  @RequirePermission("appointments.read")
  async detail(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string) {
    const detail = await getAppointmentDetail(this.caller(request), id);
    if (detail === null) throw new NotFoundException(refusal("NOT_FOUND", { resource: "appointment" }));
    return detail;
  }

  /**
   * Level 1 — the safety summary. Automatic for a doctor, never behind a button.
   *
   * A read of another doctor's patient writes a `READ_SENSITIVE` audit row inside the same
   * transaction, so a summary that was served is a summary that was recorded.
   */
  @Get("clinical-summary")
  @RequirePermission("visits.readContent")
  async summary(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string) {
    const result = await getClinicalSummary(
      this.caller(request),
      request.authClaims.role,
      id,
    );
    if (result.ok) return result.value;
    throw new NotFoundException(refusal(result.refusal.code, result.refusal.params));
  }

  /**
   * Level 2 — the full record, only while the patient is with this doctor.
   *
   * `NOT_PRESENT` is 409 rather than 404 on purpose. The caller is a doctor looking at an
   * appointment they can legitimately see on a screen, so pretending it does not exist would be
   * theatre; what is withheld is the content. 409 lets the panel say "available once the patient is
   * with you", which a receptionist-facing 404 could not.
   */
  @Get("clinical-history")
  @RequirePermission("visits.readContent")
  async history(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string) {
    const result = await getClinicalHistory(
      this.caller(request),
      request.authClaims.role,
      id,
    );
    if (result.ok) return result.value;
    const body = refusal(result.refusal.code, result.refusal.params);
    if (result.refusal.code === "NOT_PRESENT") throw new ConflictException(body);
    throw new NotFoundException(body);
  }

  /**
   * One visit in full, with its attachments and revisions — Q18, revised 2026-09-05.
   *
   * **Appointment-scoped, and that is the ruling rather than a routing preference.** A visit-scoped
   * `GET /visits/:id` was built first and reversed: it needed its own ownership logic, and a second
   * ownership path is the shape this project has been bitten by repeatedly. This handler resolves
   * access through `resolveAccess` like its two siblings above, so there is one rule and the
   * transfer grant composes without being mentioned.
   *
   * `NOT_PRESENT` is 409 for the same reason `/clinical-history` returns 409 — the caller is a
   * doctor looking at an appointment they can legitimately see, so pretending it does not exist
   * would be theatre; what is withheld is the content. This also retires the 403-vs-409 split I
   * flagged on the visit-scoped version: there is now one convention because there is one path.
   */
  @Get("visit")
  @RequirePermission("visits.readContent")
  async visit(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string) {
    const result = await getAppointmentVisit(
      this.caller(request),
      request.authClaims.role,
      id,
      new Date(),
    );
    if (result.ok) return result.value;
    const body = refusal(result.refusal.code, result.refusal.params);
    if (result.refusal.code === "NOT_PRESENT") throw new ConflictException(body);
    throw new NotFoundException(body);
  }
}
