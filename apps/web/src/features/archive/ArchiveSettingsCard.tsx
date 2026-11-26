// LOCAL-ARCHIVE-DESIGN §7, §10.1, §10.5: clinic settings' archive card: the size above which a file is kept on the device, from 1 MB to the
// attachment cap, the five limits, and the devices list with label, studies and last seen; never a file.
import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { formatDate, NUMERIC_DATE } from "../../i18n/time.ts";
import { refusalText } from "../platform/refusal-text.ts";
import { loadArchiveSettings, saveThreshold, type ArchiveSettings } from "./archive-api.ts";
import { ArchiveLimits } from "./ArchiveLimits.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
const MB = 1024 * 1024;

export function ArchiveSettingsCard({ authFetch }: { authFetch: AuthFetch }) {
  const { t, locale } = useLocale();
  const [settings, setSettings] = useState<ArchiveSettings | null>(null);
  const [size, setSize] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    void loadArchiveSettings(authFetch).then((result) => {
      if (result.ok && Array.isArray(result.value.devices) && typeof result.value.thresholdBytes === "number") { setSettings(result.value); setSize(String(Math.round(result.value.thresholdBytes / MB))); }
    });
  }, [authFetch]);
  if (settings === null) return null;
  const cap = Math.floor(settings.capBytes / MB);
  const megabytes = /^\d+$/.test(size.trim()) ? Number(size.trim()) : NaN;
  const valid = megabytes >= 1 && megabytes <= cap;

  async function save(): Promise<void> {
    const result = await saveThreshold(authFetch, megabytes * MB);
    setMessage(result.ok ? t("archive.settings.saved") : refusalText(t, result.code, result.params));
  }

  return (
    <Card title={t("archive.settings.title")}>
      <div className="flex flex-col gap-3" data-testid="archive-settings">
        <div className="flex items-end gap-2">
          <TextInput label={t("archive.settings.threshold")} hint={t("archive.settings.thresholdHint").replace("{cap}", String(cap))} numeric value={size}
            onChange={(e) => setSize(e.target.value)} data-testid="archive-threshold" />
          <Button disabled={!valid} onClick={() => void save()} data-testid="archive-threshold-save">{t("archive.settings.save")}</Button>
        </div>
        {message === null ? null : <p role="status" className="text-sm text-ink-muted">{message}</p>}
        <ArchiveLimits />
        <h3 className="text-sm font-semibold">{t("archive.settings.devices")}</h3>
        {settings.devices.length === 0 ? <p className="text-sm text-ink-subtle">{t("archive.settings.noDevices")}</p> : (
          <table className="text-sm" data-testid="archive-devices">
            <thead><tr><th className="text-start">{t("archive.settings.device")}</th><th className="text-start">{t("archive.settings.entries")}</th><th className="text-start">{t("archive.settings.lastSeen")}</th></tr></thead>
            <tbody>
              {settings.devices.map((device) => (
                <tr key={device.id} data-testid="archive-device-row">
                  <td>{device.label}{device.retired ? <span className="ms-2 text-ink-muted">{t("archive.settings.retired")}</span> : null}</td>
                  <td className="numeric">{device.entryCount}</td>
                  <td className="numeric">{formatDate(device.lastSeenAt, locale, NUMERIC_DATE)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Card>
  );
}
