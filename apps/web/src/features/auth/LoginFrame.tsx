// DESIGN-SYSTEM.md v2 stage 3a: sign-in is one centred card on the page background, the logo over the title and the form
// inside it; the language toggle keeps its corner. `login-panel` now marks that card, as it marked the photograph's panel.
import type { ReactNode } from "react";
import { BrandLockup } from "../../brand/Logo.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { LanguageToggle } from "./LanguageToggle.tsx";

export function LoginFrame({ sessionEnded, children }: { sessionEnded: boolean; children: ReactNode }) {
  const { t } = useLocale();
  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center gap-4 bg-surface-page p-4" data-testid="login-page">
      <LanguageToggle />
      <section data-testid="login-panel" className="motion-rise w-full max-w-md rounded-card bg-surface-raised px-6 py-8 shadow-card sm:px-8">
        <header className="mb-6 flex flex-col items-center text-center">
          <BrandLockup width={148} className="mb-5" />
          <h1 className="font-heading text-2xl font-bold text-ink">{t("login.title")}</h1>
          <p className="mt-1 text-sm text-ink-muted">{t("login.subtitle")}</p>
          {sessionEnded && (
            <p role="status" className="mt-3 w-full rounded-lg border border-warning bg-warning-soft px-3 py-2 text-start text-sm text-ink" data-testid="login-session-ended">
              {t("platform.sessionEnded")}
            </p>
          )}
        </header>
        {children}
      </section>
      <p className="max-w-md text-center text-xs text-ink-muted">{t("login.panel.tagline")}</p>
    </main>
  );
}
