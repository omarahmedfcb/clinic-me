// LOCAL-ARCHIVE-DESIGN §12: removing a cloud attachment from its visit, doctor-only under visits.write like every route on the
// attachments controller; the device attachment's removal sits beside it on the archive controller.
import { Controller, HttpCode, Param, ParseUUIDPipe, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import { unwrap } from "../archive/archive-shared.ts";
import { callerOf } from "../attendance/attendance.controller.ts";
import { removeAttachment } from "./attachment-removal.ts";

@Controller()
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class AttachmentRemovalController {
  @Post("attachments/:id/remove") @HttpCode(200) @RequirePermission("visits.write")
  async remove(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string) { return unwrap(await removeAttachment(callerOf(request), id, new Date())); }
}
