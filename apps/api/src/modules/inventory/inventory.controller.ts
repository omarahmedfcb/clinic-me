// INVENTORY-DESIGN §2, §6-7: items and adjustments under inventory.manage; an item's history, the warnings and the two reports under
// inventory.read; the receptionist's purchase grant, set by the owner or an admin, under inventory.manage.
import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import { callerOf } from "../attendance/attendance.controller.ts";
import { unwrap } from "./inventory-shared.ts";
import { adjustStock } from "./adjustments.ts";
import { AdjustmentDto, CreateItemDto, GrantDto, MovementQueryDto, ReportQueryDto, UpdateItemDto } from "./inventory.dto.ts";
import { createItem, itemHistory, listItems, updateItem } from "./items.ts";
import { purchaseGrants, setPurchaseGrant } from "./purchase-grants.ts";
import { movementReport, stockReport, warnings } from "./reports.ts";

@Controller("inventory")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class InventoryController {
  @Get("items") @RequirePermission("inventory.manage")
  async items(@Req() request: AuthenticatedRequest) { return listItems(callerOf(request), new Date()); }

  @Post("items") @RequirePermission("inventory.manage")
  async create(@Req() request: AuthenticatedRequest, @Body() body: CreateItemDto) { return unwrap(await createItem(callerOf(request), body)); }

  @Patch("items/:id") @RequirePermission("inventory.manage")
  async update(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Body() body: UpdateItemDto) { return unwrap(await updateItem(callerOf(request), id, body)); }

  @Get("items/:id/history") @RequirePermission("inventory.read")
  async history(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string) { return unwrap(await itemHistory(callerOf(request), id)); }

  @Post("adjustments") @RequirePermission("inventory.manage")
  async adjust(@Req() request: AuthenticatedRequest, @Body() body: AdjustmentDto) { return unwrap(await adjustStock(callerOf(request), body)); }

  @Get("warnings") @RequirePermission("inventory.read")
  async warn(@Req() request: AuthenticatedRequest) { return warnings(callerOf(request), new Date()); }

  @Get("reports/stock") @RequirePermission("inventory.read")
  async stock(@Req() request: AuthenticatedRequest, @Query() query: ReportQueryDto) { return stockReport(callerOf(request), query.branchId); }

  @Get("reports/movement") @RequirePermission("inventory.read")
  async movement(@Req() request: AuthenticatedRequest, @Query() query: MovementQueryDto) { return movementReport(callerOf(request), query.month, query.branchId); }

  @Get("grants/purchase") @RequirePermission("inventory.manage")
  async grants(@Req() request: AuthenticatedRequest) { return unwrap(await purchaseGrants(callerOf(request))); }

  @Put("grants/purchase/:membershipId") @RequirePermission("inventory.manage")
  async grant(@Req() request: AuthenticatedRequest, @Param("membershipId", ParseUUIDPipe) membershipId: string, @Body() body: GrantDto) {
    return unwrap(await setPurchaseGrant(callerOf(request), membershipId, body.granted));
  }
}
