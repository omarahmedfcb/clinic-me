// The offer §5 rules for a record in another branch: say which branch, and switch to it. Switching remounts the screen,
// which then reads the record under that branch.
import { Button } from "../../design-system/Button.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { useBranches } from "../auth/session.tsx";

export function OtherBranchOffer({ branchId }: { branchId: string }) {
  const { t, locale } = useLocale();
  const { branches, setSelected } = useBranches();
  const branch = branches.find((b) => b.id === branchId);
  const name = branch === undefined ? "" : locale === "en" ? (branch.nameEn ?? branch.name) : branch.name;

  return (
    <div role="alert" data-testid="other-branch-offer" className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface p-4 text-sm">
      <span>{t("refusal.RECORD_IN_OTHER_BRANCH").replace("{branch}", name)}</span>
      <Button size="sm" onClick={() => setSelected(branchId)}>
        {t("branch.switchTo").replace("{branch}", name)}
      </Button>
    </div>
  );
}
