// G1b: the operator's clinic list, filtered and counted. Pure: the loader hands it facts, the clock comes in as a parameter.
// Subscription states follow subscription-dates.ts; "ending" is the 14-day notice window of #254.
import { daysLeft, SUBSCRIPTION_NOTICE_DAYS, subscriptionPhase } from "./subscription-dates.ts";

export const SUBSCRIPTION_STATES = ["RUNNING", "ENDING", "ENDED", "NONE", "NOT_STARTED"] as const;
export type SubscriptionState = (typeof SUBSCRIPTION_STATES)[number];
export const WHATSAPP_FILTERS = ["ENABLED", "CONNECTED"] as const;
export const BRANCH_FILTERS = ["SINGLE", "MULTI"] as const;

export interface ClinicFacts {
  tenantId: string;
  name: string;
  nameEn: string | null;
  status: string;
  timezone: string;
  subscriptionStartsOn: string | null;
  renewalOn: string | null;
  whatsappEnabled: boolean;
  whatsappConnected: boolean;
  vaccineRemindersWaiting: number;
  activeBranches: number;
  activeDoctors: number;
  maxDoctors: number;
  specialties: string[];
  city: string | null;
  accountOwnerUserId: string | null;
  accountOwnerName: string | null;
  lastActivity: Date | null;
}

export interface ClinicListQuery {
  q?: string;
  status?: string;
  subscription?: SubscriptionState;
  whatsapp?: (typeof WHATSAPP_FILTERS)[number];
  branches?: (typeof BRANCH_FILTERS)[number];
  specialty?: string;
  city?: string;
  accountOwner?: string;
}

export function subscriptionState(startsOn: string | null, endsOn: string | null, now: Date, timeZone: string): SubscriptionState {
  const phase = subscriptionPhase(startsOn, endsOn, now, timeZone);
  if (phase !== "RUNNING" || endsOn === null) return phase;
  return daysLeft(endsOn, now, timeZone) <= SUBSCRIPTION_NOTICE_DAYS ? "ENDING" : "RUNNING";
}

const folded = (text: string): string => text.trim().toLocaleLowerCase("en");

/** Every filter given must hold; an absent one holds for all. */
export function matches(clinic: ClinicFacts, query: ClinicListQuery, now: Date): boolean {
  const q = query.q === undefined ? "" : folded(query.q);
  if (q !== "" && !folded(clinic.name).includes(q) && !folded(clinic.nameEn ?? "").includes(q)) return false;
  if (query.status !== undefined && clinic.status !== query.status) return false;
  if (query.subscription !== undefined && subscriptionState(clinic.subscriptionStartsOn, clinic.renewalOn, now, clinic.timezone) !== query.subscription) return false;
  if (query.whatsapp === "ENABLED" && !clinic.whatsappEnabled) return false;
  if (query.whatsapp === "CONNECTED" && !clinic.whatsappConnected) return false;
  if (query.branches === "SINGLE" && clinic.activeBranches > 1) return false;
  if (query.branches === "MULTI" && clinic.activeBranches <= 1) return false;
  if (query.specialty !== undefined && !clinic.specialties.includes(query.specialty)) return false;
  if (query.city !== undefined && folded(clinic.city ?? "") !== folded(query.city)) return false;
  if (query.accountOwner !== undefined && clinic.accountOwnerUserId !== query.accountOwner) return false;
  return true;
}
