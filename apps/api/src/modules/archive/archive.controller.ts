// LOCAL-ARCHIVE-DESIGN §5, §12: the doctor's routes, under visits.write or visits.readContent like the attachments; no route here or
// anywhere serves a device attachment's bytes, which never reach the server. The device is the X-Archive-Device key, hashed on arrival.
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import { callerOf } from "../attendance/attendance.controller.ts";
import { CreateEntryDto, DeviceLabelDto, ReconnectDto } from "./archive.dto.ts";
import { DEVICE_HEADER, deviceKeyHash, unwrap } from "./archive-shared.ts";
import { reconnect, registerDevice, renameDevice } from "./devices.ts";
import { createEntry, listEntries, removeEntry } from "./entries.ts";

const keyOf = (request: AuthenticatedRequest) => deviceKeyHash(request.headers[DEVICE_HEADER]);

@Controller()
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class ArchiveController {
  @Post("archive/devices") @RequirePermission("visits.write")
  async register(@Req() request: AuthenticatedRequest, @Body() body: DeviceLabelDto) { return unwrap(await registerDevice(callerOf(request), keyOf(request), body.label)); }

  @Patch("archive/devices/current") @RequirePermission("visits.write")
  async rename(@Req() request: AuthenticatedRequest, @Body() body: DeviceLabelDto) { return unwrap(await renameDevice(callerOf(request), keyOf(request), body.label)); }

  @Post("archive/reconnect") @HttpCode(200) @RequirePermission("visits.write")
  async reconnect(@Req() request: AuthenticatedRequest, @Body() body: ReconnectDto) { return unwrap(await reconnect(callerOf(request), keyOf(request), body.entries, new Date())); }

  @Get("patients/:patientId/archive-entries") @RequirePermission("visits.readContent")
  async list(@Req() request: AuthenticatedRequest, @Param("patientId", ParseUUIDPipe) patientId: string) { return unwrap(await listEntries(callerOf(request), patientId, keyOf(request), new Date())); }

  @Post("patients/:patientId/archive-entries") @RequirePermission("visits.write")
  async create(@Req() request: AuthenticatedRequest, @Param("patientId", ParseUUIDPipe) patientId: string, @Body() body: CreateEntryDto) {
    return unwrap(await createEntry(callerOf(request), patientId, keyOf(request), body));
  }

  @Post("archive-entries/:id/remove") @HttpCode(200) @RequirePermission("visits.write")
  async remove(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string) { return unwrap(await removeEntry(callerOf(request), id, new Date())); }
}
