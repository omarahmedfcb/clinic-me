// The top bar's identity: the clinic's own mark and its name as the page's heading (ruled 2026-09-15: never the NOMED mark).
// Presentational; the person moved to the sidebar's user block in v2 (DESIGN-SYSTEM.md v2 §2).
import { clinicInitials } from "./clinic-initials.ts";

export function ClinicBadge({ clinicName, logoUrl }: { clinicName: string; logoUrl: string | null }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5" data-testid="clinic-badge">
      {logoUrl === null ? (
        <span aria-hidden="true" data-testid="clinic-initials"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-white">
          {clinicInitials(clinicName)}
        </span>
      ) : (
        <img src={logoUrl} alt="" aria-hidden="true" data-testid="clinic-logo" title={clinicName}
          className="h-9 w-9 shrink-0 rounded-full border border-border bg-surface object-contain p-0.5" />
      )}
      <h1 className="truncate font-heading text-base font-bold text-ink sm:text-lg" data-testid="clinic-name">{clinicName}</h1>
    </div>
  );
}
