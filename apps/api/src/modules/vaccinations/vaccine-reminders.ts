// CHARTS-DESIGN §5.5 (V): a VACCINE_DUE intent 7 days before a row's next-dose date, at 10:00 in the clinic's zone, one per patient,
// dose and date. It names a patient, not an appointment; until WHATSAPP_VACCINE_DUE_TEMPLATE names an approved template it waits.
import { uuidv7 } from "uuidv7";
import type { Prisma } from "../../generated/prisma/client.ts";
import { injected } from "../../prisma/injected.ts";
import type { TransactionClient } from "../../prisma/with-tenant.ts";
import { addDays, resolveBoundary } from "../appointments/domain/zoned-time.ts";
import { nextInSeries, SCHEDULE } from "./schedule.ts";

export const WAITING_FOR_TEMPLATE = "TEMPLATE_NOT_CONFIGURED";
export const REMIND_DAYS_BEFORE = 7;

export function vaccineTemplateName(env: NodeJS.ProcessEnv = process.env): string | null {
  const name = env["WHATSAPP_VACCINE_DUE_TEMPLATE"]?.trim();
  return name === undefined || name === "" ? null : name;
}

const keyPrefix = (patientId: string, doseKey: string) => `vaccine:${patientId}:${doseKey}:`;

export async function scheduleVaccineReminder(
  tx: TransactionClient,
  input: { patientId: string; doseKey: string; nextDoseOn: string | null; timeZone: string },
): Promise<void> {
  const key = input.nextDoseOn === null ? null : `${keyPrefix(input.patientId, input.doseKey)}${input.nextDoseOn}`;
  await tx.outboundMessageIntent.updateMany({
    where: { kind: "VACCINE_DUE", patientId: input.patientId, status: "PENDING", dedupeKey: { startsWith: keyPrefix(input.patientId, input.doseKey), ...(key === null ? {} : { not: key }) } },
    data: { status: "SKIPPED", skippedReason: "SUPERSEDED" },
  });
  if (input.nextDoseOn === null || key === null) return;
  await tx.outboundMessageIntent.createMany({
    data: [injected<Prisma.OutboundMessageIntentCreateManyInput>({
      id: uuidv7(), kind: "VACCINE_DUE", patientId: input.patientId, dedupeKey: key,
      nextAttemptAt: resolveBoundary(addDays(input.nextDoseOn, -REMIND_DAYS_BEFORE), 10 * 60, input.timeZone, "start"),
      expiresAt: resolveBoundary(addDays(input.nextDoseOn, 1), 0, input.timeZone, "start"),
    })],
    skipDuplicates: true,
  });
}

export interface LoadedVaccineReminder {
  patient: { id: string; fullNameAr: string; phoneE164: string };
  vaccineNameAr: string;
  dueOn: string;
  skip: string | null;
}

/** What the worker needs to send, and whether the reminder is still true: the row still names this date, the dose is not yet given. */
export async function loadVaccineReminder(tx: TransactionClient, intent: { patientId: string | null; dedupeKey: string }): Promise<LoadedVaccineReminder | null> {
  const [, patientId, doseKey, dueOn] = intent.dedupeKey.split(":");
  if (intent.patientId === null || patientId !== intent.patientId || doseKey === undefined || dueOn === undefined) return null;
  const patient = await tx.patient.findFirst({ where: { id: patientId }, select: { id: true, fullNameAr: true, phoneE164: true } });
  if (patient === null) return null;
  const latest = await tx.vaccinationEntry.findFirst({ where: { patientId, doseKey }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
  const code = doseKey.startsWith("opt:") ? doseKey.split(":")[1] ?? "" : doseKey;
  const next = nextInSeries(SCHEDULE, code);
  const nextGiven = next === null ? null : await tx.vaccinationEntry.findFirst({
    where: { patientId, doseKey: { in: [next.code, `opt:${next.code}`] } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { given: true },
  });
  const stillTrue = latest !== null && latest.nextDoseOn?.toISOString().slice(0, 10) === dueOn;
  return {
    patient,
    vaccineNameAr: next === null ? latest?.vaccineName ?? "" : `${next.nameAr} (${next.abbr})`,
    dueOn,
    skip: !stillTrue ? "SUPERSEDED" : nextGiven?.given === true ? "ALREADY_GIVEN" : null,
  };
}
