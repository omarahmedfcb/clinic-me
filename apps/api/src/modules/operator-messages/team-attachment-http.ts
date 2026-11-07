// G2b: the HTTP half shared by the clinic's and the operator's team-file routes: the upload interceptor (one byte past the cap,
// so the service is the one authority, and UTF-8 names), each refusal's status, and the always-download response.
import { BadRequestException, NotFoundException, PayloadTooLargeException, UnprocessableEntityException, UnsupportedMediaTypeException } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import { refusal, type RefusalCode, type RefusalParams } from "../../common/refusals.ts";
import { MAX_TEAM_ATTACHMENT_BYTES } from "./team-store.ts";

export const teamFileInterceptor = () => FileInterceptor("file", { limits: { fileSize: MAX_TEAM_ATTACHMENT_BYTES + 1, files: 1 }, defParamCharset: "utf8" });

export function refuseTeamFile(code: RefusalCode, params: RefusalParams): never {
  const body = refusal(code, params);
  if (code === "NOT_FOUND") throw new NotFoundException(body);
  if (code === "TOO_LARGE") throw new PayloadTooLargeException(body);
  if (code === "UNSUPPORTED_TYPE" || code === "HEIC_NOT_CONVERTED") throw new UnsupportedMediaTypeException(body);
  if (code === "TOO_MANY_ATTACHMENTS") throw new UnprocessableEntityException(body);
  throw new BadRequestException(body);
}

/** Always a download, never inline, with the sniffed type and the UTF-8 name, as patient attachments are served. */
export function sendTeamFile(response: Response, file: { fileName: string; contentType: string; bytes: Buffer }): void {
  response.setHeader("Content-Type", file.contentType);
  response.setHeader("Content-Length", file.bytes.byteLength);
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Content-Disposition", `attachment; filename="attachment"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`);
  response.end(file.bytes);
}
