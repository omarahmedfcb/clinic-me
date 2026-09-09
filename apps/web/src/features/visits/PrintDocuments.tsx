// The three documents a visit produces, on the clinic's letterhead — Q9, Q29.
// Browser print by ruling: no PDF service, no new dependency, and "save as PDF" is the browser's.

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import {
  loadClinicIdentity,
  loadDoctorPrintIdentity,
  loadLogo,
  loadSignature,
  loadStamp,
  type ClinicIdentity,
  type DoctorPrintIdentity,
} from "./clinic-identity-api.ts";
import { PRINT_STYLESHEET } from "./print-styles.ts";
import type { InvestigationLine, PatientHeader, PrescriptionLine } from "./draft-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export interface PrintableVisit {
  patient: PatientHeader;
  doctorId: string;
  visitDate: string;
  diagnosis: string | null;
  treatmentPlan: string | null;
  complaint: string | null;
  prescription: { notes: string | null; items: PrescriptionLine[] };
  investigations: { freeText: string | null; items: InvestigationLine[] };
  followUpDate: string | null;
}

interface Props {
  authFetch: AuthFetch;
  visit: PrintableVisit;
}

interface Branding {
  clinic: ClinicIdentity | null;
  doctor: DoctorPrintIdentity | null;
  logo: string | null;
  signature: string | null;
  stamp: string | null;
}

/**
 * Everything the sheets need, fetched once.
 *
 * Object URLs are revoked on unmount. A leaked one holds the image bytes for the life of the tab,
 * and this component remounts every time a visit is opened.
 */
function useBranding(authFetch: AuthFetch, doctorId: string): Branding {
  const [branding, setBranding] = useState<Branding>({
    clinic: null,
    doctor: null,
    logo: null,
    signature: null,
    stamp: null,
  });

  useEffect(() => {
    let cancelled = false;
    const urls: string[] = [];

    void (async () => {
      const [clinic, doctor] = await Promise.all([
        loadClinicIdentity(authFetch),
        loadDoctorPrintIdentity(authFetch, doctorId),
      ]);
      const [logo, signature, stamp] = await Promise.all([
        clinic?.hasLogo === true ? loadLogo(authFetch) : null,
        doctor?.hasSignature === true ? loadSignature(authFetch, doctorId) : null,
        doctor?.hasStamp === true ? loadStamp(authFetch, doctorId) : null,
      ]);
      for (const url of [logo, signature, stamp]) if (url !== null) urls.push(url);
      if (cancelled) {
        for (const url of urls) URL.revokeObjectURL(url);
        return;
      }
      setBranding({ clinic, doctor, logo, signature, stamp });
    })();

    return () => {
      cancelled = true;
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [authFetch, doctorId]);

  return branding;
}

function Letterhead({ clinic, logo }: { clinic: ClinicIdentity | null; logo: string | null }) {
  const { t } = useLocale();
  return (
    <header id="print-letterhead" className="print-letterhead flex items-start justify-between gap-4 border-b pb-3">
      <div>
        <p className="text-lg font-bold">{clinic?.name ?? t("print.clinicUnnamed")}</p>
        {/* Q37: every line is omitted when its field is empty. A letterhead with "السجل التجاري: —"
            on it is worse than one without the line, and a clinic that has none must be printable. */}
        {clinic?.tagline != null && <p className="text-xs italic">{clinic.tagline}</p>}
        <p className="text-xs">{clinic?.address ?? ""}</p>
        <p className="text-xs" dir="ltr">
          {[clinic?.phone, clinic?.secondaryPhone, clinic?.whatsappPhone]
            .filter((value) => value != null)
            .join(" · ")}
        </p>
        {clinic?.email != null && (
          <p className="text-xs" dir="ltr">
            {clinic.email}
          </p>
        )}
        {clinic?.printedWorkingHours != null && <p className="text-xs">{clinic.printedWorkingHours}</p>}
        <p className="text-xs">
          {[
            clinic?.taxRegistrationNumber == null
              ? null
              : t("print.taxNumber").replace("{value}", clinic.taxRegistrationNumber),
            clinic?.commercialRegisterNumber == null
              ? null
              : t("print.commercialRegister").replace("{value}", clinic.commercialRegisterNumber),
          ]
            .filter((value) => value !== null)
            .join(" · ")}
        </p>
      </div>
      {logo !== null && <img src={logo} alt="" className="h-16 w-auto" />}
    </header>
  );
}

function SignatureBlock({
  doctor,
  signature,
  stamp,
}: {
  doctor: DoctorPrintIdentity | null;
  signature: string | null;
  stamp: string | null;
}) {
  const { t } = useLocale();
  return (
    <footer id="print-signature" className="print-signature mt-6 flex items-end justify-between gap-6">
      <div>
        <p className="text-sm font-semibold">
          {doctor?.printedName ?? doctor?.title ?? ""}
        </p>
        {doctor?.syndicateNumber != null && (
          <p className="text-xs">
            {t("print.syndicate").replace("{number}", doctor.syndicateNumber)}
          </p>
        )}
      </div>
      <div className="flex items-end gap-4">
        {signature !== null && <img src={signature} alt="" className="h-12 w-auto" />}
        {stamp !== null && <img src={stamp} alt="" className="h-16 w-auto" />}
      </div>
    </footer>
  );
}

function PatientLine({ patient, visitDate }: { patient: PatientHeader; visitDate: string }) {
  const { t } = useLocale();
  return (
    <p className="mt-3 text-sm">
      {patient.fullNameAr}
      {" · "}
      <span dir="ltr">{patient.phoneE164}</span>
      {" · "}
      {t("print.date").replace("{date}", new Date(visitDate).toLocaleDateString())}
    </p>
  );
}

/**
 * Three sheets, always rendered — Q29 names them: the prescription, the visit summary, and the
 * investigations request.
 *
 * A sheet with nothing to say still prints its letterhead and says so, rather than being dropped:
 * the doctor chooses what to hand over, and a document that silently disappears is one they discover
 * is missing at the counter.
 */
export function PrintDocuments({ authFetch, visit }: Props) {
  const { t } = useLocale();
  const branding = useBranding(authFetch, visit.doctorId);

  const sheet = (title: TranslationKey, body: React.ReactNode) => (
    <article className="print-sheet mb-8 bg-white p-6 text-black">
      <Letterhead clinic={branding.clinic} logo={branding.logo} />
      <h1 className="mt-4 text-base font-bold">{t(title)}</h1>
      <PatientLine patient={visit.patient} visitDate={visit.visitDate} />
      {body}
      <SignatureBlock doctor={branding.doctor} signature={branding.signature} stamp={branding.stamp} />
    </article>
  );

  /**
   * **A portal to `document.body`, and this is the whole of the blank-print bug.**
   *
   * The stylesheet hides the application with `body > *:not(#print-root)`. `index.html` mounts React
   * into `<div id="root">`, so this subtree was a *descendant* of `#root` rather than a child of
   * `body` — the rule therefore hid `#root`, and `#print-root` inside it. `display: none` on an
   * ancestor removes the whole subtree, and no `!important` on a descendant can bring it back, which
   * is why the sheet came out blank while every element it names was present in the DOM.
   *
   * The alternative was a selector matching `#root` too. Rejected: it makes the stylesheet depend on
   * the shape of the host page, and the next person to wrap the app in a provider div breaks printing
   * again with nothing failing. A portal makes the markup match the selector instead.
   */
  const host = usePrintHost();
  if (host === null) return null;

  // Rendered *into* the host, which is itself `#print-root`. A wrapper div here would make the
  // sheet a grandchild of body, and `body > *:not(#print-root)` would hide the wrapper and the
  // sheet with it — the same bug one level down. Caught by the structural guard, not by review.
  return createPortal(
    <>
      <style>{PRINT_STYLESHEET}</style>

      {sheet(
        "print.prescription",
        visit.prescription.items.length === 0 ? (
          <p className="mt-3 text-sm">{t("print.nothingPrescribed")}</p>
        ) : (
          <ol className="mt-3 grid gap-2">
            {visit.prescription.items.map((item, index) => (
              <li key={index} className="print-line text-sm">
                <span className="font-semibold">{item.medicationName}</span>
                {" — "}
                {[item.dose, item.frequency, item.duration].filter((part) => part !== "").join(" · ")}
                {item.instructions != null && item.instructions !== "" && (
                  <span className="block text-xs">{item.instructions}</span>
                )}
              </li>
            ))}
          </ol>
        ),
      )}

      {sheet(
        "print.report",
        <dl className="mt-3 grid gap-2 text-sm">
          {(
            [
              ["print.complaint", visit.complaint],
              ["print.diagnosis", visit.diagnosis],
              ["print.plan", visit.treatmentPlan],
            ] as [TranslationKey, string | null][]
          ).map(([label, value]) => (
            <div key={label} className="print-line">
              <dt className="text-xs font-semibold">{t(label)}</dt>
              <dd className="whitespace-pre-wrap">{value ?? t("print.notRecorded")}</dd>
            </div>
          ))}
          {visit.followUpDate !== null && (
            <div className="print-line">
              <dt className="text-xs font-semibold">{t("print.followUp")}</dt>
              <dd>{visit.followUpDate}</dd>
            </div>
          )}
        </dl>,
      )}

      {sheet(
        "print.investigations",
        visit.investigations.items.length === 0 && visit.investigations.freeText === null ? (
          <p className="mt-3 text-sm">{t("print.nothingRequested")}</p>
        ) : (
          <>
            <ol className="mt-3 grid gap-2">
              {visit.investigations.items.map((item, index) => (
                <li key={index} className="print-line text-sm">
                  <span className="font-semibold">{item.name}</span>
                  {item.notes != null && item.notes !== "" && ` — ${item.notes}`}
                </li>
              ))}
            </ol>
            {visit.investigations.freeText !== null && (
              <p className="mt-3 whitespace-pre-wrap text-sm">{visit.investigations.freeText}</p>
            )}
          </>
        ),
      )}
    </>,
    host,
  );
}

/**
 * A `div` appended to `document.body` for the life of the component.
 *
 * Created in an effect rather than at module scope so that nothing is appended to a document that
 * may not exist yet, and removed on unmount so a screen opened twice does not leave two print roots
 * behind — two would both match the allow-list and print everything twice.
 */
function usePrintHost(): HTMLElement | null {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const created = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const element = document.createElement("div");
    // The host **is** the print root: the stylesheet's allow-list names a direct child of body.
    element.id = "print-root";
    element.setAttribute("data-testid", "print-root");
    document.body.appendChild(element);
    created.current = element;
    setHost(element);
    return () => {
      element.remove();
      created.current = null;
      setHost(null);
    };
  }, []);

  return host;
}
