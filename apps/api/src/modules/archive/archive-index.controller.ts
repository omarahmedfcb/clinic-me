// LOCAL-ARCHIVE-DESIGN §5, §10.5: what the desk and the admin see, as the attachment summary does: that a patient has archived studies,
// their type, date and device, under visits.readIndex; and the clinic's size with the devices list under clinicSettings.manage. Never a file.
import { Body, Controller, Get, Param, ParseUUIDPipe, Put, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import { MAX_ATTACHMENT_BYTES } from "../attachments/storage/storage.config.ts";
import { callerOf } from "../attendance/attendance.controller.ts";
import { ThresholdDto } from "./archive.dto.ts";
import { unwrap } from "./archive-shared.ts";
import { listDevices } from "./devices.ts";
import { summariseEntries } from "./entries.ts";

@Controller()
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class ArchiveIndexController {
  @Get("patients/:id/archive-summary") @RequirePermission("visits.readIndex")
  async summary(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string) { return unwrap(await summariseEntries(callerOf(request), id)); }

  @Get("archive/settings") @RequirePermission("clinicSettings.manage")
  async settings(@Req() request: AuthenticatedRequest) {
    const caller = callerOf(request);
    const tenant = await withTenant(caller.tenantId, caller.actor, (tx) => tx.tenant.findUniqueOrThrow({ where: { id: caller.tenantId }, select: { localArchiveThresholdBytes: true } }));
    return { thresholdBytes: tenant.localArchiveThresholdBytes, capBytes: MAX_ATTACHMENT_BYTES, devices: await listDevices(caller) };
  }

  @Put("archive/settings") @RequirePermission("clinicSettings.manage")
  async setThreshold(@Req() request: AuthenticatedRequest, @Body() body: ThresholdDto) {
    const caller = callerOf(request);
    await withTenant(caller.tenantId, caller.actor, (tx) => tx.tenant.update({ where: { id: caller.tenantId }, data: { localArchiveThresholdBytes: body.thresholdBytes } }));
    return { thresholdBytes: body.thresholdBytes, capBytes: MAX_ATTACHMENT_BYTES };
  }
}
