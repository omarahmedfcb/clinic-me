// LOCAL-ARCHIVE-DESIGN §4, §12: what the page sends about a file it has written to the doctor's own folder, and the clinic's size.
// The bytes never arrive; a hash is 64 lowercase hex, a size a whole number of bytes up to 2^53, and every name is trimmed.
import { Transform, Type } from "class-transformer";
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from "class-validator";
import { MAX_ATTACHMENT_BYTES } from "../attachments/storage/storage.config.ts";

export const CATEGORIES = ["LAB", "IMAGING", "REPORT", "ID_DOCUMENT", "OTHER"] as const;
export const MIN_THRESHOLD_BYTES = 1024 * 1024;
const SHA256 = /^[0-9a-f]{64}$/;
const trimmed = ({ value }: { value: unknown }) => (typeof value === "string" ? value.trim() : value);

export class DeviceLabelDto {
  @Transform(trimmed) @IsString() @MinLength(1) @MaxLength(60) label!: string;
}

export class CreateEntryDto {
  @IsUUID() id!: string;
  @IsOptional() @IsUUID() visitId?: string;
  @IsIn(CATEGORIES) category!: (typeof CATEGORIES)[number];
  @Transform(trimmed) @IsString() @MinLength(1) @MaxLength(255) fileName!: string;
  @Transform(trimmed) @IsString() @MinLength(1) @MaxLength(255) folderName!: string;
  @Transform(trimmed) @IsString() @MinLength(1) @MaxLength(1024) path!: string;
  @IsString() @MaxLength(255) mimeType!: string;
  @IsInt() @Min(1) @Max(Number.MAX_SAFE_INTEGER) sizeBytes!: number;
  @IsString() @Matches(SHA256) sha256!: string;
}

export class SidecarDto {
  @IsUUID() id!: string;
  @IsString() @Matches(SHA256) sha256!: string;
}

export class ReconnectDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(5000) @ValidateNested({ each: true }) @Type(() => SidecarDto) entries!: SidecarDto[];
}

export class ThresholdDto {
  @IsInt() @Min(MIN_THRESHOLD_BYTES) @Max(MAX_ATTACHMENT_BYTES) thresholdBytes!: number;
}
