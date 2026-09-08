// Patient-level clinical profile on the visit screen. PR 7b.
// Saved explicitly, not autosaved: it is a standing fact being corrected, not a note being written.

import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Textarea } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { loadClinicalProfile, saveClinicalProfile } from "./draft-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function ClinicalProfileSection({
  authFetch,
  appointmentId,
}: {
  authFetch: AuthFetch;
  appointmentId: string;
}) {
  const { t } = useLocale();
  const [familyHistory, setFamilyHistory] = useState("");
  const [riskFactors, setRiskFactors] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadClinicalProfile(authFetch, appointmentId).then((profile) => {
      if (cancelled || profile === null) return;
      setFamilyHistory(profile.familyHistory ?? "");
      setRiskFactors(profile.riskFactors ?? "");
    });
    return () => {
      cancelled = true;
    };
  }, [authFetch, appointmentId]);

  async function save(): Promise<void> {
    setSaving(true);
    const ok = await saveClinicalProfile(authFetch, appointmentId, { familyHistory, riskFactors });
    setSaving(false);
    setSaved(ok);
  }

  return (
    <section className="grid gap-3 rounded-lg border border-border p-3">
      <h2 className="text-sm font-semibold text-ink">{t("profile.title")}</h2>
      {/* Allergies live in `patient_allergies` and the safety summary reads them. A second list
          here would be a second thing to keep in step, and one of them would go stale. */}
      <p className="text-xs text-ink-subtle">{t("profile.allergiesNote")}</p>

      <Textarea
        label={t("profile.familyHistory")}
        rows={3}
        value={familyHistory}
        onChange={(event) => {
          setFamilyHistory(event.target.value);
          setSaved(false);
        }}
      />
      <Textarea
        label={t("profile.riskFactors")}
        rows={3}
        value={riskFactors}
        onChange={(event) => {
          setRiskFactors(event.target.value);
          setSaved(false);
        }}
      />

      <div className="flex items-center gap-3">
        <Button size="sm" variant="secondary" loading={saving} onClick={() => void save()}>
          {t("profile.save")}
        </Button>
        {saved && <span className="text-xs text-success">{t("profile.saved")}</span>}
      </div>
    </section>
  );
}
