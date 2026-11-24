// ATTENDANCE-DESIGN v2: the shapes attendance accepts. Times are HH:MM in the clinic's day, a day is a calendar date, a month is YYYY-MM,
// money is integer minor units, a face descriptor is 128 numbers, and a photo is a base64 JPEG the service checks again.
import { Type } from "class-transformer";
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsLatitude, IsLongitude, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min,
  ValidateNested,
} from "class-validator";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

export class LocationDto {
  @IsIn(["POSITION", "REFUSED", "UNAVAILABLE"]) kind!: "POSITION" | "REFUSED" | "UNAVAILABLE";
  @IsOptional() @IsLatitude() latitude?: number;
  @IsOptional() @IsLongitude() longitude?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(100_000) accuracyM?: number;
}

export class FaceDto {
  @IsBoolean() found!: boolean;
  @IsOptional() @IsNumber() @Min(0) @Max(10) distance?: number | null;
}

export class PressDto {
  @IsIn(["IN", "OUT"]) direction!: "IN" | "OUT";
  @ValidateNested() @Type(() => LocationDto) location!: LocationDto;
  @IsIn(["GRANTED", "REFUSED"]) camera!: "GRANTED" | "REFUSED";
  @ValidateNested() @Type(() => FaceDto) face!: FaceDto;
  @IsOptional() @IsString() @MaxLength(82_000) @Matches(BASE64) selfie?: string | null;
}

export class EnrolDto {
  @IsString() @MaxLength(82_000) @Matches(BASE64) photo!: string;
  @IsArray() @ArrayMinSize(128) @ArrayMaxSize(128) @IsNumber({}, { each: true }) descriptor!: number[];
}

export class AskRequestDto {
  @IsIn(["LEAVE", "LATE"]) kind!: "LEAVE" | "LATE";
  @Matches(DAY) clinicDate!: string;
  @IsOptional() @Matches(TIME) expectedTime?: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class TimesheetQueryDto {
  @IsUUID() branchId!: string;
  @Matches(MONTH) month!: string;
}

export class CreateStaffDto {
  @IsUUID() branchId!: string;
  @IsString() @Matches(/\S/) @MaxLength(120) fullName!: string;
  @IsString() @MaxLength(40) whatsapp!: string;
  @Matches(TIME) shiftStart!: string;
  @Matches(TIME) shiftEnd!: string;
  @IsInt() @Min(0) @Max(6) restWeekday!: number;
}

export class UpdateStaffDto {
  @IsOptional() @IsString() @Matches(/\S/) @MaxLength(120) fullName?: string;
  @IsOptional() @IsString() @MaxLength(40) whatsapp?: string;
  @IsOptional() @Matches(TIME) shiftStart?: string;
  @IsOptional() @Matches(TIME) shiftEnd?: string;
  @IsOptional() @IsInt() @Min(0) @Max(6) restWeekday?: number;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class PointDto {
  @IsOptional() @IsLatitude() latitude?: number | null;
  @IsOptional() @IsLongitude() longitude?: number | null;
  @IsInt() @Min(25) @Max(5000) radiusM!: number;
  @IsIn([5, 6]) weekDays!: 5 | 6;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(2) @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true }) closedWeekdays!: number[];
}

export class MarkDto {
  @IsUUID() branchId!: string;
  @Matches(DAY) clinicDate!: string;
  @IsIn(["STATE", "HOLIDAY", "CHECK_IN_SET", "CHECK_OUT_SET", "WITHDRAW"]) kind!: "STATE" | "HOLIDAY" | "CHECK_IN_SET" | "CHECK_OUT_SET" | "WITHDRAW";
  @IsOptional() @IsUUID() staffMemberId?: string;
  @IsOptional() @IsIn(["PRESENT", "ABSENT", "LATE", "REST", "HOLIDAY", "LEAVE"]) state?: "PRESENT" | "ABSENT" | "LATE" | "REST" | "HOLIDAY" | "LEAVE";
  @IsOptional() @IsString() at?: string;
  @IsOptional() @IsUUID() sessionId?: string;
  @IsOptional() @IsUUID() withdrawsMarkId?: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class AdminSessionDto {
  @IsUUID() staffMemberId!: string;
  @Matches(DAY) clinicDate!: string;
  @Matches(TIME) checkIn!: string;
  @IsOptional() @Matches(TIME) checkOut?: string;
}

export class DecideDto {
  @IsIn(["APPROVED", "REJECTED"]) decision!: "APPROVED" | "REJECTED";
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class RequestsQueryDto {
  @IsOptional() @IsIn(["pending", "all"]) show?: "pending" | "all";
}

export class SalaryQueryDto {
  @IsUUID() staffMemberId!: string;
  @Matches(MONTH) month!: string;
  @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000_000) salaryMinor!: number;
  @Type(() => Number) @IsNumber() @Min(0.01) @Max(10) multiplier!: number;
}

export class PaySalaryDto {
  @IsUUID() staffMemberId!: string;
  @Matches(MONTH) month!: string;
  @IsInt() @Min(0) @Max(1_000_000_000) salaryMinor!: number;
  @IsNumber() @Min(0.01) @Max(10) multiplier!: number;
  @IsInt() @Min(1) @Max(1_000_000_000) paidMinor!: number;
}

export class VoidSalaryDto {
  @IsString() @Matches(/\S/) @MaxLength(300) reason!: string;
}

export class RevocationDto {
  @IsBoolean() revoked!: boolean;
}
