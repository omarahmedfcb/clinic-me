import { IsBoolean, IsOptional, IsString, IsUUID, MaxLength, MinLength } from "class-validator";

export class CreateDoctorDto {
  @IsUUID()
  membershipId!: string;

  @IsString() @MinLength(1) @MaxLength(120)
  specialty!: string;

  @IsString() @MinLength(1) @MaxLength(60)
  licenseNumber!: string;

  @IsString() @MinLength(1) @MaxLength(40)
  title!: string;
}

/** Every field optional: PATCH. `isActive: false` is deactivation — there is no delete route. */
export class UpdateDoctorDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(120)
  specialty?: string;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(60)
  licenseNumber?: string;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(40)
  title?: string;

  @IsOptional() @IsBoolean()
  isActive?: boolean;
}
