// ATTENDANCE-DESIGN v2 §1-5: the admin's attendance over HTTP, all under attendance.manage: staff and their links, faces and selfies,
// branch settings, the grid, its marks and sessions, and requests. Salary figures in the grid only for a holder of salaries.pay.
import { Body, Controller, Get, HttpCode, HttpException, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res, UseGuards } from "@nestjs/common";
import type { Request, Response } from "express";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { overridesFor, withOverride } from "../../common/capability-grants.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { permissionLevel } from "../../common/permissions.ts";
import { refusal } from "../../common/refusals.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import { STORAGE_PROVIDER, type StorageProvider } from "../attachments/storage/storage-provider.ts";
import { clearFace, issueLink, readPhoto, sendLink } from "./attendance-links.ts";
import { addMark, addSession } from "./attendance-marks.ts";
import { decideRequest, listRequests, pendingCount } from "./attendance-requests.ts";
import type { AttendanceCaller, AttendanceResult } from "./attendance-shared.ts";
import { createStaff, listPoints, listStaff, setAttendancePoint, updateStaff } from "./attendance-staff.ts";
import { exportMonth } from "./attendance-export.ts";
import { timesheet } from "./attendance-timesheet.ts";
import { AdminSessionDto, CreateStaffDto, DecideDto, MarkDto, PointDto, RequestsQueryDto, TimesheetQueryDto, UpdateStaffDto } from "./attendance.dto.ts";
import type { Facts } from "./staff-link.ts";

export const STATUS: Record<string, number> = {
  NOT_FOUND: 404, MONTH_LOCKED: 409, ALREADY_IN_THAT_STATE: 409, OWNER_ONLY: 403, INVALID_FIELD: 422, STAFF_LINK_INVALID: 404, STAFF_LINK_OTHER_DEVICE: 403,
  CONSENT_REQUIRED: 409, ENROLMENT_REQUIRED: 409,
};

export function unwrap<T>(result: AttendanceResult<T>): T {
  if (result.ok) return result.value;
  throw new HttpException(refusal(result.code, result.params), STATUS[result.code] ?? 422);
}
export const callerOf = (request: AuthenticatedRequest): AttendanceCaller =>
  ({ tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow(), role: request.authClaims.role, membershipId: request.authClaims.membershipId });
export const factsOf = (request: Request): Facts => ({ ip: request.ip ?? "unknown", userAgent: request.get("user-agent") ?? "unknown" });

@Controller("attendance")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class AttendanceController {
  constructor(@Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider) {}

  private async image(response: Response, bytes: Buffer | null): Promise<void> {
    if (bytes === null) throw new NotFoundException(refusal("NOT_FOUND", { resource: "attendanceSession" }));
    response.status(200).set({ "Content-Type": "image/jpeg", "Cache-Control": "private, no-store" }).send(bytes);
  }

  @Get("staff") @RequirePermission("attendance.manage")
  async staff(@Req() request: AuthenticatedRequest) { return listStaff(callerOf(request)); }

  @Post("staff") @RequirePermission("attendance.manage")
  async create(@Req() request: AuthenticatedRequest, @Body() body: CreateStaffDto) { return unwrap(await createStaff(callerOf(request), body)); }

  @Patch("staff/:id") @RequirePermission("attendance.manage")
  async update(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Body() body: UpdateStaffDto) { return unwrap(await updateStaff(callerOf(request), id, body)); }

  @Post("staff/:id/link") @HttpCode(200) @RequirePermission("attendance.manage")
  async link(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string) { return unwrap(await issueLink(callerOf(request), id, new Date())); }

  @Post("staff/:id/link/whatsapp") @HttpCode(200) @RequirePermission("attendance.manage")
  async whatsapp(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string) { return unwrap(await sendLink(callerOf(request), id)); }

  @Post("staff/:id/face/clear") @HttpCode(200) @RequirePermission("attendance.manage")
  async clear(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string) { return unwrap(await clearFace(callerOf(request), id)); }

  @Get("staff/:id/face") @RequirePermission("attendance.manage")
  async face(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Res() response: Response) {
    await this.image(response, await readPhoto(callerOf(request), { staffMemberId: id }, this.storage));
  }

  @Get("sessions/:id/selfie/:end") @RequirePermission("attendance.manage")
  async selfie(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Param("end") end: string, @Res() response: Response) {
    if (end !== "in" && end !== "out") throw new NotFoundException(refusal("NOT_FOUND", { resource: "attendanceSession" }));
    await this.image(response, await readPhoto(callerOf(request), { sessionId: id, end }, this.storage));
  }

  @Get("branches") @RequirePermission("attendance.manage")
  async points(@Req() request: AuthenticatedRequest) { return listPoints(callerOf(request)); }

  @Put("branches/:branchId/point") @RequirePermission("attendance.manage")
  async point(@Req() request: AuthenticatedRequest, @Param("branchId", ParseUUIDPipe) branchId: string, @Body() body: PointDto) {
    return unwrap(await setAttendancePoint(callerOf(request), branchId, { ...body, latitude: body.latitude ?? null, longitude: body.longitude ?? null }));
  }

  private async pays(request: AuthenticatedRequest): Promise<boolean> {
    const claims = request.authClaims;
    return withOverride(permissionLevel(claims.role, "salaries.pay"), (await overridesFor(claims.sub, claims.membershipId)).get("salaries.pay")) === "full";
  }

  @Get("timesheet") @RequirePermission("attendance.manage")
  async sheet(@Req() request: AuthenticatedRequest, @Query() query: TimesheetQueryDto) {
    return unwrap(await timesheet(callerOf(request), query, new Date(), await this.pays(request)));
  }

  @Get("timesheet/export") @RequirePermission("attendance.manage")
  async export(@Req() request: AuthenticatedRequest, @Query() query: TimesheetQueryDto, @Res() response: Response): Promise<void> {
    const { fileName, bytes } = unwrap(await exportMonth(callerOf(request), query, new Date(), await this.pays(request)));
    response.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    response.setHeader("Content-Length", bytes.byteLength);
    response.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    response.end(bytes);
  }

  @Post("marks") @RequirePermission("attendance.manage")
  async mark(@Req() request: AuthenticatedRequest, @Body() body: MarkDto) { return unwrap(await addMark(callerOf(request), body, factsOf(request))); }

  @Post("sessions") @RequirePermission("attendance.manage")
  async session(@Req() request: AuthenticatedRequest, @Body() body: AdminSessionDto) {
    return unwrap(await addSession(callerOf(request), { ...body, checkOut: body.checkOut ?? null }, factsOf(request)));
  }

  @Get("requests") @RequirePermission("attendance.manage")
  async requests(@Req() request: AuthenticatedRequest, @Query() query: RequestsQueryDto) { return listRequests(callerOf(request), query.show !== "all"); }

  @Get("requests/pending-count") @RequirePermission("attendance.manage")
  async pending(@Req() request: AuthenticatedRequest) { return pendingCount(callerOf(request)); }

  @Post("requests/:id/decision") @HttpCode(200) @RequirePermission("attendance.manage")
  async decide(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Body() body: DecideDto) {
    return unwrap(await decideRequest(callerOf(request), id, body));
  }
}
