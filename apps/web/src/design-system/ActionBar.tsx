// DESIGN-SYSTEM.md v2 §4: a long form's sticky bottom bar: the primary action at the end, secondary actions beside it, and
// the autosave status as a live pill at the start. Built in stage one; the visit screen adopts it in a later stage.
import type { ReactNode } from "react";
import { cx } from "../lib/cx.ts";

export type SaveTone = "success" | "progress" | "danger";
const PILL: Record<SaveTone, string> = {
  success: "bg-success-soft text-success",
  progress: "bg-surface-sunken text-ink-muted",
  danger: "bg-danger-soft text-danger",
};

export function ActionBar({ primary, secondary, status }: { primary: ReactNode; secondary?: ReactNode; status?: { tone: SaveTone; label: string } }) {
  return (
    <div data-testid="action-bar"
      className="sticky bottom-0 z-20 mt-4 flex flex-wrap items-center gap-3 rounded-card bg-surface-raised px-4 py-3 shadow-card print:hidden">
      {status !== undefined && (
        <span role="status" className={cx("rounded-full px-3 py-1 text-xs font-semibold", PILL[status.tone])}>{status.label}</span>
      )}
      <span className="ms-auto flex flex-wrap items-center gap-2">
        {secondary}
        {primary}
      </span>
    </div>
  );
}
