import { Module } from "@nestjs/common";
import { ClinicalController } from "./clinical.controller.ts";
import { OpenVisitsController } from "./open-visits.controller.ts";
import { VisitSectionsController } from "./visit-sections.controller.ts";
import { DentalPlanController } from "./dental-plan.controller.ts";
import { VisitAddendaController } from "./visit-addenda.controller.ts";
import { VisitCorrectionController } from "./visit-correction.controller.ts";
import { VisitTrendsController } from "./visit-trends.controller.ts";
import { ClinicDrugsController } from "./clinic-drugs.controller.ts";

/**
 * The controller only. The services are plain exported functions, for the reason PatientsModule
 * records: the AI tool layer calls them without a Nest container.
 */
@Module({ controllers: [ClinicalController, OpenVisitsController, VisitSectionsController, VisitCorrectionController, VisitAddendaController, DentalPlanController, VisitTrendsController, ClinicDrugsController] })
export class ClinicalModule {}
