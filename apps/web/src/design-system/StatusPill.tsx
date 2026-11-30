// DESIGN-SYSTEM.md v2 §4: a status as a pill, the existing status colours (display.tsx, ruled 2026-08-29) with a small icon
// before the label; the label still carries the meaning, the icon only helps the eye find it.
import { CalendarClock, CheckCheck, CircleCheck, CircleMinus, CirclePause, CircleX, Clock, LogIn, Stethoscope, type LucideIcon } from "lucide-react";
import type { AppointmentStatus } from "../domain/appointment-status.ts";
import { useLocale } from "../i18n/locale-context.tsx";
import { cx } from "../lib/cx.ts";
import { STATUS_TONES, STRUCK_THROUGH } from "./display.tsx";

const ICONS: Record<AppointmentStatus, LucideIcon> = {
  BOOKED: CalendarClock, CONFIRMED: CircleCheck, ARRIVED: LogIn, WAITING: Clock, IN_CONSULTATION: Stethoscope,
  PAUSED: CirclePause, COMPLETED: CheckCheck, CANCELLED: CircleX, NO_SHOW: CircleMinus,
};

export function StatusPill({ status }: { status: AppointmentStatus }) {
  const { t } = useLocale();
  const Icon = ICONS[status];
  return (
    <span data-testid="status-pill" data-status={status}
      className={cx("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap", STATUS_TONES[status],
        STRUCK_THROUGH.has(status) && "line-through decoration-from-font")}>
      <Icon size={13} strokeWidth={2} aria-hidden="true" className="shrink-0" />
      {t(`appointment.status.${status}`)}
    </span>
  );
}
