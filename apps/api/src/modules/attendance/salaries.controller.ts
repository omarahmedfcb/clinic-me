// ATTENDANCE-DESIGN v2 §6-7: the calculator, «صرف الراتب» and the owner's void under salaries.pay, whose revocation the guard reads on
// every request; the owner's revocation list and setter under attendance.manage, refused to anyone but the owner by the service.
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import { salaryRevocations, setSalaryRevocation } from "./attendance-grants.ts";
import { callerOf, unwrap } from "./attendance.controller.ts";
import { PaySalaryDto, RevocationDto, SalaryQueryDto, VoidSalaryDto } from "./attendance.dto.ts";
import { paySalary, previewSalary, voidSalary } from "./salaries.ts";

@Controller("attendance")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class SalariesController {
  @Get("salary/preview") @RequirePermission("salaries.pay")
  async preview(@Req() request: AuthenticatedRequest, @Query() query: SalaryQueryDto) { return unwrap(await previewSalary(callerOf(request), query, new Date())); }

  @Post("salary/pay") @RequirePermission("salaries.pay")
  async pay(@Req() request: AuthenticatedRequest, @Body() body: PaySalaryDto) { return unwrap(await paySalary(callerOf(request), body, new Date())); }

  @Post("salary/:id/void") @HttpCode(200) @RequirePermission("salaries.pay")
  async void(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Body() body: VoidSalaryDto) {
    return unwrap(await voidSalary(callerOf(request), id, body.reason));
  }

  @Get("grants/salaries") @RequirePermission("attendance.manage")
  async revocations(@Req() request: AuthenticatedRequest) { return unwrap(await salaryRevocations(callerOf(request))); }

  @Put("grants/salaries/:membershipId") @RequirePermission("attendance.manage")
  async revoke(@Req() request: AuthenticatedRequest, @Param("membershipId", ParseUUIDPipe) membershipId: string, @Body() body: RevocationDto) {
    return unwrap(await setSalaryRevocation(callerOf(request), membershipId, body.revoked));
  }
}
