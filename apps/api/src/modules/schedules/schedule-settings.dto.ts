// SCHEDULE-DESIGN: a weekday's daily caps for one branch (empty = no cap), and the date a day off is declared for.
import { Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsUUID, Matches, Max, Min, ValidateIf, ValidateNested } from "class-validator";

const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/;

export class ReplaceDoctorServicesDto {
  @IsArray() @ArrayMaxSize(500) @IsUUID("all", { each: true })
  serviceIds!: string[];
}

export class ServiceCapDto {
  @IsUUID()
  serviceId!: string;

  @IsOptional() @ValidateIf((row: ServiceCapDto) => row.cap !== null) @IsInt() @Min(1) @Max(500)
  cap!: number | null;
}

export class ReplaceWeekdayCapsDto {
  @IsUUID()
  branchId!: string;

  @IsInt() @Min(0) @Max(6)
  weekday!: number;

  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => ServiceCapDto)
  caps!: ServiceCapDto[];
}

export class DayOffDto {
  @Matches(CALENDAR_DATE, { message: "date must be YYYY-MM-DD" })
  date!: string;

  /** Ruled 2026-11-26: the last day of leave, inclusive; absent means the one day. */
  @IsOptional()
  @Matches(CALENDAR_DATE, { message: "to must be YYYY-MM-DD" })
  to?: string;
}
