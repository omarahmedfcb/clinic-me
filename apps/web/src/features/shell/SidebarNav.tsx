// HOME-DESIGN §7 (ruled 2026-11-21): for a practising owner or admin the admin-only sections fold into «إدارة العيادة», closed
// at first and remembered per user in localStorage; the current section is never hidden by a closed group.
import { ChevronDown, CircleHelp, Settings2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocale } from "../../i18n/locale-context.tsx";
import { cx } from "../../lib/cx.ts";
import { BUILD_VERSION } from "../auth/BuildStamp.tsx";
import { NavIcon, NAV_ICON_SIZE, NAV_ICON_STROKE } from "./nav-icons.tsx";
import { adminGroupMemoryKey, foldedGroupOrder, type visibleNavItems } from "./navigation.ts";

const isPlainLeftClick = (event: React.MouseEvent): boolean =>
  !(event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0);

function readGroupOpen(userId: string | null): boolean | null {
  if (userId === null) return null;
  try {
    const raw = window.localStorage.getItem(adminGroupMemoryKey(userId));
    return raw === "true" ? true : raw === "false" ? false : null;
  } catch {
    return null;
  }
}

function writeGroupOpen(userId: string | null, open: boolean): void {
  if (userId === null) return;
  try {
    window.localStorage.setItem(adminGroupMemoryKey(userId), String(open));
  } catch {
    // Blocked storage: the group still folds, it is only not remembered.
  }
}

export function SidebarNav({
  items,
  currentKey,
  onNavigate,
  className,
  foldAdmin = false,
  userId = null,
  counts = {},
}: {
  items: ReturnType<typeof visibleNavItems>;
  currentKey: string | null;
  onNavigate: (path: string) => void;
  className?: string;
  foldAdmin?: boolean;
  userId?: string | null;
  counts?: Readonly<Record<string, number>>;
}) {
  const { t } = useLocale();
  const top = foldAdmin ? items.filter((item) => item.group !== "admin") : items;
  const grouped = foldAdmin ? foldedGroupOrder(items.filter((item) => item.group === "admin")) : [];
  const currentInGroup = grouped.some((item) => item.key === currentKey);
  const [choice, setChoice] = useState<boolean>(() => readGroupOpen(userId) ?? false);
  // The current section is never hidden: a closed group opens around it without changing the remembered choice.
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => setDismissed(false), [currentKey]);
  const shown = choice || (currentInGroup && !dismissed);
  const toggle = (): void => {
    const next = !shown;
    writeGroupOpen(userId, next);
    setChoice(next);
    setDismissed(!next);
  };

  return (
    <nav aria-label={t("shell.nav.sectionLabel")} className={className}>
      <NavList items={top} currentKey={currentKey} onNavigate={onNavigate} counts={counts} />
      {grouped.length > 0 && (
        <div className="mt-3 border-t border-border pt-3" data-testid="nav-admin-group" data-open={shown ? "true" : "false"}>
          <button
            type="button"
            aria-expanded={shown}
            aria-controls="nav-admin-group-items"
            data-testid="nav-admin-group-toggle"
            data-current={currentInGroup ? "true" : "false"}
            onClick={toggle}
            className={cx(
              "flex w-full items-center gap-2.5 rounded-e-lg border-s-[3px] px-3 py-2.5 text-start text-sm font-semibold",
              currentInGroup && !shown
                ? "border-primary bg-primary-soft text-primary"
                : "border-transparent text-ink-muted hover:bg-primary-soft/60 hover:text-primary",
            )}
          >
            <Settings2 size={NAV_ICON_SIZE} strokeWidth={NAV_ICON_STROKE} aria-hidden="true" className="shrink-0" data-testid="nav-admin-group-icon" />
            <span className="flex-1">{t("shell.nav.adminGroup")}</span>
            <ChevronDown size={16} strokeWidth={NAV_ICON_STROKE} aria-hidden="true" className={cx("shrink-0 transition-transform", shown && "rotate-180")} />
          </button>
          {shown && <div className="motion-fold mt-1 ps-2"><NavList id="nav-admin-group-items" items={grouped} currentKey={currentKey} onNavigate={onNavigate} separated counts={counts} /></div>}
        </div>
      )}
    </nav>
  );
}

function NavList({ items, currentKey, onNavigate, id, separated = false, counts = {} }: {
  items: ReturnType<typeof visibleNavItems>;
  currentKey: string | null;
  onNavigate: (path: string) => void;
  id?: string;
  separated?: boolean;
  counts?: Readonly<Record<string, number>>;
}) {
  const { t } = useLocale();
  return (
      <ul id={id} className="flex flex-col gap-1">
        {items.flatMap((item, index) => [
          ...(separated && item.section !== undefined && item.section !== items[index - 1]?.section
            ? [<li key={`separator-${item.section}`} role="separator" aria-hidden="true" data-testid="nav-admin-separator" className="mx-3 my-2 border-t border-border/70" />]
            : []),
          <li key={item.key}>
            {item.path === undefined ? (
              <span
                aria-disabled="true"
                className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-ink-subtle cursor-default select-none"
              >
                <NavIcon navKey={item.key} />
                <span className="flex-1">{t(item.key)}</span>
                <span className="rounded bg-surface-sunken px-1.5 py-0.5 text-[10px] text-ink-muted">
                  {t("shell.nav.comingSoon")}
                </span>
              </span>
            ) : (
              <a
                href={item.path}
                aria-current={currentKey === item.key ? "page" : undefined}
                onClick={(event) => {
                  if (!isPlainLeftClick(event)) return;
                  event.preventDefault();
                  onNavigate(item.path as string);
                }}
                className={cx(
                  "flex items-center gap-2.5 rounded-e-lg border-s-[3px] px-3 py-2.5 text-sm",
                  currentKey === item.key
                    ? "border-primary bg-primary-soft font-bold text-primary"
                    : "border-transparent text-ink-muted hover:bg-primary-soft/60 hover:text-primary",
                )}
              >
                <NavIcon navKey={item.key} />
                <span className="flex-1">{t(item.key)}</span>
                {(counts[item.key] ?? 0) > 0 && (
                  <span data-testid={`nav-count-${item.key}`} aria-label={t("shell.queueCount").replace("{n}", String(counts[item.key]))}
                    className="numeric flex h-6 min-w-6 items-center justify-center rounded-full bg-amber-soft px-1.5 text-xs font-bold text-amber-ink">
                    {counts[item.key]}
                  </span>
                )}
              </a>
            )}
          </li>,
        ])}
      </ul>
  );
}

export function SidebarFoot({
  onNavigate,
}: {
  onNavigate: (path: string) => void;
}) {
  const { t } = useLocale();

  return (
    <div className="border-t border-border p-3">
      <a
        href="/help"
        className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-ink-muted hover:bg-primary-soft hover:text-primary"
        onClick={(event) => {
          if (!isPlainLeftClick(event)) return;
          event.preventDefault();
          onNavigate("/help");
        }}
      >
        <CircleHelp
          size={NAV_ICON_SIZE}
          strokeWidth={NAV_ICON_STROKE}
          aria-hidden="true"
          className="shrink-0"
        />
        <span className="flex-1">{t("shell.nav.help")}</span>
      </a>
      <p className="numeric px-3 pt-2 text-[11px] text-ink-subtle">
        {BUILD_VERSION}
      </p>
    </div>
  );
}
