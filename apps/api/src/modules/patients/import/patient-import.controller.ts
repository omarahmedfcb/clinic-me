// PATIENT-IMPORT-DESIGN §1-3: the template, the preview and the import, for whoever holds patients.write; the file is held in
// memory up to 2 MB and a byte, and the service refuses anything larger.
import { BadRequestException, Controller, Get, HttpCode, Post, Req, Res, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import { actorContext } from "../../../common/actor-context.ts";
import { AuthGuard, type AuthenticatedRequest } from "../../../common/auth.guard.ts";
import { PermissionGuard } from "../../../common/permission.guard.ts";
import { refusal } from "../../../common/refusals.ts";
import { RequirePermission } from "../../../common/require-permission.decorator.ts";
import { TenantGuard } from "../../../common/tenant.guard.ts";
import { RetryAfterThrottlerGuard, SkipAllThrottlers, ThrottleOnly } from "../../../common/throttlers.ts";
import { INTAKE_THROTTLER, WRITE_THROTTLE_LIMITS } from "../../../common/write-throttle.ts";
import type { CallerContext } from "../patients.service.ts";
import { importTemplate } from "./import-template.ts";
import { MAX_IMPORT_BYTES, previewImport, runImport, type ImportFile } from "./patient-import.ts";

interface UploadedSpreadsheet { originalname: string; buffer: Buffer }
const upload = () => FileInterceptor("file", { limits: { fileSize: MAX_IMPORT_BYTES + 1, files: 1 }, defParamCharset: "utf8" });

@Controller("patients/import")
@UseGuards(AuthGuard, TenantGuard, PermissionGuard, RetryAfterThrottlerGuard)
@SkipAllThrottlers()
export class PatientImportController {
  private caller(request: AuthenticatedRequest): CallerContext {
    return { tenantId: request.authClaims.tenantId, actor: actorContext.getOrThrow() };
  }

  private file(file: UploadedSpreadsheet | undefined): ImportFile {
    if (file === undefined) throw new BadRequestException(refusal("NO_FILE_UPLOADED"));
    return { fileName: file.originalname, bytes: file.buffer };
  }

  @Get("template")
  @RequirePermission("patients.write")
  async template(@Res() response: Response): Promise<void> {
    const bytes = await importTemplate();
    response.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    response.setHeader("Content-Length", bytes.byteLength);
    response.setHeader("Content-Disposition", `attachment; filename="patients-template.xlsx"; filename*=UTF-8''${encodeURIComponent("قالب-المرضى.xlsx")}`);
    response.end(bytes);
  }

  @Post("preview")
  @HttpCode(200)
  @RequirePermission("patients.write")
  @UseInterceptors(upload())
  async preview(@Req() request: AuthenticatedRequest, @UploadedFile() file: UploadedSpreadsheet | undefined) {
    return previewImport(this.caller(request), this.file(file));
  }

  @Post()
  @HttpCode(200)
  @RequirePermission("patients.write")
  @ThrottleOnly(INTAKE_THROTTLER, WRITE_THROTTLE_LIMITS.intake, WRITE_THROTTLE_LIMITS.windowMs)
  @UseInterceptors(upload())
  async import(@Req() request: AuthenticatedRequest, @UploadedFile() file: UploadedSpreadsheet | undefined) {
    return runImport(this.caller(request), this.file(file));
  }
}
