import { IsBoolean, IsOptional, IsString, IsUUID, MaxLength, MinLength } from "class-validator";
import { Transform } from "class-transformer";

/**
 * Boundary validation — `whitelist: true, forbidNonWhitelisted: true` (CLAUDE.md).
 *
 * **Note what is absent: there is no `fromDoctorId` and no `patientId`.** Both come from the
 * appointment named in the request, for the same reason `tenantId` comes only from the JWT — a
 * caller that could name the from-doctor could describe a handover that is not the one on the board.
 */
export class CreateTransferDto {
  @IsUUID()
  appointmentId!: string;

  @IsUUID()
  toDoctorId!: string;

  /** Why reception is asking. Optional: the reason a *rejection* needs is a different field. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class DecideTransferDto {
  /**
   * Required on reject and enforced in the service, not here: the rule is "required when
   * rejecting", which a per-field decorator cannot express without duplicating the verb. The DTO
   * bounds it; the service decides whether its absence is legal.
   */
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  decisionNote?: string;
}

export class ListTransfersQueryDto {
  /** Default true: every screen that shows transfers shows the ones still waiting for an answer. */
  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => value !== "false" && value !== false)
  openOnly?: boolean;
}
