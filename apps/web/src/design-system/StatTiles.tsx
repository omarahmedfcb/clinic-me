// DESIGN-SYSTEM.md v2 §4: stat tiles in two forms. `StatStrip` is one card split into cells (the doctor's and admin's form);
// `Tile` is a separate soft-tinted tile (the reception's alerts). A failed read says so, never zero; tone is tokens only.
import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { useLocale } from "../i18n/locale-context.tsx";
import { cx } from "../lib/cx.ts";
import { rise, useCountUp } from "./motion.ts";

export type Tone = "plain" | "success" | "info" | "danger" | "warning" | "primary";

const TONE: Record<Tone, { frame: string; value: string; circle: string }> = {
  plain: { frame: "border-transparent bg-surface", value: "text-ink", circle: "bg-primary-soft text-primary" },
  success: { frame: "border-success/20 bg-success-soft", value: "text-success", circle: "bg-success-soft text-success" },
  info: { frame: "border-info/20 bg-info-soft", value: "text-info", circle: "bg-info-soft text-info" },
  danger: { frame: "border-danger/20 bg-danger-soft", value: "text-danger", circle: "bg-danger-soft text-danger" },
  warning: { frame: "border-amber/30 bg-amber-soft", value: "text-amber-ink", circle: "bg-amber-soft text-amber-ink" },
  primary: { frame: "border-primary/20 bg-primary-soft", value: "text-primary", circle: "bg-primary-soft text-primary" },
};

export const alertTone = (count: number | null, tone: "danger" | "warning"): Tone => ((count ?? 0) > 0 ? tone : "plain");

function Figure({ value }: { value: ReactNode | null }) {
  const { t } = useLocale();
  const counted = useCountUp(typeof value === "number" ? value : null);
  if (value === null) return <span className="text-sm font-normal text-ink-muted">{t("home.couldNotLoad")}</span>;
  return <>{typeof value === "number" ? counted : value}</>;
}

function IconCircle({ icon: Icon, tone, testId, size }: { icon: LucideIcon; tone: Tone; testId: string; size: "md" | "lg" }) {
  return (
    <span data-testid={`${testId}-icon`} aria-hidden="true"
      className={cx("flex shrink-0 items-center justify-center rounded-full", size === "lg" ? "size-14" : "size-11", TONE[tone].circle)}>
      <Icon size={size === "lg" ? 26 : 22} strokeWidth={1.75} />
    </span>
  );
}

function Pressable({ onOpen, className, testId, tone, children }: { onOpen?: () => void; className: string; testId: string; tone: Tone; children: ReactNode }) {
  return onOpen === undefined
    ? <div className={className} data-testid={testId} data-tone={tone}>{children}</div>
    : <button type="button" className={cx(className, "hover:bg-primary-soft/40")} data-testid={testId} data-tone={tone} onClick={onOpen}>{children}</button>;
}

export function Tile({ label, value, onOpen, testId, tone = "plain", icon, order = 0 }: {
  label: string; value: ReactNode | null; onOpen?: () => void; testId: string; tone?: Tone; icon?: LucideIcon; order?: number;
}) {
  const shown: Tone = value === null ? "plain" : tone;
  const motion = rise(order);
  return (
    <div className={motion.className} style={motion.style}>
      <Pressable onOpen={onOpen} testId={testId} tone={shown}
        className={cx("flex h-full w-full items-center gap-3 rounded-card border px-tile-x py-tile-y text-start shadow-card", TONE[shown].frame)}>
        <span className="min-w-0 flex-1">
          <span className="block text-sm text-ink-muted">{label}</span>
          <span className={cx("numeric block text-xl font-bold", TONE[shown].value)} data-testid={`${testId}-value`}><Figure value={value} /></span>
        </span>
        {icon !== undefined && <IconCircle icon={icon} tone={tone} testId={testId} size="md" />}
      </Pressable>
    </div>
  );
}

export function Tiles({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{children}</div>;
}

/** `stackOnMobile`: one cell per row on a phone, for figures too wide (money) to share it. */
export function StatStrip({ children, testId, order = 0, stackOnMobile = false }: {
  children: ReactNode; testId: string; order?: number; stackOnMobile?: boolean;
}) {
  const motion = rise(order);
  return (
    <div data-testid={testId} style={motion.style}
      className={cx("grid grid-cols-2 overflow-hidden rounded-card bg-surface-raised shadow-card sm:auto-cols-fr sm:grid-flow-col sm:grid-cols-none",
        stackOnMobile && "max-sm:grid-cols-1 max-sm:[&>*+*]:border-s-0 max-sm:[&>*+*]:border-t", motion.className)}>
      {Children.toArray(children).filter(isValidElement).map((cell, index) =>
        cloneElement(cell as ReactElement<{ first?: boolean }>, { first: index === 0 }))}
    </div>
  );
}

export function StatCell({ label, value, icon, tone = "plain", onOpen, testId, first = false }: {
  label: string; value: ReactNode | null; icon: LucideIcon; tone?: Tone; onOpen?: () => void; testId: string; first?: boolean;
}) {
  return (
    <Pressable onOpen={onOpen} testId={testId} tone={value === null ? "plain" : tone}
      className={cx("flex items-center gap-4 px-5 py-5 text-start", !first && "border-s border-border")}>
      <IconCircle icon={icon} tone={tone} testId={testId} size="lg" />
      <span className="min-w-0">
        <span className="block text-sm text-ink-muted">{label}</span>
        <span className="numeric block font-heading text-3xl font-bold text-ink" data-testid={`${testId}-value`}><Figure value={value} /></span>
      </span>
    </Pressable>
  );
}
