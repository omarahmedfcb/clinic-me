// DESIGN-SYSTEM.md v2 §2: the clinic switcher at the top bar's start: the clinic's mark and name, and a chevron when the person
// belongs to another clinic, opening the list of clinics (ruled 2026-09-09: clinics, not memberships).
import { useEffect, useRef, useState } from "react";
import { Building2, ChevronDown } from "lucide-react";
import { useLocale } from "../../i18n/locale-context.tsx";
import { cx } from "../../lib/cx.ts";
import { ClinicBadge } from "./ClinicBadge.tsx";

export function ClinicSwitcher({ clinicName, logoUrl, others, switching, onSwitch }: {
  clinicName: string; logoUrl: string | null; others: ReadonlyArray<{ membershipId: string; tenantName: string }>; switching: boolean; onSwitch: (membershipId: string) => void;
}) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent): void => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, [open]);

  return (
    <div className="relative flex min-w-0 items-center gap-1 rounded-xl border border-border bg-surface px-2.5 py-1.5" ref={root}>
      <ClinicBadge clinicName={clinicName} logoUrl={logoUrl} />
      {others.length > 0 && (
        <button type="button" data-testid="clinic-switcher-toggle" aria-haspopup="menu" aria-expanded={open} aria-label={t("shell.switchClinic")} disabled={switching}
          onClick={() => setOpen((value) => !value)} className="rounded-lg p-1 text-ink-muted hover:bg-primary-soft hover:text-primary disabled:opacity-50">
          <ChevronDown size={18} aria-hidden="true" className={cx("transition-transform", open && "rotate-180")} />
        </button>
      )}
      {open && (
        <div role="menu" aria-label={t("shell.switchClinic")} className="motion-fold absolute start-0 top-full z-40 mt-1 min-w-full rounded-card border border-border bg-surface-raised p-1.5 shadow-card">
          {others.map((membership) => (
            <button key={membership.membershipId} type="button" role="menuitem" onClick={() => { setOpen(false); onSwitch(membership.membershipId); }}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-sm text-ink hover:bg-primary-soft hover:text-primary">
              <Building2 size={16} aria-hidden="true" className="shrink-0" /><span className="truncate">{membership.tenantName}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
