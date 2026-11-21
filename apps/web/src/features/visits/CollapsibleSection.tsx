// Ruled 2026-11-21: every visit-screen section folds under a header row with its title and a chevron. On first open a section with
// content is open and an empty one folded; the doctor's choice is remembered per doctor in localStorage, and a header still shows its marks.
import { createContext, useContext, useState, type ReactNode } from "react";
import { useLocale } from "../../i18n/locale-context.tsx";

/** The doctor whose choices are remembered; null remembers nothing (a screen outside a visit). */
export const SectionMemory = createContext<string | null>(null);

export const memoryKey = (doctorId: string) => `visit-sections-open:${doctorId}`;

function readMemory(doctorId: string | null): Record<string, boolean> {
  if (doctorId === null) return {};
  try {
    const raw = window.localStorage.getItem(memoryKey(doctorId));
    const parsed = raw === null ? null : (JSON.parse(raw) as unknown);
    return parsed !== null && typeof parsed === "object" ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function writeMemory(doctorId: string | null, id: string, open: boolean): void {
  if (doctorId === null) return;
  try {
    window.localStorage.setItem(memoryKey(doctorId), JSON.stringify({ ...readMemory(doctorId), [id]: open }));
  } catch {
    // Private windows and blocked storage: the section still folds, it is only not remembered.
  }
}

export function CollapsibleSection({ id, title, hasContent, required = false, unsaved = false, actions, children, testId, className = "" }: {
  id: string; title: ReactNode; hasContent: boolean; required?: boolean; unsaved?: boolean; actions?: ReactNode; children: ReactNode; testId?: string; className?: string;
}) {
  const { t } = useLocale();
  const doctorId = useContext(SectionMemory);
  // No remembered choice: follow the content, which a section may only learn after its first read.
  const [choice, setChoice] = useState<boolean | null>(() => readMemory(doctorId)[id] ?? null);
  const open = choice ?? hasContent;
  const toggle = () => { writeMemory(doctorId, id, !open); setChoice(!open); };
  const header = `section-${id}`;

  return (
    <section className={`rounded-lg border border-border p-3 ${className}`} data-testid={testId ?? header} data-open={open ? "true" : "false"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className="flex flex-1 items-center gap-2 text-start" aria-expanded={open} data-testid={`${header}-toggle`} onClick={toggle}>
          <svg viewBox="0 0 12 12" aria-hidden="true" className={`h-3 w-3 shrink-0 text-ink-muted transition-transform ${open ? "rotate-90" : ""} rtl:-scale-x-100`}>
            <path d="M4 2l4 4-4 4" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="text-sm font-semibold text-ink">{title}</span>
          {required && <span className="text-xs text-danger" data-testid={`${header}-required`}>{t("sections.requiredMark")}</span>}
          {unsaved && <span className="text-xs text-warning" data-testid={`${header}-unsaved`}>{t("sections.unsavedMark")}</span>}
        </button>
        {actions}
      </div>
      {open && <div className="mt-3 grid gap-3">{children}</div>}
    </section>
  );
}
