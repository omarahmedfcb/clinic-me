// HOME-DESIGN (ruled 2026-11-15): the screen at "/", where the app lands and «اليوم» points. A greeting by name and time of day,
// "month view" for whoever may read appointments, then the role's own day; every number is read from an endpoint that serves it.
import { useMemo } from "react";
import { Button } from "../../design-system/Button.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { useSession } from "../auth/session.tsx";
import { DeskHome } from "./DeskHome.tsx";
import { DoctorHome } from "./DoctorHome.tsx";
import { greetingKey } from "./home-api.ts";
import { OwnerHome } from "./OwnerHome.tsx";

export function HomePage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { t } = useLocale();
  const { me, authFetch } = useSession();
  const now = useMemo(() => new Date(), []);
  const mayReadAppointments = (me.permissions["appointments.read"] ?? "none") !== "none";
  return (
    <div className="mx-auto grid max-w-4xl gap-6" data-testid="home">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold text-ink" data-testid="home-greeting">
          {t(greetingKey(now) as TranslationKey).replace("{name}", me.user.fullName)}
        </h1>
        {mayReadAppointments && (
          <Button variant="secondary" data-testid="home-open-month" onClick={() => onNavigate("/appointments")}>{t("home.openMonth")}</Button>
        )}
      </div>
      {me.role === "DOCTOR" ? <DoctorHome authFetch={authFetch} onNavigate={onNavigate} />
        : me.role === "OWNER" || me.role === "ADMIN" ? <OwnerHome authFetch={authFetch} onNavigate={onNavigate} now={now} />
        : <DeskHome authFetch={authFetch} onNavigate={onNavigate} now={now} />}
    </div>
  );
}
