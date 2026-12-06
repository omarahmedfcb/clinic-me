// The «الكشوف» section: the doctor's open consultations, and a way back to the queue when there
// are none. The tab strip is the same component the visit screen uses, with its collapse rule off.

import { useEffect, useState } from "react";
import { FolderOpen, Stethoscope, Upload } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { Card, EmptyState } from "../../design-system/display.tsx";
import { PageHeader } from "../../design-system/PageHeader.tsx";
import { cx } from "../../lib/cx.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { loadOpenVisits, OpenVisitTabList, type OpenVisit } from "./OpenVisitTabs.tsx";
import { MyPatientsTab } from "./MyPatientsTab.tsx";
import { ImportPatientsDialog } from "../patients/import/ImportPatientsDialog.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function ConsultationsPage({
  authFetch,
  onGoToQueue,
  /** «مرضاي» — R-B. Rendered as the second tab of the doctor's own section. */
  tab = "OPEN",
  onSelectTab,
  onOpenPatient,
  canImport = false,
}: {
  authFetch: AuthFetch;
  onGoToQueue: () => void;
  tab?: "OPEN" | "MINE";
  onSelectTab?: (next: "OPEN" | "MINE") => void;
  onOpenPatient?: (patientId: string) => void;
  canImport?: boolean;
}) {
  const { t } = useLocale();
  const [importOpen, setImportOpen] = useState(false);
  const [imported, setImported] = useState(0);
  const [visits, setVisits] = useState<OpenVisit[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadOpenVisits(authFetch).then((value) => {
      if (!cancelled) setVisits(value);
    });
    return () => {
      cancelled = true;
    };
  }, [authFetch]);

  const tabs = (
    <div className="flex flex-wrap gap-1 self-start rounded-card bg-surface-raised p-1.5 shadow-card" role="tablist" aria-label={t("consultations.title")}>
      {(["OPEN", "MINE"] as const).map((value) => (
        <button
          key={value}
          type="button"
          role="tab"
          aria-selected={tab === value}
          data-testid={`visits-tab-${value}`}
          onClick={() => onSelectTab?.(value)}
          className={cx("rounded-lg px-4 py-1.5 text-sm font-semibold transition-colors",
            tab === value ? "bg-primary-soft text-primary" : "text-ink-muted hover:bg-primary-soft/60 hover:text-primary")}
        >
          {t(value === "OPEN" ? "consultations.tab.open" : "myPatients.title")}
        </button>
      ))}
    </div>
  );

  if (tab === "MINE") {
    return (
      <section className="mx-auto flex max-w-3xl flex-col gap-4">
        <PageHeader level={1} icon={FolderOpen} title={t("myPatients.title")}
          actions={canImport ? <Button variant="secondary" icon={<Upload size={16} aria-hidden="true" />} data-testid="patients-import" onClick={() => setImportOpen(true)}>{t("patientImport.open")}</Button> : undefined} />
        {tabs}
        <MyPatientsTab key={imported} authFetch={authFetch} onOpen={(id) => onOpenPatient?.(id)} />
        {importOpen && <ImportPatientsDialog authFetch={authFetch} onClose={() => setImportOpen(false)} onImported={() => setImported((n) => n + 1)} />}
      </section>
    );
  }

  // Null is "not asked yet" and [] is "asked, and there are none". Collapsing the two would flash
  // the empty state on every visit to the screen, which reads as "you have no patients".
  if (visits === null) {
    return <p className="text-sm text-ink-muted">{t("consultations.loading")}</p>;
  }

  return (
    <section className="mx-auto flex max-w-3xl flex-col gap-4">
      <PageHeader level={1} icon={Stethoscope} title={t("consultations.title")} subtitle={t("consultations.subtitle")} />
      {tabs}

      {visits.length === 0 ? (
        <div data-testid="no-open-consultations" className="rounded-card bg-surface-raised shadow-card">
          <EmptyState icon={Stethoscope} title={t("consultations.empty.title")} message={t("consultations.empty.body")}
            action={<Button variant="secondary" data-testid="go-to-queue" onClick={onGoToQueue}>{t("consultations.empty.action")}</Button>} />
        </div>
      ) : (
        <Card padded order={0}><OpenVisitTabList visits={visits} currentAppointmentId={null} /></Card>
      )}
    </section>
  );
}
