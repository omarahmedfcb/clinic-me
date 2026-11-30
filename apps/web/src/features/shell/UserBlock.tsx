// DESIGN-SYSTEM.md v2 §2: the sidebar's user block: avatar initials (or photo), name, role and a chevron that opens the account
// menu, which holds «بياناتي», the support link and sign-out; it closes on a choice, on Escape and on a click outside.
import { useEffect, useRef, useState } from "react";
import { ChevronDown, LogOut, UserRound } from "lucide-react";
import { Avatar } from "../../design-system/Avatar.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { cx } from "../../lib/cx.ts";
import { SupportLink } from "./SupportLink.tsx";

export function UserBlock({ name, roleText, photo, onNavigate, onLogout }: {
  name: string; roleText: string; photo: string | null; onNavigate: (path: string) => void; onLogout: () => void;
}) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent): void => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent): void => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("mousedown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);

  const item = "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-sm text-ink hover:bg-primary-soft hover:text-primary";
  return (
    <div className="relative border-t border-border p-3" ref={root}>
      {open && (
        <div id="user-menu" className="motion-fold absolute inset-x-3 bottom-full mb-1 rounded-card border border-border bg-surface-raised p-1.5 shadow-card">
          <button type="button" className={item} data-testid="account-menu" aria-label={t("shell.accountMenu")} onClick={() => { setOpen(false); onNavigate("/me"); }}>
            <UserRound size={18} aria-hidden="true" />{t("shell.myProfile")}
          </button>
          <div className="px-1 py-1"><SupportLink /></div>
          <button type="button" className={item} onClick={() => { setOpen(false); onLogout(); }}>
            <LogOut size={18} aria-hidden="true" />{t("shell.logout")}
          </button>
        </div>
      )}
      <button type="button" data-testid="user-menu-toggle" aria-expanded={open} aria-controls="user-menu" onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-start hover:bg-surface-sunken">
        <Avatar name={name} src={photo} size="md" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold text-ink">{name}</span>
          <span className="block truncate text-xs text-ink-muted">{roleText}</span>
        </span>
        <ChevronDown size={18} aria-hidden="true" className={cx("shrink-0 text-ink-muted transition-transform", open && "rotate-180")} />
      </button>
    </div>
  );
}
