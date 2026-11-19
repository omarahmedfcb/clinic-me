// CHARTS-DESIGN §13.3 with §13.6: the Arabic diet sheet: letterhead, patient, date, weight, BMI and its category, target, then each meal's
// foods with their portions and the day's totals; fluids and foods to avoid. Printed alone on one page; an empty plan prints nothing.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PoweredBy } from "../../brand/Logo.tsx";
import { loadClinicIdentity, loadLogo, type ClinicIdentity } from "../visits/clinic-identity-api.ts";
import { usePrintHost } from "../visits/PrintDocuments.tsx";
import { PRINT_STYLESHEET } from "../visits/print-styles.ts";
import { ArabicLetterhead, arabicDate } from "../visits/TreatmentPlanSheet.tsx";
import { dayTotals, mealTotals, MEALS, planIsEmpty, type BmiCategory, type Meal, type PlanLine, type Totals } from "./diet-totals.ts";
import type { NutritionRow } from "./nutrition-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
const AR = {
  title: "خطة غذائية", name: "اسم المريض", date: "التاريخ", weight: "الوزن الحالي", bmi: "مؤشر كتلة الجسم", target: "الوزن المستهدف",
  day: "إجمالي اليوم", fluids: "السوائل", avoid: "أطعمة يُمتنع عنها", doctor: "الطبيب", portion: "حصة", grams: "جم",
  meals: { BREAKFAST: "الإفطار", SNACK_AM: "سناك الصباح", LUNCH: "الغداء", SNACK_PM: "سناك العصر", DINNER: "العشاء" } as Record<Meal, string>,
  category: { UNDERWEIGHT: "نقص الوزن", NORMAL: "وزن طبيعي", OVERWEIGHT: "زيادة الوزن", OBESE_I: "سمنة درجة أولى", OBESE_II: "سمنة درجة ثانية", OBESE_III: "سمنة درجة ثالثة" } as Record<BmiCategory, string>,
  note: "هذه الخطة إرشادية من طبيبك، ولا تُعدَّل إلا بالرجوع إليه.",
} as const;

const amount = (line: PlanLine) => (line.unit === "GRAM" ? `${line.quantity} ${AR.grams}` : `${line.quantity} × ${line.portionAr} (${line.portionG} ${AR.grams})`);
const totalsLine = (totals: Totals) => `${totals.kcal} سعر · بروتين ${totals.proteinG} · كربوهيدرات ${totals.carbsG} · دهون ${totals.fatG} · ألياف ${totals.fiberG} جم`;

export function DietReport({ row, patientName, clinic, logo }: { row: NutritionRow | null; patientName: string; clinic: ClinicIdentity | null; logo: string | null }) {
  const plan = row?.current.plan ?? null;
  const empty = plan === null || planIsEmpty(plan);
  return (
    <article className="print-sheet mb-8 bg-white p-6 text-black" dir="rtl" lang="ar" data-sheet="diet" data-testid="diet-sheet" data-empty={empty ? "true" : undefined}>
      <ArabicLetterhead clinic={clinic} logo={logo} />
      <h2 className="mt-3 text-center text-base font-bold">{AR.title}</h2>
      {row !== null && plan !== null && !empty && (
        <>
          <section className="mt-2 grid grid-cols-3 gap-x-4 gap-y-1 border border-neutral-400 p-2 text-[12px]">
            <div><span className="block text-[10px] text-neutral-600">{AR.name}</span>{patientName || "—"}</div>
            <div><span className="block text-[10px] text-neutral-600">{AR.date}</span>{arabicDate(row.date)}</div>
            <div><span className="block text-[10px] text-neutral-600">{AR.weight}</span>{row.weightKg === null ? "—" : `${row.weightKg} كجم`}</div>
            <div data-testid="diet-bmi"><span className="block text-[10px] text-neutral-600">{AR.bmi}</span>
              {row.bmi === null ? "—" : `${row.bmi}${row.bmiCategory === null ? "" : ` · ${AR.category[row.bmiCategory]}`}`}</div>
            <div><span className="block text-[10px] text-neutral-600">{AR.target}</span>{row.current.targetWeightKg === null ? "—" : `${row.current.targetWeightKg} كجم`}</div>
          </section>
          {MEALS.filter((meal) => plan.meals[meal].length > 0).map((meal) => (
            <section key={meal} className="mt-1.5 text-[11px] leading-tight" data-testid={`diet-${meal}`}>
              <div className="flex justify-between border-b border-neutral-500 text-[12px] font-bold">
                <span>{AR.meals[meal]}</span><span className="text-[11px] font-normal" data-testid={`diet-${meal}-totals`}>{totalsLine(mealTotals(plan.meals[meal]))}</span>
              </div>
              <ul className="mt-0.5 grid grid-cols-2 gap-x-4">
                {plan.meals[meal].map((line, index) => <li key={index} className="flex justify-between gap-2"><span>{line.nameAr}</span><span className="whitespace-nowrap">{amount(line)}</span></li>)}
              </ul>
            </section>
          ))}
          <p className="mt-3 border border-neutral-500 p-2 text-[12px] font-bold" data-testid="diet-day">{`${AR.day}: ${totalsLine(dayTotals(plan))}`}</p>
          {plan.fluids.trim() !== "" && <p className="mt-2 text-[12px]"><span className="font-bold">{`${AR.fluids}: `}</span>{plan.fluids}</p>}
          {plan.avoid.trim() !== "" && <p className="mt-1 text-[12px]"><span className="font-bold">{`${AR.avoid}: `}</span>{plan.avoid}</p>}
          <p className="mt-2 text-[10px]">{AR.note}</p>
          <div className="print-signature mt-4 text-[12px]">{`${AR.doctor}: ${row.current.recordedBy}`}</div>
        </>
      )}
      <div className="print-footer mt-4 border-t border-neutral-400 pt-2 text-center"><PoweredBy /></div>
    </article>
  );
}

export function DietSheet({ authFetch, row, patientName, onClose }: { authFetch: AuthFetch; row: NutritionRow | null; patientName: string; onClose: () => void }) {
  const [clinic, setClinic] = useState<ClinicIdentity | null>(null);
  const [logo, setLogo] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const host = usePrintHost();
  const printed = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    void (async () => {
      const identity = await loadClinicIdentity(authFetch);
      const url = identity?.hasLogo === true ? await loadLogo(authFetch) : null;
      objectUrl = url;
      if (cancelled) { if (url !== null) URL.revokeObjectURL(url); return; }
      setClinic(identity); setLogo(url); setReady(true);
    })();
    return () => { cancelled = true; if (objectUrl !== null) URL.revokeObjectURL(objectUrl); };
  }, [authFetch]);

  useEffect(() => {
    if (!ready || host === null || printed.current) return;
    printed.current = true;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      document.body.dataset["printSheet"] = "diet";
      try { window.print(); } finally { delete document.body.dataset["printSheet"]; onClose(); }
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, host]);

  if (host === null) return null;
  return createPortal(<><style>{PRINT_STYLESHEET}</style><DietReport row={row} patientName={patientName} clinic={clinic} logo={logo} /></>, host);
}
