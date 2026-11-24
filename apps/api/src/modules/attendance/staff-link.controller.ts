// ATTENDANCE-DESIGN v2 §2-4: the staff page's routes. No login and no capability: the token in the path and the device key in the
// X-Staff-Device header are the only key, rate-limited, and every refusal is recorded like a sign-in refusal.
import { Body, Controller, Get, Header, HttpCode, Inject, Param, Post, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { ThrottleOnly } from "../../common/throttlers.ts";
import { STORAGE_PROVIDER, type StorageProvider } from "../attachments/storage/storage-provider.ts";
import { factsOf, unwrap } from "./attendance.controller.ts";
import { AskRequestDto, EnrolDto, PressDto } from "./attendance.dto.ts";
import { resolveLink, type Link } from "./staff-link.ts";
import { STAFF_LINK_THROTTLER } from "./staff-link-throttle.ts";
import { StaffLinkThrottlerGuard } from "./staff-link-throttle.guard.ts";
import { askRequest, consent, enrol, press, staffHome } from "./staff-page.ts";

@Controller("public/staff-link")
@UseGuards(StaffLinkThrottlerGuard)
export class StaffLinkController {
  constructor(@Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider) {}

  private async link(token: string, request: Request): Promise<Link> {
    return unwrap(await resolveLink(token, request.get("x-staff-device") ?? undefined, factsOf(request), new Date()));
  }

  @Get(":token") @ThrottleOnly(STAFF_LINK_THROTTLER, 30, 60_000)
  @Header("Cache-Control", "no-store") @Header("X-Robots-Tag", "noindex, nofollow") @Header("Referrer-Policy", "no-referrer")
  async home(@Param("token") token: string, @Req() request: Request) { return staffHome(await this.link(token, request), new Date()); }

  @Post(":token/consent") @HttpCode(200) @ThrottleOnly(STAFF_LINK_THROTTLER, 30, 60_000)
  async consent(@Param("token") token: string, @Req() request: Request) { return unwrap(await consent(await this.link(token, request), factsOf(request))); }

  @Post(":token/enrol") @HttpCode(200) @ThrottleOnly(STAFF_LINK_THROTTLER, 30, 60_000)
  async enrol(@Param("token") token: string, @Req() request: Request, @Body() body: EnrolDto) {
    return unwrap(await enrol(await this.link(token, request), body, this.storage, new Date()));
  }

  @Post(":token/press") @HttpCode(200) @ThrottleOnly(STAFF_LINK_THROTTLER, 30, 60_000)
  async press(@Param("token") token: string, @Req() request: Request, @Body() body: PressDto) {
    const location = body.location.kind === "POSITION" && body.location.latitude !== undefined && body.location.longitude !== undefined && body.location.accuracyM !== undefined
      ? { kind: "POSITION" as const, latitude: body.location.latitude, longitude: body.location.longitude, accuracyM: body.location.accuracyM }
      : { kind: body.location.kind === "REFUSED" ? ("REFUSED" as const) : ("UNAVAILABLE" as const) };
    return unwrap(await press(await this.link(token, request), { direction: body.direction, location, camera: body.camera,
      face: { found: body.face.found, distance: body.face.distance ?? null }, selfie: body.selfie ?? null }, this.storage, factsOf(request), new Date()));
  }

  @Post(":token/requests") @ThrottleOnly(STAFF_LINK_THROTTLER, 30, 60_000)
  async request(@Param("token") token: string, @Req() request: Request, @Body() body: AskRequestDto) { return unwrap(await askRequest(await this.link(token, request), body)); }
}
