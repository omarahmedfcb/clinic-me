// From #204 (Omar): the two subscription facts clinic-facing code may ask, kept apart from the expiry machinery so the sign-in
// controller imports only a question. Both go through definer functions narrowed to the person asking.
import { prisma } from "../../prisma/client.ts";

/** The last paid day of the clinic this ADMIN or OWNER membership belongs to, or null (any other role, or no date). */
export async function subscriptionEndForAdmin(userId: string, membershipId: string): Promise<string | null> {
  const rows = await prisma.$queryRaw<{ renewal_on: Date | null }[]>`SELECT subscription_end_for_admin(${userId}::uuid, ${membershipId}::uuid) AS renewal_on`;
  const value = rows[0]?.renewal_on ?? null;
  return value === null ? null : value.toISOString().slice(0, 10);
}

/** Whether a person whose password just verified belongs to a clinic its expiry suspended. */
export async function hasExpiredSubscription(userId: string): Promise<boolean> {
  const rows = await prisma.$queryRaw<{ expired: boolean }[]>`SELECT user_has_expired_subscription(${userId}::uuid) AS expired`;
  return rows[0]?.expired === true;
}
