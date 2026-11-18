// The letterhead a patient's link prints under: the clinic, the visit's doctor, and the logo, signature and stamp, read when the link is
// opened. Shared by the visit papers' link and the sent sheet's link (CHARTS-DESIGN §17.1), so both print the same header.
import { withTenant, type ActorContext } from "../../prisma/with-tenant.ts";
import type { CallerContext } from "../appointments/appointments.service.ts";
import type { StorageProvider } from "../attachments/storage/storage-provider.ts";
import { readBrandingImage } from "../clinic-identity/clinic-identity.service.ts";
import type { PublicVisitDocuments } from "./visit-documents.service.ts";

export type PrintIdentity = Pick<PublicVisitDocuments, "clinic" | "doctor" | "images" | "currency"> & { timezone: string };

const dataUri = (image: { bytes: Buffer; mimeType: string } | null): string | null =>
  image === null ? null : `data:${image.mimeType};base64,${image.bytes.toString("base64")}`;

export async function loadPrintIdentity(tenantId: string, actor: ActorContext, doctorId: string, storage: StorageProvider): Promise<PrintIdentity> {
  const caller: CallerContext & { membershipId: string } = { tenantId, actor, role: "AI_AGENT", membershipId: "" };
  const { tenant, doctor } = await withTenant(tenantId, actor, async (tx) => ({
    tenant: await tx.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: {
        name: true, address: true, phone: true, secondaryPhone: true, taxRegistrationNumber: true, commercialRegisterNumber: true,
        email: true, whatsappPhone: true, printedWorkingHours: true, tagline: true, nameEn: true, addressEn: true,
        logoStorageKey: true, currency: true, timezone: true,
      },
    }),
    doctor: await tx.doctor.findUniqueOrThrow({
      where: { id: doctorId },
      select: {
        id: true, printedName: true, printedNameEn: true, profileLinesAr: true, profileLinesEn: true, title: true, syndicateNumber: true,
        licenseNumber: true, signatureStorageKey: true, stampStorageKey: true, membership: { select: { user: { select: { fullName: true } } } },
      },
    }),
  }));

  const [logo, signature, stamp] = await Promise.all([
    tenant.logoStorageKey === null ? null : readBrandingImage(caller, storage, { kind: "logo" }),
    doctor.signatureStorageKey === null ? null : readBrandingImage(caller, storage, { kind: "signature", doctorId: doctor.id }),
    doctor.stampStorageKey === null ? null : readBrandingImage(caller, storage, { kind: "stamp", doctorId: doctor.id }),
  ]);

  return {
    currency: tenant.currency,
    timezone: tenant.timezone,
    clinic: {
      name: tenant.name, address: tenant.address, phone: tenant.phone, secondaryPhone: tenant.secondaryPhone,
      taxRegistrationNumber: tenant.taxRegistrationNumber, commercialRegisterNumber: tenant.commercialRegisterNumber, email: tenant.email,
      whatsappPhone: tenant.whatsappPhone, printedWorkingHours: tenant.printedWorkingHours, tagline: tenant.tagline, nameEn: tenant.nameEn,
      addressEn: tenant.addressEn, hasLogo: logo !== null,
    },
    doctor: {
      doctorId: doctor.id, printedName: doctor.printedName ?? doctor.membership.user.fullName, printedNameEn: doctor.printedNameEn,
      profileLinesAr: doctor.profileLinesAr, profileLinesEn: doctor.profileLinesEn, title: doctor.title, syndicateNumber: doctor.syndicateNumber,
      licenseNumber: doctor.licenseNumber, hasSignature: signature !== null, hasStamp: stamp !== null,
    },
    images: { logo: dataUri(logo), signature: dataUri(signature), stamp: dataUri(stamp) },
  };
}
