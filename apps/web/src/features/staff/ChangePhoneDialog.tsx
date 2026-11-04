// Release item B: a doctor's phone is their login, so it is changed from the users list; the rest of a doctor's record
// stays with the Doctors tab. A person who signs in elsewhere too is refused by the server, and the dialog says so.
import { useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { TextInput } from "../../design-system/fields.tsx";
import { Modal } from "../../design-system/overlays.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { updateStaff, type StaffMember } from "./staff-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function ChangePhoneDialog({ authFetch, member, onClose, onChanged }: { authFetch: AuthFetch; member: StaffMember; onClose: () => void; onChanged: () => void }) {
  const { t } = useLocale();
  const [phone, setPhone] = useState(member.phoneE164);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const unchanged = phone.trim() === "" || phone.trim() === member.phoneE164;

  async function save(): Promise<void> {
    setBusy(true);
    setRefusal(null);
    const result = await updateStaff(authFetch, member.membershipId, { phone: phone.trim() });
    setBusy(false);
    if (!result.ok) return setRefusal(t(`refusal.${result.code}` as TranslationKey));
    onChanged();
  }

  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t("staff.changePhoneTitle").replace("{name}", member.fullName)}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>{t("staff.cancel")}</Button>
          <Button loading={busy} disabled={unchanged} data-testid="change-phone-save" onClick={() => void save()}>{t("staff.save")}</Button>
        </div>
      }
    >
      <div className="grid gap-3">
        <p className="text-sm text-ink-muted">{t("staff.changePhoneHint")}</p>
        <TextInput label={t("staff.field.phone")} required numeric type="tel" inputMode="tel" value={phone} data-testid="change-phone-input" onChange={(event) => setPhone(event.target.value)} />
        {refusal !== null && <p role="alert" className="text-sm text-danger" data-testid="change-phone-refusal">{refusal}</p>}
      </div>
    </Modal>
  );
}
