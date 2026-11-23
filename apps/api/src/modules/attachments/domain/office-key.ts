// Storage keys for the office's own files: an expense's bill (EXPENSES-DESIGN), later a purchase invoice. A fifth shape with a fifth
// validator, for the reason photo-key.ts gives; tenant first, so one clinic's bills stay its own subtree, never a patient's file.
import { ACCEPTED } from "./sniff.ts";

const EXTENSIONS = [...new Set(Object.values(ACCEPTED))];

export function officeKeyFor(input: { tenantId: string; fileId: string; extension: string }): string {
  return `${input.tenantId}/office/${input.fileId}.${input.extension}`;
}

const SAFE_OFFICE_KEY = new RegExp(`^[0-9a-f-]{36}/office/[0-9a-f-]{36}\\.(?:${EXTENSIONS.join("|")})$`);

export function isSafeOfficeKey(key: string): boolean {
  return SAFE_OFFICE_KEY.test(key);
}
