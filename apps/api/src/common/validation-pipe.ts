// A DTO rejection that names the field, added 2026-09-15 after a mistyped short name reached the
// operator as "a system error occurred". Additive: `message` stays, so no existing screen changes.

import { BadRequestException, Logger, ValidationPipe } from "@nestjs/common";
import type { ValidationError } from "class-validator";
import { FIELD_NAMES, REFUSAL_CODES, type FieldName, type RefusalCode } from "./refusals.ts";

/** The first field the validator complained about, or null if it named none the registry knows. */
export function firstInvalidField(errors: readonly ValidationError[]): FieldName | null {
  for (const error of errors) {
    if ((FIELD_NAMES as readonly string[]).includes(error.property)) return error.property as FieldName;
    const nested = firstInvalidField(error.children ?? []);
    if (nested !== null) return nested;
  }
  return null;
}

/** A rule declared with `context: { refusal }` answers with that code rather than the generic INVALID_FIELD. */
export function firstRuleRefusal(errors: readonly ValidationError[]): RefusalCode | null {
  for (const error of errors) {
    for (const context of Object.values(error.contexts ?? {})) {
      const code = (context as { refusal?: unknown } | undefined)?.refusal;
      if (typeof code === "string" && (REFUSAL_CODES as readonly string[]).includes(code)) return code as RefusalCode;
    }
    const nested = firstRuleRefusal(error.children ?? []);
    if (nested !== null) return nested;
  }
  return null;
}

const logger = new Logger("ValidationPipe");

/**
 * "property: rule, rule" for every rejected property, nested ones dotted. **Never the value**: what
 * a request carried can be a patient's name, phone or national ID, and a log line is the wrong place
 * for it. The rule names (`isEmail`, `matches`, `whitelistValidation`) are enough to tell which
 * field failed and why.
 */
export function describeValidationErrors(errors: readonly ValidationError[], parent = ""): string[] {
  return errors.flatMap((error) => {
    const path = parent === "" ? error.property : `${parent}.${error.property}`;
    const own = Object.keys(error.constraints ?? {});
    const here = own.length === 0 ? [] : [`${path}: ${own.join(", ")}`];
    return [...here, ...describeValidationErrors(error.children ?? [], path)];
  });
}

/**
 * The application's one `ValidationPipe`.
 *
 * Nest's default rejection is `{ message: [...], error: "Bad Request", statusCode: 400 }` — English
 * prose and no `code`. The platform console maps a body with no `code` to `INTERNAL` and renders its
 * generic apology, so "the short name may not contain a space" arrived as "a system error occurred.
 * Nothing was changed. Tell your system administrator": the server blamed for a typing mistake, with
 * nothing for the operator to correct.
 *
 * **`code` and `params` are added; `message` is kept.** Three screens built before the refusal-code
 * ruling still read `body.message` for validation failures (`doctors-api.ts`, `patients-api.ts`,
 * `schedules-api.ts`), and dropping it would have turned their error text into `undefined` — a
 * second silent regression while fixing the first. Those screens can migrate to the code later; this
 * change does not force it.
 *
 * A field the registry does not list falls back to a bare `INVALID_FIELD`, whose sentence says a
 * field was rejected without naming one. Still a refusal somebody can act on, and never the
 * system-error apology.
 */
export const refusingValidationPipe = (): ValidationPipe =>
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    // Without this, every numeric or boolean field arriving as a string from a query parameter
    // needs its own @Type decorator, and the one that is forgotten fails at the database instead.
    transformOptions: { enableImplicitConversion: true },
    exceptionFactory: (errors: ValidationError[]) => {
      // Until now a rejected request left nothing behind on the server, so "the form says check the
      // fields" could not be traced to a field.
      logger.warn(`Request rejected by validation -- ${describeValidationErrors(errors).join("; ")}`);
      const field = firstInvalidField(errors);
      return new BadRequestException({
        code: firstRuleRefusal(errors) ?? "INVALID_FIELD",
        params: field === null ? {} : { field },
        message: errors.flatMap((error) => Object.values(error.constraints ?? {})),
        error: "Bad Request",
        statusCode: 400,
      });
    },
  });
