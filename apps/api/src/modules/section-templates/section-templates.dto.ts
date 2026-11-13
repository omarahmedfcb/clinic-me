// Release F2: a doctor's edit to their own copy. Shape is checked here; the default-field rule in section-fields.ts.
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateBy,
  ValidateNested,
  type ValidationArguments,
} from "class-validator";
import { SPECIALTY_CODES } from "../doctors/specialties.ts";
import { OWN_FIELD_TYPES, ownLabelIsLatin, type OwnFieldType } from "./section-fields.ts";

export class SectionFieldDto {
  @IsOptional() @IsString() @Matches(/^[a-z][a-z0-9_]{0,39}$/)
  key?: string;

  @IsOptional() @IsBoolean()
  hidden?: boolean;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(60)
  @ValidateBy(
    { name: "ownLabelIsLatin", validator: { validate: (value: unknown, args?: ValidationArguments) => ownLabelIsLatin(value, (args?.object as { key?: unknown } | undefined)?.key) } },
    { message: "an own field's label is Latin letters, digits and spaces", context: { refusal: "LABEL_NOT_LATIN" } },
  )
  label?: string;

  @IsOptional() @IsIn([...OWN_FIELD_TYPES])
  type?: OwnFieldType;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(12)
  unit?: string;

  @IsOptional() @IsArray() @ArrayMinSize(2) @ArrayMaxSize(12) @IsString({ each: true }) @MinLength(1, { each: true }) @MaxLength(40, { each: true })
  choices?: string[];

  @IsOptional() @IsNumber()
  min?: number;

  @IsOptional() @IsNumber()
  max?: number;
}

export class UpdateSectionTemplateDto {
  @IsArray() @ArrayMaxSize(60) @ValidateNested({ each: true }) @Type(() => SectionFieldDto)
  fields!: SectionFieldDto[];
}

export class CreateSectionTemplateDto {
  @IsIn([...SPECIALTY_CODES])
  code!: string;
}
