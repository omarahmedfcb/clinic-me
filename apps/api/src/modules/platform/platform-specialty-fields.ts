// Release F6 (TEMPLATES-DESIGN §8): the fields doctors added per specialty, through platform_specialty_added_fields(). The
// function returns labels and counts only, a label once two doctors added it; nothing about a patient, visit, doctor or clinic.
import { withPlatformActor, type ActorContext } from "../../prisma/with-tenant.ts";

export interface AddedSpecialtyField {
  code: string;
  label: string;
  fieldType: string;
  doctors: number;
  clinics: number;
}

export async function listAddedSpecialtyFields(actor: ActorContext): Promise<AddedSpecialtyField[]> {
  return withPlatformActor(actor, (tx) =>
    tx.$queryRaw<AddedSpecialtyField[]>`
      SELECT code, label, field_type AS "fieldType", doctors, clinics FROM platform_specialty_added_fields()`,
  );
}
