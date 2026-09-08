// Request shapes for the profile entry, the prescription and the investigations. Q22, Q24, Q8.
// Clinical free text is never normalised or trimmed here — only emptiness is refused.

import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from "class-validator";

const FIELD_MAX = 20_000;
const LINE_MAX = 500;

const PROFILE_FIELDS = [
  "PAST_MEDICAL",
  "PAST_SURGICAL",
  "CHRONIC_CONDITIONS",
  "CHRONIC_MEDICATIONS",
  "FAMILY_HISTORY",
  "RISK_FACTORS",
] as const;

export class AddProfileEntryDto {
  @IsEnum(PROFILE_FIELDS) field!: (typeof PROFILE_FIELDS)[number];
  @IsString() @MinLength(1) @MaxLength(FIELD_MAX) content!: string;
}

export class PrescriptionItemDto {
  @IsString() @MinLength(1) @MaxLength(LINE_MAX) medicationName!: string;
  @IsString() @MaxLength(LINE_MAX) dose!: string;
  @IsString() @MaxLength(LINE_MAX) frequency!: string;
  @IsString() @MaxLength(LINE_MAX) duration!: string;
  @IsOptional() @IsString() @MaxLength(LINE_MAX) instructions?: string;
}

export class SavePrescriptionDto {
  @IsOptional() @IsString() @MaxLength(FIELD_MAX) notes?: string;

  /** A cap, not a policy: no consultation writes forty lines, and an unbounded list is a DoS. */
  @IsArray()
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => PrescriptionItemDto)
  items!: PrescriptionItemDto[];
}

export class InvestigationItemDto {
  @IsString() @MinLength(1) @MaxLength(LINE_MAX) name!: string;
  @IsOptional() @IsString() @MaxLength(LINE_MAX) notes?: string;
}

export class SaveInvestigationsDto {
  @IsOptional() @IsString() @MaxLength(FIELD_MAX) freeText?: string;

  @IsArray()
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => InvestigationItemDto)
  items!: InvestigationItemDto[];
}

export class MedicationQueryDto {
  @IsString() @MinLength(1) @MaxLength(LINE_MAX) q!: string;
}
