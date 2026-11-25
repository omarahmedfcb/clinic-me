// INVENTORY-DESIGN: the shapes inventory accepts. Quantities are whole units of the item's own unit, money is integer minor units, a day
// is a calendar date and a month is YYYY-MM; a barcode is the text a keyboard-wedge scanner types.
import { Type } from "class-transformer";
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateBy, ValidateIf, ValidateNested } from "class-validator";

const IsEmptyWhenNewItem = () => ValidateBy({ name: "isEmptyWhenNewItem", validator: { validate: (_value, args) => (args?.object as InvoiceLineDto).newItem === undefined } });
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-\d{2}$/;

export class CreateItemDto {
  @IsString() @Matches(/\S/) @MaxLength(120) name!: string;
  @IsString() @Matches(/\S/) @MaxLength(30) unit!: string;
  @IsOptional() @IsString() @MaxLength(80) brand?: string | null;
  @IsOptional() @IsString() @MaxLength(64) barcode?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000) reorderLevel?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(3650) expiryWarningDays?: number;
}

export class UpdateItemDto {
  @IsOptional() @IsString() @Matches(/\S/) @MaxLength(120) name?: string;
  @IsOptional() @IsString() @Matches(/\S/) @MaxLength(30) unit?: string;
  @IsOptional() @IsString() @MaxLength(80) brand?: string | null;
  @IsOptional() @IsString() @MaxLength(64) barcode?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000) reorderLevel?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(3650) expiryWarningDays?: number;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class InlineItemDto {
  @IsString() @Matches(/\S/) @MaxLength(120) name!: string;
  @IsString() @Matches(/\S/) @MaxLength(30) unit!: string;
  @IsOptional() @IsString() @MaxLength(80) brand?: string | null;
  @IsOptional() @IsString() @MaxLength(64) barcode?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000) reorderLevel?: number | null;
}

export class InvoiceLineDto {
  @ValidateIf((line: InvoiceLineDto) => line.newItem === undefined || line.itemId !== undefined) @IsUUID() @IsEmptyWhenNewItem() itemId?: string;
  @IsOptional() @ValidateNested() @Type(() => InlineItemDto) newItem?: InlineItemDto;
  @IsInt() @Min(1) @Max(1_000_000) quantity!: number;
  @IsInt() @Min(0) @Max(100_000_000) unitPriceMinor!: number;
  @IsOptional() @Matches(DAY) expiryDate?: string | null;
}

export class CreateInvoiceDto {
  @IsUUID() branchId!: string;
  @IsString() @Matches(/\S/) @MaxLength(120) supplierName!: string;
  @IsString() @Matches(/\S/) @MaxLength(60) supplierInvoiceNumber!: string;
  @Matches(DAY) purchasedOn!: string;
  @IsOptional() @IsUUID() officeFileId?: string | null;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => InvoiceLineDto) lines!: InvoiceLineDto[];
}

export class VoidInvoiceDto {
  @IsString() @Matches(/\S/) @MaxLength(300) reason!: string;
}

export class InvoiceQueryDto {
  @Matches(MONTH) month!: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsString() @MaxLength(120) supplier?: string;
}

export class SupplierQueryDto {
  @IsOptional() @IsString() @MaxLength(120) q?: string;
}

export class AdjustmentDto {
  @IsUUID() itemId!: string;
  @IsUUID() branchId!: string;
  @IsInt() @Min(-1_000_000) @Max(1_000_000) quantity!: number;
  @IsString() @Matches(/\S/) @MaxLength(300) reason!: string;
  @IsOptional() @IsUUID() batchId?: string | null;
  @IsOptional() @Matches(DAY) newBatchExpiry?: string | null;
}

export class ReportQueryDto {
  @IsOptional() @IsUUID() branchId?: string;
}

export class MovementQueryDto {
  @Matches(MONTH) month!: string;
  @IsOptional() @IsUUID() branchId?: string;
}

export class ConsumableLineDto {
  @IsUUID() itemId!: string;
  @IsInt() @Min(1) @Max(10_000) quantity!: number;
}

export class ConsumablesDto {
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => ConsumableLineDto) lines!: ConsumableLineDto[];
}

export class GrantDto {
  @IsBoolean() granted!: boolean;
}
