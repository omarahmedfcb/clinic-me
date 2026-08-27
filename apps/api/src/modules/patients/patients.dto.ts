import { Type } from "class-transformer";
import { IsEmail, IsIn, IsInt, IsISO8601, IsOptional, IsString, Max, MaxLength, Min, MinLength } from "class-validator";

/**
 * Request shapes for the patients endpoints.
 *
 * The global pipe runs `whitelist: true, forbidNonWhitelisted: true`, so anything not declared here
 * is a 400 rather than a silently dropped field — which matters most for `tenantId`, which a caller
 * must never supply and `TenantGuard` logs as a security event if they try.
 *
 * These types exist for the HTTP boundary only. The service takes its own input type, because the
 * AI tool layer calls it without ever constructing a DTO (ARCHITECTURE.md §12).
 */

const NAME_MAX = 200;

export class SearchPatientsDto {
  /**
   * The search text: a name in either script, or a phone number in any notation.
   *
   * No minimum beyond one character. A receptionist typing two letters and getting nothing back
   * would conclude the patient is not registered and create a duplicate — the exact failure D19
   * exists to prevent — so short queries are answered, and trigram similarity decides relevance.
   */
  @IsString()
  @MinLength(1)
  @MaxLength(NAME_MAX)
  q!: string;

  /** Capped so one request cannot ask for the whole table. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

export class CreatePatientDto {
  @IsString()
  @MinLength(1)
  @MaxLength(NAME_MAX)
  fullNameAr!: string;

  @IsOptional()
  @IsString()
  @MaxLength(NAME_MAX)
  fullNameEn?: string;

  /**
   * E.164. Normalising a typed number to this shape is the caller's job at the edge — the same
   * `normalisePhone` the login screen uses — because the tenant's country is the hint and this DTO
   * has no tenant.
   */
  @IsString()
  @MinLength(5)
  @MaxLength(20)
  phoneE164!: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  secondaryPhone?: string;

  @IsOptional()
  @IsIn(["MALE", "FEMALE"])
  gender?: string;

  /**
   * Date only, no time. Nullable in the schema by founder instruction (21 Aug 2026): a walk-in
   * registration will not have a date of birth, and a required field means staff invent one.
   */
  @IsOptional()
  @IsISO8601()
  dateOfBirth?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  nationalId?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @IsIn(["SELF", "CHILD", "SPOUSE", "PARENT", "SIBLING", "OTHER"])
  relationshipToContact!: "SELF" | "CHILD" | "SPOUSE" | "PARENT" | "SIBLING" | "OTHER";
}
