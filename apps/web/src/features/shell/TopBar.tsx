// DESIGN-SYSTEM.md v2 §2: the top bar: the menu button on small screens and the clinic switcher at the start, the branch picker
// beside it, the patient search in the middle, and the bell and language toggle at the end.
import { Menu } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { LanguageToggle } from "../auth/LanguageToggle.tsx";
import { useSession } from "../auth/session.tsx";
import { NotificationBell } from "../notifications/NotificationBell.tsx";
import { BranchPicker } from "./BranchPicker.tsx";
import { ClinicSwitcher } from "./ClinicSwitcher.tsx";
import { PatientSearch } from "./PatientSearch.tsx";

export function TopBar({ menuOpen, onMenu, navigate, clinicName, logoUrl, others, switching, onSwitch }: {
  menuOpen: boolean; onMenu: () => void; navigate: (path: string) => void; clinicName: string; logoUrl: string | null;
  others: ReadonlyArray<{ membershipId: string; tenantName: string }>; switching: boolean; onSwitch: (membershipId: string) => void;
}) {
  const { t } = useLocale();
  const { me } = useSession();
  return (
    <header className="flex items-center gap-3 border-b border-border bg-surface px-3 py-2.5 md:px-5">
      <div className="md:hidden">
        <Button variant="ghost" size="sm" aria-label={t("shell.menu.open")} aria-expanded={menuOpen} onClick={onMenu}>
          <Menu size={22} aria-hidden="true" />
        </Button>
      </div>
      <div className="flex min-w-0 items-center gap-3">
        <ClinicSwitcher clinicName={clinicName} logoUrl={logoUrl} others={others} switching={switching} onSwitch={onSwitch} />
        <div className="hidden md:block"><BranchPicker labelClass="hidden lg:inline" /></div>
      </div>
      <div className="hidden flex-1 justify-center sm:flex">
        <PatientSearch onNavigate={navigate} />
      </div>
      <div className="ms-auto flex items-center gap-2 sm:ms-0">
        {me.permissions["appointments.read"] !== "none" && <NotificationBell onNavigate={navigate} />}
        <div className="hidden md:block"><LanguageToggle inline /></div>
      </div>
    </header>
  );
}
