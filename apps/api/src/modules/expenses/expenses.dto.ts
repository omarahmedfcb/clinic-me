// EXPENSES-DESIGN: the shapes the ledger accepts. Money is integer minor units, a date is a clinic calendar date, and a void says why.
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from "class-validator";
import type { ExpenseSource } from "../../generated/prisma/client.ts";
import { EXPENSE_SOURCES } from "./expenses.service.ts";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class ExpensePeriodDto {
  @Matches(DAY)
  from!: string;

  @Matches(DAY)
  to!: string;

  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @IsIn(EXPENSE_SOURCES)
  source?: ExpenseSource;
}

export class ProfitAndLossPeriodDto {
  @Matches(DAY)
  from!: string;

  @Matches(DAY)
  to!: string;
}

export class RecordExpenseDto {
  @IsUUID()
  categoryId!: string;

  @IsInt()
  @Min(1)
  @Max(1_000_000_000)
  amountMinor!: number;

  @Matches(DAY)
  expenseDate!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @IsOptional()
  @IsUUID()
  officeFileId?: string;
}

export class VoidExpenseDto {
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  reason!: string;
}

export class AddCategoryDto {
  @IsString()
  @Matches(/\S/)
  @MaxLength(60)
  nameAr!: string;
}

export class CategoryActiveDto {
  @IsBoolean()
  isActive!: boolean;
}
