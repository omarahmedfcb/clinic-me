// LOCAL-ARCHIVE-DESIGN §12: one computer of Dr Hisham's that is not the reviewer's browser, holding a CT scan and an MRI study as zip
// for the patient of his latest completed visit, so every browser lists them in the attachments with «على جهاز: <label>».
import { createHash } from "node:crypto";
import { uuidv7 } from "uuidv7";
import { injected } from "../../src/prisma/injected.ts";
import { type ActorContext, withTenant } from "../../src/prisma/with-tenant.ts";

const hex = (text: string) => createHash("sha256").update(text).digest("hex");

export async function seedArchive(staff: { tenantId: string; userIdByKey: Map<string, string> }, actor: ActorContext, reference: Date): Promise<{ devices: number; entries: number; patientId: string | null }> {
  const userId = staff.userIdByKey.get("doctor-hisham");
  if (userId === undefined) return { devices: 0, entries: 0, patientId: null };
  return withTenant(staff.tenantId, actor, async (tx) => {
    const membership = await tx.membership.findFirstOrThrow({ where: { userId, role: "DOCTOR" }, select: { id: true, doctor: { select: { id: true } } } });
    const visit = await tx.visit.findFirst({ where: { doctorId: membership.doctor!.id, status: "COMPLETED" }, orderBy: [{ completedAt: "desc" }, { id: "desc" }], select: { id: true, patientId: true } });
    if (visit === null) return { devices: 0, entries: 0, patientId: null };
    const deviceId = uuidv7();
    await tx.archiveDevice.create({ data: injected({ id: deviceId, keyHash: hex("seed: Dr Hisham's exam-room computer"), label: "كمبيوتر غرفة الكشف 1",
      createdByMembershipId: membership.id, createdAt: reference, lastSeenAt: reference, retiredAt: null }) });
    const day = reference.toISOString().slice(0, 10);
    const files = [
      { fileName: "ct-chest.pdf", mimeType: "application/pdf", sizeBytes: 48_234_496 },
      { fileName: "mri-lumbar-spine.zip", mimeType: "application/zip", sizeBytes: 312_475_648 },
    ];
    for (const file of files) {
      const id = uuidv7();
      const folderName = `${day} ${id.slice(0, 8)}`;
      await tx.archiveEntry.create({ data: injected({ id, patientId: visit.patientId, visitId: visit.id, membershipId: membership.id, uploadedByUserId: userId, deviceId,
        category: "IMAGING", ...file, sizeBytes: BigInt(file.sizeBytes), folderName, path: `NOMED Archive/Nile Clinic/${folderName}/${file.fileName}`,
        sha256: hex(`seed file ${file.fileName}`), createdAt: reference, removedAt: null, removedByUserId: null }) });
    }
    return { devices: 1, entries: files.length, patientId: visit.patientId };
  });
}
