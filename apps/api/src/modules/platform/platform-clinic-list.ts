// G1b: the view-only clinic list: one row per clinic with what it is filtered on, and the count after filtering. Read through
// definer functions, `tenants` (D22) and the vendor's own file: the operator binds no tenant.
import { withPlatformActor, type ActorContext } from "../../prisma/with-tenant.ts";
import { matches, subscriptionState, type ClinicFacts, type ClinicListQuery, type SubscriptionState } from "./clinic-list-filter.ts";
import { packageFor, type CommercialPackage } from "./commercial-package.ts";

export interface ClinicListRow {
  tenantId: string;
  name: string;
  status: string;
  subscription: { state: SubscriptionState; startsOn: string | null; endsOn: string | null };
  size: { package: CommercialPackage; maxDoctors: number; activeDoctors: number };
  lastActivity: Date | null;
  whatsappEnabled: boolean;
  whatsappConnected: boolean;
  /** VACCINE_DUE reminders held because no approved template is configured (CHARTS-DESIGN §5.5); a count, never a patient. */
  vaccineRemindersWaiting: number;
  activeBranches: number;
  specialties: string[];
  city: string | null;
  accountOwner: { userId: string; fullName: string } | null;
}

interface FactsRow {
  tenant_id: string;
  active_doctors: number;
  active_branches: number;
  whatsapp_connected: boolean;
  specialties: string[];
}

const day = (value: Date | null): string | null => (value === null ? null : value.toISOString().slice(0, 10));

async function loadFacts(actor: ActorContext): Promise<ClinicFacts[]> {
  return withPlatformActor(actor, async (tx) => {
    const [tenants, facts, counts, files, waiting] = await Promise.all([
      tx.tenant.findMany({ select: { id: true, name: true, nameEn: true, status: true, timezone: true, whatsappEnabled: true, maxDoctors: true } }),
      tx.$queryRaw<FactsRow[]>`SELECT * FROM platform_clinic_list_facts()`,
      tx.$queryRaw<{ tenant_id: string; last_activity: Date | null }[]>`SELECT tenant_id, last_activity FROM platform_clinic_counts()`,
      tx.platformClinicFile.findMany({
        select: { tenantId: true, subscriptionStartsOn: true, renewalOn: true, city: true, salesOwnerUserId: true, salesOwner: { select: { fullName: true } } },
      }),
      tx.$queryRaw<{ tenant_id: string; waiting: number }[]>`SELECT tenant_id, waiting FROM platform_vaccine_reminders_waiting()`,
    ]);
    const waitingOf = new Map(waiting.map((row) => [row.tenant_id, Number(row.waiting)]));
    const factOf = new Map(facts.map((row) => [row.tenant_id, row]));
    const activityOf = new Map(counts.map((row) => [row.tenant_id, row.last_activity]));
    const fileOf = new Map(files.map((file) => [file.tenantId, file]));
    return tenants.map((tenant) => {
      const fact = factOf.get(tenant.id);
      const file = fileOf.get(tenant.id);
      return {
        tenantId: tenant.id,
        name: tenant.name,
        nameEn: tenant.nameEn,
        status: tenant.status,
        timezone: tenant.timezone,
        subscriptionStartsOn: day(file?.subscriptionStartsOn ?? null),
        renewalOn: day(file?.renewalOn ?? null),
        whatsappEnabled: tenant.whatsappEnabled,
        whatsappConnected: fact?.whatsapp_connected ?? false,
        vaccineRemindersWaiting: waitingOf.get(tenant.id) ?? 0,
        activeBranches: fact?.active_branches ?? 0,
        activeDoctors: fact?.active_doctors ?? 0,
        maxDoctors: tenant.maxDoctors,
        specialties: fact?.specialties ?? [],
        city: file?.city ?? null,
        accountOwnerUserId: file?.salesOwnerUserId ?? null,
        accountOwnerName: file?.salesOwner?.fullName ?? null,
        lastActivity: activityOf.get(tenant.id) ?? null,
      };
    });
  });
}

export async function listClinicFiles(actor: ActorContext, query: ClinicListQuery, now: Date = new Date()): Promise<{ count: number; clinics: ClinicListRow[] }> {
  const clinics = (await loadFacts(actor))
    .filter((clinic) => matches(clinic, query, now))
    .sort((a, b) => a.name.localeCompare(b.name, "ar"))
    .map((clinic) => ({
      tenantId: clinic.tenantId,
      name: clinic.name,
      status: clinic.status,
      subscription: { state: subscriptionState(clinic.subscriptionStartsOn, clinic.renewalOn, now, clinic.timezone), startsOn: clinic.subscriptionStartsOn, endsOn: clinic.renewalOn },
      size: { package: packageFor(clinic.maxDoctors), maxDoctors: clinic.maxDoctors, activeDoctors: clinic.activeDoctors },
      lastActivity: clinic.lastActivity,
      whatsappEnabled: clinic.whatsappEnabled,
      whatsappConnected: clinic.whatsappConnected,
      vaccineRemindersWaiting: clinic.vaccineRemindersWaiting,
      activeBranches: clinic.activeBranches,
      specialties: clinic.specialties,
      city: clinic.city,
      accountOwner: clinic.accountOwnerUserId === null ? null : { userId: clinic.accountOwnerUserId, fullName: clinic.accountOwnerName ?? "" },
    }));
  return { count: clinics.length, clinics };
}
