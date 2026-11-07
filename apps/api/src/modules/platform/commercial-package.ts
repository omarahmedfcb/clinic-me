// G1a: PRICING.md §1's three packages, decided by the clinic's allowed doctor count and by nothing else.
export type CommercialPackage = 1 | 2 | 3;

export function packageFor(allowedDoctors: number): CommercialPackage {
  if (allowedDoctors <= 3) return 1;
  return allowedDoctors <= 8 ? 2 : 3;
}
