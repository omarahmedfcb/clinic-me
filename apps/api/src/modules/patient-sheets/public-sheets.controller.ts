// CHARTS-DESIGN §17.3: the patient's sent sheet, no login; the token is the credential and every refusal is the same 404, as for the visit
// papers' link. A visit-papers token is refused here, as a sheet token is refused there.
import { Controller, Get, Header, Inject, NotFoundException, Param, Query, Res, ServiceUnavailableException, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { refusal } from "../../common/refusals.ts";
import { RetryAfterThrottlerGuard, ThrottleOnly } from "../../common/throttlers.ts";
import { STORAGE_PROVIDER, type StorageProvider } from "../attachments/storage/storage-provider.ts";
import { cachePdf, cachedPdf, renderPdf, RendererBusy } from "../visit-documents/pdf-renderer.ts";
import { resolveDocumentToken } from "../visit-documents/visit-document-links.ts";
import { recordView } from "../visit-documents/visit-documents.service.ts";
import { DOCUMENTS_PDF_THROTTLER, DOCUMENTS_READ_THROTTLER } from "../visit-documents/visit-documents-throttle.ts";
import { loadSentSheet, sheetHash, type PublicSentSheet } from "./sent-sheet.ts";

const gone = () => new NotFoundException(refusal("NOT_FOUND", { resource: "visit" }));

@Controller("public/patient-sheets")
export class PublicSheetsController {
  constructor(@Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider) {}

  private async sheetFor(token: string, count: boolean): Promise<PublicSentSheet> {
    const now = new Date();
    const link = await resolveDocumentToken(token, now);
    if (link === null || link.sheetSendId === null) throw gone();
    const sheet = await loadSentSheet(link.tenantId, link.sheetSendId, this.storage);
    if (sheet === null) throw gone();
    if (count) void recordView(link.tenantId, link.linkId, now);
    return sheet;
  }

  @Get(":token")
  @UseGuards(RetryAfterThrottlerGuard)
  @ThrottleOnly(DOCUMENTS_READ_THROTTLER, 60, 60_000)
  @Header("Cache-Control", "no-store")
  @Header("X-Robots-Tag", "noindex, nofollow")
  @Header("Referrer-Policy", "no-referrer")
  async read(@Param("token") token: string, @Query("render") render?: string): Promise<PublicSentSheet> {
    return this.sheetFor(token, render !== "1");
  }

  @Get(":token/pdf")
  @UseGuards(RetryAfterThrottlerGuard)
  @ThrottleOnly(DOCUMENTS_PDF_THROTTLER, 10, 60_000)
  async pdf(@Param("token") token: string, @Res() response: Response): Promise<void> {
    const sheet = await this.sheetFor(token, false);
    const key = `sheet:${sheetHash(sheet)}`;
    const now = Date.now();
    let bytes = cachedPdf(key, now);
    if (bytes === null) {
      const appUrl = process.env["PUBLIC_APP_URL"];
      if (!appUrl) throw new ServiceUnavailableException({ reason: "PUBLIC_APP_URL_NOT_SET" });
      try {
        bytes = await renderPdf(`${appUrl.replace(/\/+$/, "")}/s/${encodeURIComponent(token)}?render=1`);
      } catch (error) {
        if (error instanceof RendererBusy) throw new ServiceUnavailableException({ reason: "RENDERER_BUSY" });
        console.error("patient-sheets: PDF render failed", error);
        throw new ServiceUnavailableException({ reason: "RENDER_FAILED" });
      }
      cachePdf(key, bytes, now);
    }
    response.status(200).set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${sheet.kind.toLowerCase()}.pdf"`,
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
    }).send(bytes);
  }
}
