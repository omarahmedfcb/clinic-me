// Ruled 2026-11-19: a practising owner books, reschedules, cancels and confirms only their own doctor record's appointments
// (appointments.write at own level, from the record); another doctor's answers as missing, as their check-in does.
import { pinnedToOwnDoctor } from "../../common/permissions.ts";
import type { MembershipRole } from "../../generated/prisma/enums.ts";
import type { TransactionClient } from "../../prisma/with-tenant.ts";
import { doctorIdForMembership } from "../clinical/clinical.access.ts";
import type { CallerContext } from "./appointments.service.ts";

export async function outsideOwnBooking(tx: TransactionClient, caller: CallerContext, doctorId: string): Promise<boolean> {
  if (!pinnedToOwnDoctor(caller.role as MembershipRole, "appointments.write")) return false;
  return (await doctorIdForMembership(tx, caller.membershipId)) !== doctorId;
}
