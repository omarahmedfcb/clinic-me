// CHARTS-DESIGN §4.4: a new dental chart opens as the patient's latest completed one, read under the Level 2 rule its draft
// was claimed with. The value stored is complete, so correcting one visit never reaches another.
import { validOdontogram } from "../section-templates/chart-components.ts";
import type { CopyField } from "../section-templates/section-fields.ts";
import type { SectionValue } from "../section-templates/section-values.ts";
import type { TransactionClient } from "../../prisma/with-tenant.ts";
import { visitScope, type VisitScopeCaller } from "./visit-scope.ts";

const isOdontogram = (field: CopyField): boolean => field.type === "chart" && field.component === "odontogram";

export async function prefilledValues(
  tx: TransactionClient,
  caller: VisitScopeCaller,
  patientId: string,
  visitId: string,
  code: string,
  snapshot: CopyField[],
): Promise<Record<string, SectionValue>> {
  const charts = snapshot.filter((field) => !field.hidden && isOdontogram(field));
  if (charts.length === 0) return {};
  const earlier = await tx.visitSpecialtySection.findMany({
    where: { code, visitId: { not: visitId }, visit: { patientId, status: "COMPLETED", ...visitScope(caller) } },
    orderBy: [{ visit: { completedAt: "desc" } }, { visit: { id: "desc" } }],
    select: { fieldsAsUsed: true, fieldValues: true },
  });
  const latest = earlier
    .map((section) => {
      const values = section.fieldValues as Record<string, unknown>;
      const field = (section.fieldsAsUsed as unknown as CopyField[]).find((candidate) => isOdontogram(candidate) && validOdontogram(values[candidate.key]));
      return field === undefined ? undefined : values[field.key];
    })
    .find((value) => value !== undefined);
  if (latest === undefined) return {};
  return Object.fromEntries(charts.map((field) => [field.key, latest as SectionValue]));
}
