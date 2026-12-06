// Step 8 B: the clinic's public links, which the bot may offer in a "follow us" message once that message exists.
// Plain HTTPS URLs, not secrets; an empty box clears the link.
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Share2 } from "lucide-react";
import { Card } from "../../design-system/display.tsx";
import { TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { loadSocialLinks, saveSocialLinks, SOCIAL_FIELDS, type SocialLinks } from "./external-accounts-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

const EMPTY: Record<keyof SocialLinks, string> = { facebookUrl: "", instagramUrl: "", googleUrl: "" };

export function SocialLinksCard({ authFetch }: { authFetch: AuthFetch }) {
  const { t } = useLocale();
  const [links, setLinks] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const value = await loadSocialLinks(authFetch);
    if (value !== null) setLinks({ facebookUrl: value.facebookUrl ?? "", instagramUrl: value.instagramUrl ?? "", googleUrl: value.googleUrl ?? "" });
  }, [authFetch]);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function save(): Promise<void> {
    setBusy(true);
    setFailure(null);
    const body = Object.fromEntries(SOCIAL_FIELDS.map((f) => [f, links[f].trim() === "" ? null : links[f].trim()])) as unknown as SocialLinks;
    const result = await saveSocialLinks(authFetch, body);
    setBusy(false);
    if (!result.ok) return setFailure(result.code);
    setSaved(true);
    await refresh();
  }

  return (
    <Card title={t("settings.social.title")} subtitle={t("settings.social.subtitle")} icon={Share2}>
      <div className="grid gap-3 md:grid-cols-2" data-testid="social-links">
        {SOCIAL_FIELDS.map((field) => (
          <TextInput
            key={field}
            label={t(`settings.social.${field}` as TranslationKey)}
            dir="ltr"
            type="url"
            placeholder="https://"
            value={links[field]}
            data-testid={`social-${field}`}
            onChange={(event) => {
              setLinks((previous) => ({ ...previous, [field]: event.target.value }));
              setSaved(false);
            }}
          />
        ))}
        {failure !== null && (
          <p role="alert" className="text-xs text-danger">
            {t(`refusal.${failure}` as TranslationKey)}
          </p>
        )}
        <div className="flex items-center gap-3 md:col-span-2">
          <Button loading={busy} data-testid="save-social" onClick={() => void save()}>
            {t("settings.save")}
          </Button>
          {saved && <span role="status" className="rounded-full bg-success-soft px-3 py-1 text-xs font-semibold text-success">{t("settings.saved")}</span>}
        </div>
      </div>
    </Card>
  );
}
