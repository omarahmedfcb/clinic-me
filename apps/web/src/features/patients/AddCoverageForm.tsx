// Reception attaching a policy — Q42. `POST /patients/:id/insurance` has existed since Phase 3 Q18
// and nothing in the client called it, so cover could be read and never recorded.

import { useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { addCoverage } from "./patients-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

/** Mirrors `RELATIONSHIPS` on the API's `RecordCoverageDto`; the server refuses anything else. */
const RELATIONSHIPS = ["SELF", "SPOUSE", "CHILD", "PARENT", "SIBLING", "OTHER"] as const;

export function AddCoverageForm({
  authFetch,
  patientId,
  onAdded,
}: {
  authFetch: AuthFetch;
  patientId: string;
  onAdded: () => void;
}) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const [insurerName, setInsurerName] = useState("");
  const [policyNumber, setPolicyNumber] = useState("");
  const [policyholderName, setPolicyholderName] = useState("");
  const [validFrom, setValidFrom] = useState("");
  const [validTo, setValidTo] = useState("");
  const [relationship, setRelationship] = useState<string>("SELF");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const ready =
    insurerName.trim() !== "" &&
    policyNumber.trim() !== "" &&
    policyholderName.trim() !== "" &&
    validFrom !== "";

  async function submit(): Promise<void> {
    setBusy(true);
    setFailed(false);
    const ok = await addCoverage(authFetch, patientId, {
      insurerName,
      policyNumber,
      policyholderName,
      validFrom,
      // Empty means open-ended, which is a real state: several Egyptian corporate schemes renew
      // silently and the desk is never told an end date. `null` must read as neither expired nor
      // unknown, which is why it is sent rather than omitted.
      validTo: validTo === "" ? null : validTo,
      relationshipToPolicyholder: relationship,
    });
    setBusy(false);
    if (!ok) {
      setFailed(true);
      return;
    }
    setOpen(false);
    setInsurerName("");
    setPolicyNumber("");
    setPolicyholderName("");
    setValidFrom("");
    setValidTo("");
    onAdded();
  }

  if (!open) {
    return (
      <div className="mt-3">
        <Button size="sm" variant="secondary" data-testid="add-coverage" onClick={() => setOpen(true)}>
          {t("patients.insurance.add")}
        </Button>
      </div>
    );
  }

  return (
    <div className="mt-3 grid gap-3 rounded-lg border border-border p-3" data-testid="coverage-form">
      {failed && (
        <p role="alert" className="text-xs text-danger">
          {t("patients.insurance.addFailed")}
        </p>
      )}
      <TextInput
        label={t("patients.insurance.insurer")}
        value={insurerName}
        onChange={(event) => setInsurerName(event.target.value)}
      />
      <TextInput
        label={t("patients.insurance.policyNumber")}
        value={policyNumber}
        onChange={(event) => setPolicyNumber(event.target.value)}
      />
      <TextInput
        label={t("patients.insurance.policyholder")}
        value={policyholderName}
        onChange={(event) => setPolicyholderName(event.target.value)}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextInput
          label={t("patients.insurance.validFrom")}
          type="date"
          numeric
          value={validFrom}
          onChange={(event) => setValidFrom(event.target.value)}
        />
        <TextInput
          label={t("patients.insurance.validTo")}
          type="date"
          numeric
          value={validTo}
          onChange={(event) => setValidTo(event.target.value)}
        />
      </div>
      <Select
        label={t("patients.insurance.relationship")}
        value={relationship}
        options={RELATIONSHIPS.map((value) => ({
          value,
          label: t(`intake.rel.${value}` as TranslationKey),
        }))}
        onChange={(event) => setRelationship(event.target.value)}
      />
      <div className="flex gap-2">
        <Button size="sm" disabled={!ready} loading={busy} data-testid="save-coverage" onClick={() => void submit()}>
          {t("settings.save")}
        </Button>
        <Button size="sm" variant="secondary" onClick={() => setOpen(false)}>
          {t("doctors.cancel")}
        </Button>
      </div>
    </div>
  );
}
