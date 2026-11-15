// The treatment-plan sheet: a patient document, so the exception to D45 (ruled 2026-11-14). Its frame is Arabic and right to left;
// service names are name_ar (name_en as fallback); tooth numbers and surface letters stay English. Dates and numbers keep Latin digits.
import { PoweredBy } from "../../brand/Logo.tsx";
import { ageInYears } from "../../domain/age.ts";
import { formatMinor } from "../../i18n/format.ts";
import type { ClinicIdentity, DoctorPrintIdentity } from "./clinic-identity-api.ts";
import type { PlanItem } from "./dental-plan-api.ts";
import type { PatientHeader } from "./draft-api.ts";
import { surfaceLabel, type Surface } from "./odontogram/odontogram-model.ts";
import { fileReference } from "./print-english.ts";

export const AR = {
  title: "خطة العلاج",
  name: "الاسم", fileNo: "رقم الملف", dob: "تاريخ الميلاد", age: "العمر", years: "سنة", sex: "الجنس", male: "ذكر", female: "أنثى", phone: "الهاتف",
  date: "التاريخ", doctor: "الطبيب", licence: "رقم الترخيص",
  tooth: "السن", surfaces: "الأسطح", procedure: "الإجراء", statusHeading: "الحالة", price: "السعر",
  planned: "مخطط", done: "تم",
  total: "إجمالي المتبقي",
  quoteNote: "الأسعار كما حُددت عند التخطيط لكل بند، بعملة",
  nothing: "لا توجد بنود مخططة.",
  signature: "التوقيع", syndicate: "رقم النقابة", taxReg: "رقم التسجيل الضريبي", commReg: "السجل التجاري",
} as const;

const MONTHS_AR = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];

export function arabicDate(iso: string | null): string {
  if (iso === null) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${String(date.getUTCDate()).padStart(2, "0")} ${MONTHS_AR[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

function Field({ label, value, ltr }: { label: string; value: string; ltr?: boolean }) {
  return (
    <div className="print-line">
      <span className="block text-[10px] text-neutral-600">{label}</span>
      <span className="block text-sm" {...(ltr === true ? { dir: "ltr", className: "block text-end text-sm" } : {})}>{value === "" ? "—" : value}</span>
    </div>
  );
}

export function ArabicLetterhead({ clinic, logo }: { clinic: ClinicIdentity | null; logo: string | null }) {
  const place = clinic?.printBranch ?? clinic;
  const phones = [place?.phone, place?.secondaryPhone, clinic?.whatsappPhone].filter((value) => value != null && value !== "").join("  ·  ");
  return (
    <div id="print-letterhead" className="print-letterhead flex items-start justify-between gap-6 border-b-2 border-black pb-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold leading-tight">{clinic?.name ?? ""}</h1>
        {clinic?.tagline != null && clinic.tagline !== "" && <p className="text-xs">{clinic.tagline}</p>}
        {place?.address != null && place.address !== "" && <p className="mt-1 text-xs">{place.address}</p>}
        {phones !== "" && <p className="text-xs" dir="ltr">{phones}</p>}
        {place?.printedWorkingHours != null && place.printedWorkingHours !== "" && <p className="text-xs">{place.printedWorkingHours}</p>}
      </div>
      {logo !== null && <img src={logo} alt="" className="max-h-28 max-w-[45mm] w-auto shrink-0 object-contain" />}
    </div>
  );
}

export function TreatmentPlanSheet({ items, patient, visitDate, clinic, doctor, logo, signature, stamp }: {
  items: PlanItem[]; patient: PatientHeader; visitDate: string; clinic: ClinicIdentity | null; doctor: DoctorPrintIdentity | null;
  logo: string | null; signature: string | null; stamp: string | null;
}) {
  const shown = items.filter((item) => item.status !== "CANCELLED").sort((a, b) => Number(a.tooth) - Number(b.tooth) || a.createdAt.localeCompare(b.createdAt));
  const open = shown.filter((item) => item.status === "PLANNED");
  const currency = shown[0]?.currency ?? "";
  const money = (minor: number) => formatMinor(minor, currency, "ar");
  const doctorName = doctor?.printedName?.trim() || doctor?.printedNameEn?.trim() || "";
  const profile = (doctor?.profileLinesAr ?? []).length > 0 ? (doctor?.profileLinesAr ?? []) : (doctor?.profileLinesEn ?? []);
  const age = ageInYears(patient.dateOfBirth, new Date());
  const registry = [
    clinic?.taxRegistrationNumber ? `${AR.taxReg} ${clinic.taxRegistrationNumber}` : null,
    clinic?.commercialRegisterNumber ? `${AR.commReg} ${clinic.commercialRegisterNumber}` : null,
  ].filter((part) => part !== null);

  return (
    <article className="print-sheet mb-8 bg-white p-6 text-black" dir="rtl" lang="ar" data-sheet="treatmentPlan">
      <ArabicLetterhead clinic={clinic} logo={logo} />

      <h2 className="mt-4 text-center text-base font-bold">{AR.title}</h2>

      <section className="mt-4 grid grid-cols-3 gap-x-6 gap-y-2 border border-neutral-400 p-3">
        <div className="col-span-2"><Field label={AR.name} value={patient.fullNameAr || patient.fullNameEn || ""} /></div>
        <Field label={AR.fileNo} value={fileReference(patient)} ltr />
        <Field label={AR.dob} value={arabicDate(patient.dateOfBirth)} />
        <Field label={AR.age} value={age === null ? "" : `${age} ${AR.years}`} />
        <Field label={AR.sex} value={patient.gender === "MALE" ? AR.male : patient.gender === "FEMALE" ? AR.female : ""} />
        <div className="col-span-3"><Field label={AR.phone} value={patient.phoneE164} ltr /></div>
      </section>
      <section className="mt-2 grid grid-cols-3 gap-x-6 gap-y-2 border border-neutral-400 p-3">
        <Field label={AR.date} value={arabicDate(visitDate)} />
        <Field label={AR.doctor} value={doctorName} />
        <Field label={AR.licence} value={doctor?.licenseNumber ?? ""} ltr />
      </section>

      {shown.length === 0 ? (
        <p className="mt-3 text-sm">{AR.nothing}</p>
      ) : (
        <table className="mt-3 w-full border-collapse text-sm" data-testid="treatment-plan-table">
          <thead>
            <tr className="border-y border-black text-[10px]">
              <th className="w-12 py-1 pe-2 text-start">{AR.tooth}</th>
              <th className="w-20 py-1 pe-2 text-start">{AR.surfaces}</th>
              <th className="py-1 pe-2 text-start">{AR.procedure}</th>
              <th className="w-16 py-1 pe-2 text-start">{AR.statusHeading}</th>
              <th className="py-1 text-end">{AR.price}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((item) => (
              <tr key={item.id} className="print-line border-b border-neutral-300 align-top" data-status={item.status}>
                <td className="py-1 pe-2 font-semibold"><span dir="ltr" lang="en">{item.tooth}</span></td>
                <td className="py-1 pe-2"><span dir="ltr" lang="en">{item.surfaces.map((surface) => surfaceLabel(item.tooth, surface as Surface)).join("")}</span></td>
                <td className="py-1 pe-2">{item.serviceNameAr || item.serviceNameEn}</td>
                <td className="py-1 pe-2">{item.status === "DONE" ? AR.done : AR.planned}</td>
                <td className="py-1 text-end">{money(item.priceMinor)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-black font-semibold">
              <td className="py-1" colSpan={4}>{AR.total}</td>
              <td className="py-1 text-end" data-testid="treatment-plan-sheet-total">{money(open.reduce((sum, item) => sum + item.priceMinor, 0))}</td>
            </tr>
          </tfoot>
        </table>
      )}
      {shown.length > 0 && <p className="mt-2 text-xs text-neutral-600">{`${AR.quoteNote} `}<span dir="ltr">{currency}</span>.</p>}

      <footer id="print-signature" className="print-signature mt-8 flex items-end justify-between gap-6">
        <div>
          <p className="mb-6 text-[10px] text-neutral-600">{AR.signature}</p>
          <p className="border-t border-black pt-1 text-sm font-semibold">{doctorName}</p>
          {profile.map((line, i) => <p key={i} className="text-xs" dir="auto">{line}</p>)}
          {doctor?.syndicateNumber != null && doctor.syndicateNumber !== "" && <p className="text-xs">{`${AR.syndicate} ${doctor.syndicateNumber}`}</p>}
        </div>
        <div className="flex items-end gap-4">
          {signature !== null && <img src={signature} alt="" className="h-14 w-auto" />}
          {stamp !== null && <img src={stamp} alt="" className="h-20 w-auto" />}
        </div>
      </footer>
      <div className="print-footer mt-3 border-t border-neutral-400 pt-2 text-center">
        {registry.length > 0 && <p className="text-[10px] text-neutral-600">{registry.join("   ·   ")}</p>}
        <p className={registry.length > 0 ? "mt-1" : ""}><PoweredBy /></p>
      </div>
    </article>
  );
}
