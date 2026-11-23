// The capabilities that write into a branch. Under a read-only selection (a suspended branch, Q9 ruled 2026-11-01) /auth/me
// reports them as none, so no screen offers the write; the empty write set refuses it regardless.
export const BRANCH_WRITE_CAPABILITIES = [
  "appointments.write",
  "appointments.completeVisit",
  "appointments.overrideSlotConflict",
  "appointments.queueActions",
  "payments.record",
  "payments.adjust",
  "visits.write",
  "prescriptions.write",
  "doctorSchedules.manage",
  "expenses.record",
] as const;

export function withoutBranchWrites<T extends Record<string, string>>(permissions: T): T {
  const read = { ...permissions };
  for (const capability of BRANCH_WRITE_CAPABILITIES) if (capability in read) (read as Record<string, string>)[capability] = "none";
  return read;
}
