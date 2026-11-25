// INVENTORY-DESIGN §4, §7: purchase invoices under inventory.purchase (the owner's and an admin's, and a receptionist's by grant): the picker and the
// barcode lookup, supplier autocomplete, the list, saving, voiding, and the invoice photo through office_files, as expense bills are.
import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Inject, Param, ParseUUIDPipe, Post, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { permissionLevel } from "../../common/permissions.ts";
import { refusal } from "../../common/refusals.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import { MAX_ATTACHMENT_BYTES } from "../attachments/storage/storage.config.ts";
import { STORAGE_PROVIDER, type StorageProvider } from "../attachments/storage/storage-provider.ts";
import { callerOf } from "../attendance/attendance.controller.ts";
import { unwrap } from "./inventory-shared.ts";
import { readOfficeFile, uploadOfficeFile } from "../expenses/expenses.service.ts";
import { withTenant } from "../../prisma/with-tenant.ts";
import { CreateInvoiceDto, InvoiceQueryDto, SupplierQueryDto, VoidInvoiceDto } from "./inventory.dto.ts";
import { itemByBarcode } from "./items.ts";
import { createInvoice, listInvoices, suppliers, voidInvoice } from "./purchases.ts";

@Controller("inventory")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class PurchasesController {
  constructor(@Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider) {}

  @Get("purchase/items") @RequirePermission("inventory.purchase")
  async items(@Req() request: AuthenticatedRequest) {
    const caller = callerOf(request);
    return withTenant(caller.tenantId, caller.actor, (tx) => tx.inventoryItem.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, unit: true, brand: true, barcode: true } }));
  }

  @Get("purchase/barcode/:code") @RequirePermission("inventory.purchase")
  async barcode(@Req() request: AuthenticatedRequest, @Param("code") code: string) { return unwrap(await itemByBarcode(callerOf(request), code)); }

  @Get("suppliers") @RequirePermission("inventory.purchase")
  async supplierNames(@Req() request: AuthenticatedRequest, @Query() query: SupplierQueryDto) { return suppliers(callerOf(request), query.q ?? ""); }

  @Get("invoices") @RequirePermission("inventory.purchase")
  async invoices(@Req() request: AuthenticatedRequest, @Query() query: InvoiceQueryDto) { return listInvoices(callerOf(request), query); }

  @Post("invoices") @RequirePermission("inventory.purchase")
  async create(@Req() request: AuthenticatedRequest, @Body() body: CreateInvoiceDto) {
    if (body.lines.some((line) => line.newItem !== undefined) && permissionLevel(request.authClaims.role, "inventory.manage") !== "full") {
      throw new ForbiddenException(refusal("NOT_PERMITTED", {}));
    }
    return unwrap(await createInvoice(callerOf(request), body));
  }

  @Post("invoices/:id/void") @HttpCode(200) @RequirePermission("inventory.purchase")
  async void(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Body() body: VoidInvoiceDto) {
    return unwrap(await voidInvoice(callerOf(request), id, body.reason));
  }

  @Post("files") @RequirePermission("inventory.purchase")
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: MAX_ATTACHMENT_BYTES + 1, files: 1 }, defParamCharset: "utf8" }))
  async upload(@Req() request: AuthenticatedRequest, @UploadedFile() file: { originalname: string; mimetype: string; buffer: Buffer } | undefined) {
    if (file === undefined) throw new BadRequestException(refusal("NO_FILE_UPLOADED"));
    return unwrap(await uploadOfficeFile(callerOf(request), this.storage, { fileName: file.originalname, declaredMimeType: file.mimetype, bytes: file.buffer }));
  }

  @Get("files/:id/content") @RequirePermission("inventory.purchase")
  async content(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Res() response: Response): Promise<void> {
    const { fileName, mimeType, bytes } = unwrap(await readOfficeFile(callerOf(request), this.storage, id));
    response.setHeader("Content-Type", mimeType);
    response.setHeader("Content-Length", bytes.byteLength);
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Content-Disposition", `attachment; filename="invoice"; filename*=UTF-8''${encodeURIComponent(fileName)}`);
    response.end(bytes);
  }
}
