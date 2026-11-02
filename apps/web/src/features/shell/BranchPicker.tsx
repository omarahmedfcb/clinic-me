// The branch picker, shaped like the clinic switcher (BRANCHES-DESIGN.md §5): one button per branch the membership may
// select, the chosen one pressed. Nothing renders in a single-branch clinic, which must look exactly as before.
import { Button } from "../../design-system/Button.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { cx } from "../../lib/cx.ts";
import { useBranches } from "../auth/session.tsx";

export function BranchPicker({ labelClass }: { labelClass: string }) {
  const { t, locale } = useLocale();
  const { branches, selected, setSelected, isMultiBranch } = useBranches();
  if (!isMultiBranch) return null;

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2" data-testid="branch-picker" role="group" aria-label={t("shell.branch")}>
      <span className={cx("text-xs text-ink-muted", labelClass)}>{t("shell.branch")}</span>
      {branches.map((branch) => (
        <Button
          key={branch.id}
          variant={branch.id === selected ? "primary" : "secondary"}
          size="sm"
          aria-pressed={branch.id === selected}
          onClick={() => setSelected(branch.id)}
        >
          <span className="block max-w-40 truncate">{locale === "en" ? (branch.nameEn ?? branch.name) : branch.name}</span>
          {branch.status === "SUSPENDED" && (
            <span data-testid={`branch-suspended-${branch.id}`} className="ms-1 rounded bg-surface-sunken px-1 text-xs text-ink-muted">
              {t("branch.suspended")}
            </span>
          )}
        </Button>
      ))}
    </div>
  );
}
