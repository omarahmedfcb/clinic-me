// What a sheet prints for the branch (Q3, ruled 2026-11-01): a single-branch clinic prints its own fields, so this is null;
// a multi-branch clinic prints the selected branch's address, phones and hours under the clinic's legal identity.
import { branchContext } from "../../common/branch-context.ts";
import { ALL_BRANCHES } from "../../common/branch-scope.ts";
import type { TransactionClient } from "../../prisma/with-tenant.ts";

export interface PrintedBranch {
  name: string;
  nameEn: string | null;
  address: string;
  addressEn: string | null;
  phone: string;
  secondaryPhone: string | null;
  printedWorkingHours: string | null;
}

export async function printedBranch(tx: TransactionClient): Promise<PrintedBranch | null> {
  const context = branchContext.tryGet();
  if (context === undefined || !context.isMultiBranch || context.selected === ALL_BRANCHES) return null;
  return tx.branch.findFirst({
    where: { id: context.selected },
    select: { name: true, nameEn: true, address: true, addressEn: true, phone: true, secondaryPhone: true, printedWorkingHours: true },
  });
}
