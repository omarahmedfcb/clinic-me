// DESIGN-SYSTEM.md v2 §4: tabs over panels that all stay mounted, so a panel's unsaved input and its pending saves survive a switch;
// a panel not shown carries `hidden`, and the arrow keys move along the tabs in reading direction (the WAI-ARIA tabs pattern).
import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cx } from "../lib/cx.ts";

export interface TabItem { id: string; label: string; icon?: LucideIcon; testId?: string; content: ReactNode }

export function Tabs({ items, testId, compact = false }: { items: TabItem[]; testId?: string; compact?: boolean }) {
  const [chosen, setActive] = useState(items[0]?.id ?? "");
  const active = items.some((item) => item.id === chosen) ? chosen : (items[0]?.id ?? "");
  const base = useId();
  const tabId = (id: string) => `${base}-${id}-tab`;
  const panelId = (id: string) => `${base}-${id}-panel`;

  function onKey(event: KeyboardEvent<HTMLButtonElement>, index: number): void {
    const rtl = event.currentTarget.closest("[dir]")?.getAttribute("dir") === "rtl";
    const step = event.key === "ArrowLeft" ? (rtl ? 1 : -1) : event.key === "ArrowRight" ? (rtl ? -1 : 1) : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = items[(index + step + items.length) % items.length];
    if (next === undefined) return;
    setActive(next.id);
    document.getElementById(tabId(next.id))?.focus();
  }

  return (
    <div data-testid={testId} className="min-w-0">
      <div role="tablist" className={cx("flex overflow-x-auto border-b border-border", compact ? "gap-1" : "gap-1 px-2")}>
        {items.map((item, index) => {
          const selected = item.id === active;
          const Icon = item.icon;
          return (
            <button key={item.id} type="button" role="tab" id={tabId(item.id)} aria-selected={selected} aria-controls={panelId(item.id)} tabIndex={selected ? 0 : -1}
              onClick={() => setActive(item.id)} onKeyDown={(event) => onKey(event, index)}
              className={cx("flex shrink-0 grow items-center justify-center gap-1.5 border-b-2 px-2 py-2.5 text-sm whitespace-nowrap transition-colors",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                selected ? "border-primary font-bold text-primary" : "border-transparent text-ink-muted hover:text-ink")}>
              {Icon !== undefined && <Icon size={18} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />}
              {item.label}
            </button>
          );
        })}
      </div>
      {items.map((item) => (
        <div key={item.id} role="tabpanel" id={panelId(item.id)} aria-labelledby={tabId(item.id)} hidden={item.id !== active} data-testid={item.testId}
          className={cx("min-w-0", compact ? "pt-3" : "px-card-x py-card-y")}>
          {item.content}
        </div>
      ))}
    </div>
  );
}
