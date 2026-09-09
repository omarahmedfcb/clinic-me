// Clinic identity and the doctor's print fields — Q28, pulled forward from Phase 5 because
// printing needs them. Images go through the `StorageProvider` seam; a second upload path would be
// a second thing to secure.

import { uuidv7 } from "uuidv7";
import { withTenant } from "../../prisma/with-tenant.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import {
  brandingKeyFor,
  isSafeBrandingKey,
  type BrandingKind,
} from "../attachments/domain/branding-key.ts";
import { sniff } from "../attachments/domain/sniff.ts";
import { ObjectNotFound, type StorageProvider } from "../attachments/storage/storage-provider.ts";
import { normalisePhone } from "../auth/phone.ts";

export interface ClinicIdentity {
  name: string;
  address: string;
  phone: string;
  secondaryPhone: string | null;
  /** Whether a logo is stored. The bytes come from the route, never a URL — see `branding-key.ts`. */
  hasLogo: boolean;
}

export interface DoctorPrintIdentity {
  doctorId: string;
  printedName: string | null;
  title: string;
  syndicateNumber: string | null;
  licenseNumber: string;
  hasSignature: boolean;
  hasStamp: boolean;
}

export type IdentityRefusal =
  | { code: "NOT_FOUND"; params: { resource: "doctor" } }
  | { code: "UNSUPPORTED_TYPE"; params: Record<string, never> }
  | { code: "EMPTY_FILE"; params: Record<string, never> }
  | { code: "HEIC_NOT_CONVERTED"; params: Record<string, never> }
  | { code: "TOO_LARGE"; params: { limit: number; actual: number } };

export type IdentityResult<T> = { ok: true; value: T } | { ok: false; refusal: IdentityRefusal };

/** A letterhead image is small. Two megabytes is generous for a logo and refuses a scanned page. */
export const MAX_BRANDING_BYTES = 2 * 1024 * 1024;

export async function getClinicIdentity(caller: CallerContext): Promise<ClinicIdentity> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const tenant = await tx.tenant.findUniqueOrThrow({
      where: { id: caller.tenantId },
      select: { name: true, address: true, phone: true, secondaryPhone: true, logoStorageKey: true },
    });
    return {
      name: tenant.name,
      address: tenant.address,
      phone: tenant.phone,
      secondaryPhone: tenant.secondaryPhone,
      hasLogo: tenant.logoStorageKey !== null,
    };
  });
}

export interface ClinicIdentityPatch {
  name?: string;
  address?: string;
  phone?: string;
  secondaryPhone?: string | null;
}

/**
 * Save the clinic's letterhead details.
 *
 * **A clinic number is normalised when it parses and kept as typed when it does not.** Landlines do
 * parse — `02 2735 1234` becomes `+20227351234` — so the fallback is narrower than it looks: it is
 * for the five-digit hotlines and extensions a letterhead also carries, which are not E.164 numbers
 * and never will be. Refusing those would make one of the numbers a clinic actually prints the one
 * number that cannot be stored. It mirrors `auth.controller.ts`, which already falls back to what
 * was typed when parsing fails.
 */
export async function saveClinicIdentity(
  caller: CallerContext,
  patch: ClinicIdentityPatch,
  defaultCountry: "EG" | "SA" | "AE",
): Promise<ClinicIdentity> {
  const printable = (typed: string): string => normalisePhone(typed, defaultCountry) ?? typed;

  await withTenant(caller.tenantId, caller.actor, async (tx) => {
    await tx.tenant.update({
      where: { id: caller.tenantId },
      data: {
        ...(patch.name === undefined ? {} : { name: patch.name }),
        ...(patch.address === undefined ? {} : { address: patch.address }),
        ...(patch.phone === undefined ? {} : { phone: printable(patch.phone) }),
        ...(patch.secondaryPhone === undefined
          ? {}
          : {
              secondaryPhone:
                patch.secondaryPhone === null ? null : printable(patch.secondaryPhone),
            }),
      },
    });
  });
  return getClinicIdentity(caller);
}

export async function getDoctorPrintIdentity(
  caller: CallerContext,
  doctorId: string,
): Promise<DoctorPrintIdentity | null> {
  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    const doctor = await tx.doctor.findFirst({
      where: { id: doctorId },
      select: {
        id: true,
        printedName: true,
        title: true,
        syndicateNumber: true,
        licenseNumber: true,
        signatureStorageKey: true,
        stampStorageKey: true,
      },
    });
    if (doctor === null) return null;
    return {
      doctorId: doctor.id,
      printedName: doctor.printedName,
      title: doctor.title,
      syndicateNumber: doctor.syndicateNumber,
      licenseNumber: doctor.licenseNumber,
      hasSignature: doctor.signatureStorageKey !== null,
      hasStamp: doctor.stampStorageKey !== null,
    };
  });
}

/** What the bytes actually are decides admission — never what the uploader declared. */
function admit(bytes: Buffer): IdentityResult<{ extension: string }> {
  if (bytes.length === 0) return { ok: false, refusal: { code: "EMPTY_FILE", params: {} } };
  if (bytes.length > MAX_BRANDING_BYTES) {
    return {
      ok: false,
      refusal: { code: "TOO_LARGE", params: { limit: MAX_BRANDING_BYTES, actual: bytes.length } },
    };
  }
  const sniffed = sniff(bytes);
  if (!sniffed.ok) {
    if (sniffed.reason === "HEIC") {
      return { ok: false, refusal: { code: "HEIC_NOT_CONVERTED", params: {} } };
    }
    return { ok: false, refusal: { code: "UNSUPPORTED_TYPE", params: {} } };
  }
  // A letterhead image is an image. A PDF passes the sniffer and is not one.
  if (sniffed.mimeType === "application/pdf") {
    return { ok: false, refusal: { code: "UNSUPPORTED_TYPE", params: {} } };
  }
  return { ok: true, value: { extension: sniffed.extension } };
}

/**
 * Store a branding image and point the row at it.
 *
 * The previous object is **left where it is** rather than overwritten or removed: `StorageProvider`
 * has no `delete()` by design, and a key is written fresh each time, so replacing a logo cannot
 * destroy the one a printed sheet was made with.
 */
export async function putBrandingImage(
  caller: CallerContext,
  storage: StorageProvider,
  target: { kind: BrandingKind; doctorId?: string },
  bytes: Buffer,
): Promise<IdentityResult<{ stored: true }>> {
  const admitted = admit(bytes);
  if (!admitted.ok) return admitted;

  const ownerId = target.kind === "logo" ? caller.tenantId : (target.doctorId ?? "");
  const key = brandingKeyFor({
    tenantId: caller.tenantId,
    kind: target.kind,
    ownerId,
    imageId: uuidv7(),
    extension: admitted.value.extension,
  });

  return withTenant(caller.tenantId, caller.actor, async (tx) => {
    if (target.kind === "logo") {
      await storage.put(key, bytes);
      await tx.tenant.update({ where: { id: caller.tenantId }, data: { logoStorageKey: key } });
      return { ok: true as const, value: { stored: true as const } };
    }

    // Scoped by the tenant extension, so another clinic's doctor id is simply absent.
    const doctor = await tx.doctor.findFirst({ where: { id: ownerId }, select: { id: true } });
    if (doctor === null) {
      return { ok: false as const, refusal: { code: "NOT_FOUND" as const, params: { resource: "doctor" as const } } };
    }

    await storage.put(key, bytes);
    await tx.doctor.update({
      where: { id: doctor.id },
      data: target.kind === "signature" ? { signatureStorageKey: key } : { stampStorageKey: key },
    });
    return { ok: true as const, value: { stored: true as const } };
  });
}

export interface BrandingImage {
  bytes: Buffer;
  mimeType: string;
}

/**
 * The bytes behind a branding key, or null when there are none.
 *
 * The key is re-validated on the way out even though this system wrote it: a database is a place
 * values arrive from a restore, a migration, or a future writer, and the thing this prevents is
 * reading an arbitrary file off the host. Same argument as `isSafeStorageKey`, separate validator.
 */
export async function readBrandingImage(
  caller: CallerContext,
  storage: StorageProvider,
  target: { kind: BrandingKind; doctorId?: string },
): Promise<BrandingImage | null> {
  const key = await withTenant(caller.tenantId, caller.actor, async (tx) => {
    if (target.kind === "logo") {
      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: caller.tenantId },
        select: { logoStorageKey: true },
      });
      return tenant.logoStorageKey;
    }
    const doctor = await tx.doctor.findFirst({
      where: { id: target.doctorId ?? "" },
      select: { signatureStorageKey: true, stampStorageKey: true },
    });
    if (doctor === null) return null;
    return target.kind === "signature" ? doctor.signatureStorageKey : doctor.stampStorageKey;
  });

  if (key === null || !isSafeBrandingKey(key)) return null;

  try {
    const bytes = await storage.get(key);
    const sniffed = sniff(bytes);
    return { bytes, mimeType: sniffed.ok ? sniffed.mimeType : "application/octet-stream" };
  } catch (error) {
    if (error instanceof ObjectNotFound) return null;
    throw error;
  }
}
