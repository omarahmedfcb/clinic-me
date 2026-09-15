// «لوحة المشغّل» — pilot-readiness 0b–0f. The vendor's own surface: clinics, their size, and the
// two acts that keep one running. No clinical data reaches it, and the server is what guarantees that.

import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Card, DataTable, EmptyState, type Column } from "../../design-system/display.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { PasswordField } from "../../design-system/fields.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { formatMinor, intlLocale } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import {
  createClinic,
  loadClinics,
  platformLogin,
  resetAdminPassword,
  setSuspension,
  type Clinic,
  type NewClinicInput,
} from "./platform-api.ts";

/** A password shown once. Held in state only until the operator dismisses it. */
interface Issued {
  what: "clinic" | "reset";
  who: string;
  password: string;
}

const BLANK: NewClinicInput = {
  name: "",
  slug: "",
  timezone: "Africa/Cairo",
  country: "EG",
  currency: "EGP",
  address: "",
  phone: "",
  adminFullName: "",
  adminPhone: "",
};

export function PlatformConsole() {
  const { t, locale } = useLocale();
  const [operator, setOperator] = useState<string | null>(null);
  const [clinics, setClinics] = useState<Clinic[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [refusal, setRefusal] = useState<{ code: string; params: Record<string, unknown> } | null>(null);
  const [issued, setIssued] = useState<Issued | null>(null);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<NewClinicInput>(BLANK);
  const [busy, setBusy] = useState(false);

  const say = (code: string, params: Record<string, unknown>): string =>
    Object.entries(params).reduce(
      (text, [key, value]) => text.replace(`{${key}}`, String(value)),
      t(`refusal.${code}` as TranslationKey),
    );

  const refresh = useCallback(async () => {
    try {
      setClinics(await loadClinics());
      setFailed(false);
    } catch {
      setClinics(null);
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    if (operator !== null) void refresh();
  }, [operator, refresh]);

  if (operator === null) {
    return <OperatorLogin onSignedIn={setOperator} />;
  }

  const day = new Intl.DateTimeFormat(intlLocale(locale), { year: "numeric", month: "short", day: "numeric" });

  async function act(run: () => Promise<{ ok: true } | { ok: false; code: string; params: Record<string, unknown> }>) {
    setBusy(true);
    setRefusal(null);
    const result = await run();
    setBusy(false);
    if (!result.ok) {
      setRefusal({ code: result.code, params: result.params });
      return false;
    }
    await refresh();
    return true;
  }

  const columns: Column<Clinic>[] = [
    {
      key: "name",
      header: t("platform.clinic"),
      render: (row) => (
        <span>
          <span className="block text-ink">{row.name}</span>
          <span className="block text-xs text-ink-subtle">{row.slug}</span>
        </span>
      ),
    },
    {
      key: "status",
      header: t("platform.status"),
      render: (row) => (
        <span className={row.status === "ACTIVE" ? "text-ink" : "text-danger"}>
          {t(`platform.status.${row.status}` as TranslationKey)}
          {row.suspensionReason !== null && (
            <span className="block text-xs text-ink-subtle">{row.suspensionReason}</span>
          )}
        </span>
      ),
    },
    {
      key: "size",
      header: t("platform.size"),
      render: (row) => (
        <span className="text-xs text-ink-muted">
          <span className="numeric">{row.patients}</span> {t("platform.patients")} ·{" "}
          <span className="numeric">{row.doctors}</span> {t("platform.doctors")} ·{" "}
          <span className="numeric">{row.staff}</span> {t("platform.staff")}
        </span>
      ),
    },
    {
      key: "lastActivity",
      header: t("platform.lastActivity"),
      render: (row) =>
        row.lastActivity === null ? (
          <span className="text-ink-subtle">{t("platform.never")}</span>
        ) : (
          <span className="numeric">{day.format(new Date(row.lastActivity))}</span>
        ),
    },
    {
      key: "plan",
      header: t("platform.plan"),
      align: "end",
      render: (row) => (
        <span className="text-xs">
          <span className="numeric block text-ink">{formatMinor(row.plan.monthlyMinor, row.currency, locale)}</span>
          <span className="numeric block text-ink-subtle">
            {row.plan.includedMessages} {t("platform.messages")}
          </span>
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      render: (row) => (
        <span className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="ghost"
            loading={busy}
            data-testid={`suspend-${row.tenantId}`}
            onClick={() => void onSuspension(row)}
          >
            {t(row.status === "ACTIVE" ? "platform.suspend" : "platform.reactivate")}
          </Button>
          {/* Only for an admin the server would accept: a doctor is not in `admins` at all, so
              there is no button here to be refused. */}
          {row.admins.map((admin) => (
            <Button
              key={admin.userId}
              size="sm"
              variant="ghost"
              loading={busy}
              data-testid={`reset-${admin.userId}`}
              onClick={() => void onReset(row, admin)}
            >
              {t("platform.resetPassword")}
            </Button>
          ))}
        </span>
      ),
    },
  ];

  async function onReset(row: Clinic, admin: { userId: string; fullName: string }): Promise<void> {
    setBusy(true);
    setRefusal(null);
    const result = await resetAdminPassword(row.tenantId, admin.userId);
    setBusy(false);
    if (!result.ok) {
      setRefusal({ code: result.code, params: result.params });
      return;
    }
    setIssued({ what: "reset", who: result.fullName, password: result.temporaryPassword });
  }

  async function onSuspension(row: Clinic): Promise<void> {
    if (row.status !== "ACTIVE") {
      await act(() => setSuspension(row.tenantId, { suspended: false }));
      return;
    }
    // A reason is required by the database, so it is asked for here rather than refused afterwards.
    const reason = window.prompt(t("platform.suspendReason"));
    if (reason === null || reason.trim() === "") return;
    await act(() => setSuspension(row.tenantId, { suspended: true, reason }));
  }

  return (
    <main className="mx-auto max-w-6xl p-6" data-testid="platform-console">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-ink">{t("platform.title")}</h1>
          <p className="text-sm text-ink-muted">{t("platform.subtitle")}</p>
        </div>
        <p className="text-sm text-ink-muted">{operator}</p>
      </div>

      {refusal !== null && (
        <p role="alert" className="mb-3 text-sm text-danger" data-testid="platform-refusal">
          {say(refusal.code, refusal.params)}
        </p>
      )}

      {issued !== null && (
        <div className="mb-4">
          <Card title={t(issued.what === "clinic" ? "platform.clinicCreated" : "platform.passwordReset")}>
            <p className="text-sm text-ink">{issued.who}</p>
            <p className="numeric mt-2 select-all rounded-lg bg-surface-sunken px-3 py-2 text-lg" data-testid="issued-password">
              {issued.password}
            </p>
            {/* Shown once and never readable again — the server keeps only the hash. */}
            <p className="mt-2 text-xs text-ink-muted">{t("platform.shownOnce")}</p>
            <div className="mt-3">
              <Button size="sm" variant="secondary" data-testid="dismiss-password" onClick={() => setIssued(null)}>
                {t("platform.dismiss")}
              </Button>
            </div>
          </Card>
        </div>
      )}

      <div className="mb-4">
        {creating ? (
          <NewClinicForm
            draft={draft}
            busy={busy}
            onChange={setDraft}
            onCancel={() => {
              setCreating(false);
              setDraft(BLANK);
            }}
            onSubmit={async () => {
              setBusy(true);
              setRefusal(null);
              const result = await createClinic(draft);
              setBusy(false);
              if (!result.ok) {
                setRefusal({ code: result.code, params: result.params });
                return;
              }
              setIssued({ what: "clinic", who: draft.adminFullName, password: result.temporaryPassword });
              setCreating(false);
              setDraft(BLANK);
              await refresh();
            }}
          />
        ) : (
          <Button data-testid="new-clinic" onClick={() => setCreating(true)}>
            {t("platform.newClinic")}
          </Button>
        )}
      </div>

      {failed ? (
        <p role="alert" className="text-sm text-danger" data-testid="platform-failed">
          {t("platform.loadFailed")}
        </p>
      ) : clinics === null ? (
        <Spinner />
      ) : (
        <Card title={t("platform.clinics")} padded={false}>
          <div data-testid="clinic-list">
            <DataTable
              columns={columns}
              rows={clinics}
              rowKey={(row) => row.tenantId}
              caption={t("platform.clinics")}
              empty={<EmptyState title={t("platform.noClinics")} message="" />}
            />
          </div>
        </Card>
      )}
    </main>
  );
}

/** The operator's sign-in. Separate from the clinic's, because they have no membership to pick. */
function OperatorLogin({ onSignedIn }: { onSignedIn: (name: string) => void }) {
  const { t } = useLocale();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(): Promise<void> {
    setBusy(true);
    setFailed(false);
    const result = await platformLogin(identifier, password);
    setBusy(false);
    if (!result.ok) {
      setFailed(true);
      return;
    }
    onSignedIn(result.fullName);
  }

  return (
    <main className="mx-auto max-w-sm p-6" data-testid="platform-login">
      <h1 className="mb-1 text-lg font-semibold text-ink">{t("platform.title")}</h1>
      <p className="mb-4 text-sm text-ink-muted">{t("platform.loginHint")}</p>

      <div className="flex flex-col gap-3">
        <TextInput
          label={t("login.phone.label")}
          numeric
          value={identifier}
          data-testid="operator-identifier"
          onChange={(event) => setIdentifier(event.target.value)}
        />
        <PasswordField
          label={t("login.password.label")}
          value={password}
          visible={visible}
          toggleLabel={t(visible ? "login.password.hide" : "login.password.show")}
          onToggleVisible={() => setVisible(!visible)}
          data-testid="operator-password"
          onChange={(event) => setPassword(event.target.value)}
        />
        {failed && (
          <p role="alert" className="text-sm text-danger" data-testid="operator-login-failed">
            {t("login.error.invalid")}
          </p>
        )}
        <Button loading={busy} data-testid="operator-sign-in" onClick={() => void submit()}>
          {t("login.submit")}
        </Button>
      </div>
    </main>
  );
}

function NewClinicForm({
  draft,
  busy,
  onChange,
  onSubmit,
  onCancel,
}: {
  draft: NewClinicInput;
  busy: boolean;
  onChange: (next: NewClinicInput) => void;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  const { t } = useLocale();
  const set = (key: keyof NewClinicInput) => (value: string) => onChange({ ...draft, [key]: value });

  const ready =
    draft.name.trim() !== "" &&
    draft.slug.trim() !== "" &&
    draft.address.trim() !== "" &&
    draft.phone.trim() !== "" &&
    draft.adminFullName.trim() !== "" &&
    draft.adminPhone.trim() !== "";

  return (
    <Card title={t("platform.newClinic")} subtitle={t("platform.firstAdminIsUs")}>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextInput label={t("platform.clinicName")} value={draft.name} data-testid="clinic-name" onChange={(e) => set("name")(e.target.value)} />
        <TextInput label={t("platform.slug")} value={draft.slug} data-testid="clinic-slug" onChange={(e) => set("slug")(e.target.value)} />
        <TextInput label={t("platform.address")} value={draft.address} data-testid="clinic-address" onChange={(e) => set("address")(e.target.value)} />
        <TextInput label={t("platform.phone")} numeric value={draft.phone} data-testid="clinic-phone" onChange={(e) => set("phone")(e.target.value)} />
        <TextInput label={t("platform.timezone")} value={draft.timezone} data-testid="clinic-timezone" onChange={(e) => set("timezone")(e.target.value)} />
        <Select
          label={t("platform.country")}
          value={draft.country}
          data-testid="clinic-country"
          options={["EG", "SA", "AE"].map((value) => ({ value, label: t(`platform.country.${value}` as TranslationKey) }))}
          onChange={(e) => onChange({ ...draft, country: e.target.value as "EG" | "SA" | "AE" })}
        />
        <Select
          label={t("platform.currency")}
          value={draft.currency}
          data-testid="clinic-currency"
          options={["EGP", "SAR", "AED"].map((value) => ({ value, label: value }))}
          onChange={(e) => set("currency")(e.target.value)}
        />
        <TextInput label={t("platform.adminName")} value={draft.adminFullName} data-testid="admin-name" onChange={(e) => set("adminFullName")(e.target.value)} />
        <TextInput label={t("platform.adminPhone")} numeric value={draft.adminPhone} data-testid="admin-phone" onChange={(e) => set("adminPhone")(e.target.value)} />
      </div>
      <div className="mt-3 flex gap-2">
        <Button loading={busy} disabled={!ready} data-testid="create-clinic" onClick={onSubmit}>
          {t("platform.create")}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
      </div>
    </Card>
  );
}
