// EXPENSES-DESIGN: the ledger, its bills and the profit-and-loss report, under expenses.read and expenses.record (owner and admin).
// A bill's bytes are only ever downloaded, never rendered, as attachments are (Q10).
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UnprocessableEntityException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import { actorContext } from "../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../common/auth.guard.ts";
import { PermissionGuard } from "../../common/permission.guard.ts";
import { refusal } from "../../common/refusals.ts";
import { RequirePermission } from "../../common/require-permission.decorator.ts";
import { TenantGuard } from "../../common/tenant.guard.ts";
import { STORAGE_PROVIDER, type StorageProvider } from "../attachments/storage/storage-provider.ts";
import { MAX_ATTACHMENT_BYTES } from "../attachments/storage/storage.config.ts";
import { addCategory, listCategories, setCategoryActive } from "./expense-categories.service.ts";
import { exportExpenses } from "./expenses-export.ts";
import { AddCategoryDto, CategoryActiveDto, ExpensePeriodDto, ProfitAndLossPeriodDto, RecordExpenseDto, VoidExpenseDto } from "./expenses.dto.ts";
import { listExpenses, readOfficeFile, recordExpense, uploadOfficeFile, voidExpense, type ExpenseResult } from "./expenses.service.ts";
import { profitAndLoss } from "./profit-and-loss.ts";

const STATUS: Record<string, (body: object) => Error> = {
  NOT_FOUND: (body) => new NotFoundException(body),
  EXPENSE_ALREADY_VOIDED: (body) => new ConflictException(body),
  EXPENSE_VOIDED_BY_ITS_MODULE: (body) => new ConflictException(body),
  CATEGORY_NAME_TAKEN: (body) => new ConflictException(body),
  CATEGORY_BUILT_IN: (body) => new ConflictException(body),
  CATEGORY_INACTIVE: (body) => new UnprocessableEntityException(body),
  EXPENSE_DATE_IN_FUTURE: (body) => new UnprocessableEntityException(body),
  BRANCH_REQUIRED: (body) => new UnprocessableEntityException(body),
  INVALID_PERIOD: (body) => new UnprocessableEntityException(body),
};

@Controller()
@UseGuards(AuthGuard, TenantGuard, PermissionGuard)
export class ExpensesController {
  constructor(@Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider) {}

  private caller(request: AuthenticatedRequest) {
    return { tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow(), role: request.authClaims.role, membershipId: request.authClaims.membershipId };
  }

  private unwrap<T>(result: ExpenseResult<T>): T {
    if (result.ok) return result.value;
    const body = refusal(result.code, result.params);
    throw (STATUS[result.code] ?? ((payload: object) => new BadRequestException(payload)))(body);
  }

  @Get("expenses")
  @RequirePermission("expenses.read")
  async list(@Req() request: AuthenticatedRequest, @Query() query: ExpensePeriodDto) {
    return this.unwrap(await listExpenses(this.caller(request), query));
  }

  @Post("expenses")
  @RequirePermission("expenses.record")
  async record(@Req() request: AuthenticatedRequest, @Body() body: RecordExpenseDto) {
    return this.unwrap(await recordExpense(this.caller(request), body, new Date()));
  }

  @Post("expenses/:id/void")
  @HttpCode(200)
  @RequirePermission("expenses.record")
  async void(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Body() body: VoidExpenseDto) {
    return this.unwrap(await voidExpense(this.caller(request), id, body.reason));
  }

  @Post("expenses/files")
  @RequirePermission("expenses.record")
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: MAX_ATTACHMENT_BYTES + 1, files: 1 }, defParamCharset: "utf8" }))
  async upload(@Req() request: AuthenticatedRequest, @UploadedFile() file: { originalname: string; mimetype: string; buffer: Buffer } | undefined) {
    if (file === undefined) throw new BadRequestException(refusal("NO_FILE_UPLOADED"));
    return this.unwrap(await uploadOfficeFile(this.caller(request), this.storage, { fileName: file.originalname, declaredMimeType: file.mimetype, bytes: file.buffer }));
  }

  @Get("expenses/files/:id/content")
  @RequirePermission("expenses.read")
  async content(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Res() response: Response): Promise<void> {
    const { fileName, mimeType, bytes } = this.unwrap(await readOfficeFile(this.caller(request), this.storage, id));
    response.setHeader("Content-Type", mimeType);
    response.setHeader("Content-Length", bytes.byteLength);
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Content-Disposition", `attachment; filename="bill"; filename*=UTF-8''${encodeURIComponent(fileName)}`);
    response.end(bytes);
  }

  @Get("expenses/export")
  @RequirePermission("expenses.read")
  async export(@Req() request: AuthenticatedRequest, @Query() query: ExpensePeriodDto, @Res() response: Response): Promise<void> {
    const { fileName, bytes } = this.unwrap(await exportExpenses(this.caller(request), query));
    response.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    response.setHeader("Content-Length", bytes.byteLength);
    response.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    response.end(bytes);
  }

  @Get("expense-categories")
  @RequirePermission("expenses.read")
  async categories(@Req() request: AuthenticatedRequest) {
    return listCategories(this.caller(request));
  }

  @Post("expense-categories")
  @RequirePermission("expenses.record")
  async addCategory(@Req() request: AuthenticatedRequest, @Body() body: AddCategoryDto) {
    return this.unwrap(await addCategory(this.caller(request), body.nameAr));
  }

  @Post("expense-categories/:id/active")
  @HttpCode(200)
  @RequirePermission("expenses.record")
  async setActive(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Body() body: CategoryActiveDto) {
    return this.unwrap(await setCategoryActive(this.caller(request), id, body.isActive));
  }

  @Get("reports/profit-and-loss")
  @RequirePermission("expenses.read")
  async profitAndLoss(@Req() request: AuthenticatedRequest, @Query() query: ProfitAndLossPeriodDto) {
    return this.unwrap(await profitAndLoss(this.caller(request), query));
  }
}
