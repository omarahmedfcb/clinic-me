// Release D: whether a membership practises (an active doctor record), asked fresh on every request and never read from a token.
// The client is imported on first use, so the guard's unit spec, which never reaches this, has no database in its import graph.
export async function practisingDoctorId(userId: string, membershipId: string): Promise<string | null> {
  const { prisma } = await import("../prisma/client.ts");
  const rows = await prisma.$queryRaw<{ id: string | null }[]>`SELECT membership_practising_doctor(${userId}::uuid, ${membershipId}::uuid) AS id`;
  return rows[0]?.id ?? null;
}
