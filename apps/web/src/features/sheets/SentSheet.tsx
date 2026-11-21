// CHARTS-DESIGN §17.3: the one sheet a link opens, drawn by the same report component the doctor prints, from the content as sent.
import { AntenatalReport } from "../pregnancy/AntenatalCard.tsx";
import { DietReport } from "../nutrition/DietSheet.tsx";
import { HearingReport } from "../hearing/HearingSheet.tsx";
import { latestRx, SpectacleReport } from "../eyes/SpectacleSheet.tsx";
import { VaccinationReport } from "../vaccinations/VaccinationSheet.tsx";
import { TreatmentPlanSheet } from "../visits/TreatmentPlanSheet.tsx";
import type { PatientHeader } from "../visits/draft-api.ts";
import type { PublicSentSheet } from "./sheets-api.ts";

/** The `data-sheet` each report prints under, which the print stylesheet selects on. */
export const PRINTED_AS = { VACCINATIONS: "vaccinations", ANTENATAL: "antenatal", SPECTACLES: "spectacles", TREATMENT_PLAN: "treatmentPlan", DIET_PLAN: "diet", HEARING: "hearing" } as const;

export function SentSheet({ sheet }: { sheet: PublicSentSheet }) {
  const { clinic, images } = sheet;
  switch (sheet.kind) {
    case "VACCINATIONS": {
      const { record, patient, printedOn } = sheet.content;
      return <VaccinationReport record={record} child={{ nameAr: patient.fullNameAr, nameEn: patient.fullNameEn }} clinic={clinic} logo={images.logo} today={printedOn} />;
    }
    case "ANTENATAL": {
      const { record, patient, printedOn } = sheet.content;
      return <AntenatalReport record={record} patientName={patient.fullNameAr} clinic={clinic} logo={images.logo} today={printedOn} />;
    }
    case "SPECTACLES": {
      const { record, patient } = sheet.content;
      return <SpectacleReport row={latestRx(record)} patientName={patient.fullNameAr} clinic={clinic} logo={images.logo} />;
    }
    case "HEARING": {
      const { row, patient } = sheet.content;
      return <HearingReport row={row} patientName={patient.fullNameAr} clinic={clinic} logo={images.logo} />;
    }
    case "DIET_PLAN": {
      const { row, patient } = sheet.content;
      return <DietReport row={row} patientName={patient.fullNameAr} clinic={clinic} logo={images.logo} />;
    }
    case "TREATMENT_PLAN": {
      const { items, patient, printedOn } = sheet.content;
      const header = { ...patient, missingIntakeFields: [] } as unknown as PatientHeader;
      return <TreatmentPlanSheet items={items} patient={header} visitDate={printedOn} clinic={clinic} doctor={sheet.doctor} logo={images.logo} signature={images.signature} stamp={images.stamp} />;
    }
  }
}
