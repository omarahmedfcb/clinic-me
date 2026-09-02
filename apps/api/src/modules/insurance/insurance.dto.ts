import { IsIn, IsISO8601, IsOptional, IsString, MaxLength, MinLength } from "class-validator";

/**
 * Request shapes for the insurance endpoints. `whitelist: true, forbidNonWhitelisted: true`
 * (CLAUDE.md), so anything not declared here is a 400 rather than a silently dropped field.
 *
 * **Note what is absent: no coverage percentage, no ceiling, no co-payment, and no claim.** The
 * schema has no columns for them and that is deliberate — a percentage invites a service to
 * multiply by it and store the result, which is the derived-money drift D7 exists to prevent, and
 * the payer split belongs with `payments`. Claims are Phase 5, ruled: this screen shows the policy,
 * not the claim.
 */

const RELATIONSHIPS = ["SELF", "CHILD", "SPOUSE", "PARENT", "SIBLING", "OTHER"] as const;

export class RecordCoverageDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  insurerName!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  policyNumber!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  policyholderName!: string;

  /** `YYYY-MM-DD`. A calendar date, not an instant — a policy runs from a date to a date. */
  @IsISO8601()
  validFrom!: string;

  /**
   * `null` is meaningful and is not the same as omitting it: several Egyptian corporate schemes
   * renew silently and the desk is never told an end date. NULL means open-ended, and must read as
   * neither "expired" nor "unknown".
   */
  @IsOptional()
  @IsISO8601()
  validTo?: string | null;

  @IsIn(RELATIONSHIPS)
  relationshipToPolicyholder!: (typeof RELATIONSHIPS)[number];
}

/** Every field optional — a PATCH, so a screen editing one field need not resend the rest. */
export class UpdatePolicyDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  insurerName?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  policyNumber?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  policyholderName?: string;

  @IsOptional()
  @IsISO8601()
  validFrom?: string;

  @IsOptional()
  @IsISO8601()
  validTo?: string | null;
}
