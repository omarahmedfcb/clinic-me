// The specialty records' refusals on the wire: an unknown patient or row is 404, a record outside the caller's specialties 403, and the
// rest (a range, a reason) 422. One mapping for the pregnancy, eye and vaccination controllers.
import { ForbiddenException, NotFoundException, UnprocessableEntityException } from "@nestjs/common";
import { refusal, type RefusalCode, type RefusalParams } from "../../common/refusals.ts";

export function recordError(code: string, params: RefusalParams): Error {
  const body = refusal(code as RefusalCode, params);
  if (code === "NOT_FOUND") return new NotFoundException(body);
  if (code === "RECORD_NOT_YOUR_SPECIALTY" || code === "DIET_TEMPLATE_NOT_YOURS") return new ForbiddenException(body);
  return new UnprocessableEntityException(body);
}
