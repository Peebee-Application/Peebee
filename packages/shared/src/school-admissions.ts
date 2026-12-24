import type { AcademicSchoolStage, SchoolDeliveryModel } from "./school-subscriptions.js";
export type SchoolPilotReadiness = {
  schoolId: string; revision: number; countryCode: string; campusLabel: string;
  stages: AcademicSchoolStage[]; deliveryModels: SchoolDeliveryModel[]; enrolmentLimit: number;
  status: "candidate" | "pilot_approved" | "paused"; reviewedAt: string;
};
export type AcademicAdmissionStatus = "applied" | "enrolled" | "declined" | "withdrawn" | "completed";
export type AcademicAdmission = {
  id: string; learnerRef: string; stage: AcademicSchoolStage; deliveryModel: SchoolDeliveryModel;
  termLabel: string; status: AcademicAdmissionStatus; revision: number; updatedAt: string;
};
export type SchoolAdmissionsView = {
  ready: boolean; profile: SchoolPilotReadiness | null; admissions: AcademicAdmission[];
  activeStudents: number; subscriptionAcknowledged: boolean; planningEnabled: boolean;
};
