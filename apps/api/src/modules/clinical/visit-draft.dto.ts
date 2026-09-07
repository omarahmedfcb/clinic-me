// Request shape for a draft autosave. Clinical free text is never normalised or trimmed here.
// `expectedRevision` is required, not optional: an absent value would silently mean last-write-wins.

import { Type } from "class-transformer";
import { IsInt, IsOptional, IsString, MaxLength, Min } from "class-validator";

const FIELD_MAX = 20_000;

export class SaveVisitDraftDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  expectedRevision!: number;

  @IsOptional() @IsString() @MaxLength(FIELD_MAX) complaint?: string;
  @IsOptional() @IsString() @MaxLength(FIELD_MAX) medicalHistory?: string;
  @IsOptional() @IsString() @MaxLength(FIELD_MAX) examination?: string;
  @IsOptional() @IsString() @MaxLength(FIELD_MAX) diagnosis?: string;
  @IsOptional() @IsString() @MaxLength(FIELD_MAX) treatmentPlan?: string;
  @IsOptional() @IsString() @MaxLength(FIELD_MAX) doctorNotes?: string;
}
