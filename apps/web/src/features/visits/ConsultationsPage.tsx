// The «الكشوف» section: the doctor's open consultations, and a way back to the queue when there
// are none. The tab strip is the same component the visit screen uses, with its collapse rule off.

import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { loadOpenVisits, OpenVisitTabList, type OpenVisit } from "./OpenVisitTabs.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function ConsultationsPage({
  authFetch,
  onGoToQueue,
}: {
  authFetch: AuthFetch;
  onGoToQueue: () => void;
}) {
  const { t } = useLocale();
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

  // Null is "not asked yet" and [] is "asked, and there are none". Collapsing the two would flash
  // the empty state on every visit to the screen, which reads as "you have no patients".
  if (visits === null) {
    return <p className="text-sm text-ink-muted">{t("consultations.loading")}</p>;
  }

  return (
    <section className="mx-auto max-w-3xl">
      <h1 className="mb-1 text-lg font-semibold text-ink">{t("consultations.title")}</h1>
      <p className="mb-4 text-sm text-ink-muted">{t("consultations.subtitle")}</p>

      {visits.length === 0 ? (
        <div
          data-testid="no-open-consultations"
          className="rounded-xl border border-border bg-surface p-8 text-center"
        >
          <p className="text-sm text-ink">{t("consultations.empty.title")}</p>
          <p className="mt-2 text-sm text-ink-muted">{t("consultations.empty.body")}</p>
          <div className="mt-4">
            <Button variant="secondary" data-testid="go-to-queue" onClick={onGoToQueue}>
              {t("consultations.empty.action")}
            </Button>
          </div>
        </div>
      ) : (
        <OpenVisitTabList visits={visits} currentAppointmentId={null} />
      )}
    </section>
  );
}
