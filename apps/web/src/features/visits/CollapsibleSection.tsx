// Every visit-screen section folds under a header row with its title and a chevron, remembered per doctor; inside a v2 card
// (DESIGN-SYSTEM.md v2 §5.1) a section named by the layout renders as the card's body, and the screen may open every fold by default.
import { createContext, useContext, useState, type ReactNode } from "react";
import { useLocale } from "../../i18n/locale-context.tsx";

/** The doctor whose choices are remembered; null remembers nothing (a screen outside a visit). */
export const SectionMemory = createContext<string | null>(null);

export interface SectionLayout { embedded: ReadonlySet<string>; headed?: ReadonlySet<string>; openByDefault: boolean }
export const SectionLayoutContext = createContext<SectionLayout | null>(null);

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

export function CollapsibleSection({ id, title, defaultOpen = false, required = false, unsaved = false, actions, children, testId, className = "" }: {
  id: string; title: ReactNode; defaultOpen?: boolean; required?: boolean; unsaved?: boolean; actions?: ReactNode; children: ReactNode; testId?: string; className?: string;
}) {
  const { t } = useLocale();
  const doctorId = useContext(SectionMemory);
  const layout = useContext(SectionLayoutContext);
  const [choice, setChoice] = useState<boolean | null>(() => readMemory(doctorId)[id] ?? null);
  const open = choice ?? (defaultOpen || layout?.openByDefault === true);
  const toggle = () => { writeMemory(doctorId, id, !open); setChoice(!open); };
  const header = `section-${id}`;
  const marks = (
    <>
      {required && <span className="text-xs text-danger" data-testid={`${header}-required`}>{t("sections.requiredMark")}</span>}
      {unsaved && <span className="text-xs text-warning" data-testid={`${header}-unsaved`}>{t("sections.unsavedMark")}</span>}
    </>
  );

  if (layout?.embedded.has(id) === true) {
    const headed = layout.headed?.has(id) === true;
    return (
      <section className={`grid gap-3 ${headed ? "border-t border-border pt-4 first:border-0 first:pt-0" : ""} ${className}`} data-testid={testId ?? header} data-section={id} data-open="true">
        {(headed || required || unsaved || actions !== undefined) && (
          <div className="flex flex-wrap items-center justify-end gap-2">
            {headed && <h4 className="me-auto text-sm font-bold text-ink">{title}</h4>}{marks}{actions}
          </div>
        )}
        {children}
      </section>
    );
  }

  return (
    <section className={`rounded-lg border border-border p-3 ${className}`} data-testid={testId ?? header} data-section={id} data-open={open ? "true" : "false"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className="flex flex-1 items-center gap-2 text-start" aria-expanded={open} data-testid={`${header}-toggle`} onClick={toggle}>
          <svg viewBox="0 0 12 12" aria-hidden="true" className={`h-3 w-3 shrink-0 text-ink-muted transition-transform ${open ? "rotate-90" : ""} rtl:-scale-x-100`}>
            <path d="M4 2l4 4-4 4" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="text-sm font-semibold text-ink">{title}</span>
          {marks}
        </button>
        {actions}
      </div>
      {open && <div className="mt-3 grid gap-3">{children}</div>}
    </section>
  );
}
