import type {SchoolClassroomDeliveryProvider} from "./school-private-classroom.js";
/** Institutional platform subscription. Never a learner's course pass or tuition invoice. */
export const ACADEMIC_SCHOOL_STAGES = ["sprouts", "foundations", "academy", "compass"] as const;
export const SCHOOL_DELIVERY_MODELS = ["physical", "virtual", "rotating_hybrid"] as const;
export const SCHOOL_BILLING_MODES = ["institution", "per_student", "hybrid"] as const;
export type AcademicSchoolStage = typeof ACADEMIC_SCHOOL_STAGES[number];
export type SchoolDeliveryModel = typeof SCHOOL_DELIVERY_MODELS[number];
export type SchoolBillingMode = typeof SCHOOL_BILLING_MODES[number];

export interface SchoolSubscriptionPlan {
  id: string;
  name: string;
  stages: AcademicSchoolStage[];
  deliveryModels: SchoolDeliveryModel[];
  mode: SchoolBillingMode;
  periodDays: number;
  trialDays: number;
  graceDays: number;
  baseUgx: number;
  perStudentUgx: number;
  includedStudents: number;
  minimumUgx: number;
  maximumUgx: number | null;
  maxStudents: number;
  enabled: boolean;
  classroomProvider?: SchoolClassroomDeliveryProvider;
  classroomRecordingRetentionDays?: number;
}

export interface SchoolSubscriptionPolicy {
  revision: number;
  enabled: boolean;
  allowSchoolOverrides: boolean;
  allowSandboxSettlement?: boolean;
  allowStaffDesks?: boolean;
  allowSchoolLessonWorkspace?: boolean;
  allowSchoolProgression?: boolean;
  allowSchoolAcademicStatements?: boolean;
  allowSchoolTuition?: boolean;
  allowSchoolTuitionSettlement?: boolean;
  schoolTuitionMaxInstallments?: number;
  schoolTuitionMaxGrossUgx?: number;
  allowCampusProgrammes?: boolean;
  allowCampusResearch?: boolean;
  campusResearchMaxMilestones?: number;
  campusResearchMaxAttempts?: number;
  requireCampusProgramme?: boolean;
  allowSchoolGuardianAccess?: boolean;
  allowSproutsCarePlans?: boolean;
  allowSproutsLearning?: boolean;
  allowSproutsCustomTemplates?: boolean;
  sproutsCustomTemplateLimit?: number;
  sproutsLearningPlanDaysAhead?: number;
  allowSproutsTransport?: boolean;
  allowSproutsHomeTransport?: boolean;
  sproutsTransportMaxChildren?: number;
  allowPrivateSchoolClassroom?: boolean;
  requireSchoolClassroomCommissioning?: boolean;
  schoolClassroomCommissioningValidityDays?: number;
  schoolClassroomEarlyMinutes?: number;
  schoolClassroomRefreshSeconds?: number;
  schoolClassroomMaxParticipants?: number;
  schoolClassroomQuestionLimit?: number;
  schoolClassroomPollLimit?: number;
  plans: SchoolSubscriptionPlan[];
}

export const SCHOOL_SUBSCRIPTION_DEFAULTS: SchoolSubscriptionPolicy = {
  revision: 0, enabled: false, allowSchoolOverrides: false, allowSandboxSettlement: false, allowStaffDesks: false, allowSchoolLessonWorkspace: false, allowSchoolProgression: false, allowSchoolAcademicStatements: false, allowSchoolTuition: false, allowSchoolTuitionSettlement: false, schoolTuitionMaxInstallments: 12, schoolTuitionMaxGrossUgx: 10000000, allowCampusProgrammes: false, allowCampusResearch: false, campusResearchMaxMilestones: 10, campusResearchMaxAttempts: 10, requireCampusProgramme: false, allowSchoolGuardianAccess: false, allowSproutsCarePlans: false, allowSproutsLearning: false, allowSproutsCustomTemplates: false, sproutsCustomTemplateLimit: 100, sproutsLearningPlanDaysAhead: 30, allowSproutsTransport: false, allowSproutsHomeTransport: false, sproutsTransportMaxChildren: 12, allowPrivateSchoolClassroom: false, requireSchoolClassroomCommissioning: false, schoolClassroomCommissioningValidityDays: 90, schoolClassroomEarlyMinutes: 10, schoolClassroomRefreshSeconds: 5, schoolClassroomMaxParticipants: 1000, schoolClassroomQuestionLimit: 5, schoolClassroomPollLimit: 20, plans: [],
};

export interface SchoolSubscriptionEstimate {
  studentCount: number;
  billableStudents: number;
  baseUgx: number;
  studentUgx: number;
  totalUgx: number;
  periodDays: number;
}

/** This is a planning estimate, never a debit, invoice or active entitlement. */
export function estimateSchoolSubscription(plan: SchoolSubscriptionPlan, count: number): SchoolSubscriptionEstimate {
  if (!Number.isSafeInteger(count) || count < 0 || count > plan.maxStudents) throw new RangeError("Student count exceeds the plan's allowed roster.");
  const billableStudents = plan.mode === "institution" ? 0 : Math.max(0, count - plan.includedStudents);
  const baseUgx = plan.mode === "per_student" ? 0 : plan.baseUgx;
  const studentUgx = plan.mode === "institution" ? 0 : billableStudents * plan.perStudentUgx;
  const raw = baseUgx + studentUgx;
  if (!Number.isSafeInteger(raw)) throw new RangeError("Estimate exceeds the safe currency range.");
  const minimumAdjusted = Math.max(plan.minimumUgx, raw);
  const totalUgx = plan.maximumUgx === null ? minimumAdjusted : Math.min(plan.maximumUgx, minimumAdjusted);
  return { studentCount: count, billableStudents, baseUgx, studentUgx, totalUgx, periodDays: plan.periodDays };
}

export type SchoolSubscriptionOffer = {
  id: string; schoolId: string; schoolName: string; environment: "sandbox" | "live";
  revision: number; policyRevision: number; plan: SchoolSubscriptionPlan;
  stage: AcademicSchoolStage; deliveryModel: SchoolDeliveryModel;
  estimate: SchoolSubscriptionEstimate; customized: boolean; countBasis?: "planned" | "sandbox_roster" | "active_roster";
  status: "proposed" | "accepted" | "withdrawn";
  createdAt: string; acceptedAt: string | null;
};
export type SchoolSubscriptionSchool = {
  id: string; name: string; kind: string; stages: AcademicSchoolStage[]; rosterStudents?: number;
};
export type SchoolSubscriptionAdminView = {
  ready: boolean; environment: "live" | "sandbox"; policy: SchoolSubscriptionPolicy;
  schools: SchoolSubscriptionSchool[]; offers: SchoolSubscriptionOffer[];
};
export type SchoolSubscriptionOwnerView = {
  ready: boolean; enabled: boolean; offer: SchoolSubscriptionOffer | null;
};

/** A recurring schedule projection, not an active or paid institution subscription. */
export type SchoolSubscriptionContractPreview = {
 id:string;schoolId:string;offerId:string;offerRevision:number;plan:SchoolSubscriptionPlan;stage:AcademicSchoolStage;deliveryModel:SchoolDeliveryModel;
 status:"scheduled_preview"|"cancelled";revision:number;nextCycle:number;nextDueAt:string;trialEndsAt:string;startedAt:string;cancelledAt:string|null;due:boolean;
};
export type SchoolSubscriptionCyclePreview = {
 id:string;contractId:string;cycleNumber:number;estimate:SchoolSubscriptionEstimate;measuredAt:string;periodStart:string;periodEnd:string;graceUntil:string;
 status:"quoted"|"acknowledged"|"cancelled";revision:number;
 settlementEligible?:boolean;settlement?:SchoolSubscriptionSettlement;settlementPending?:boolean;
};
export type SchoolSubscriptionSettlement = {
 id:string;amountUgx:number;settledAt:string;method:"sandbox_wallet"|"wallet"|"mtn_momo"|"airtel_money"|"card"|"zero_charge";reconciled:boolean;
};
export type SchoolSubscriptionCycleView = {
 ready:boolean;environment?:"live"|"sandbox";enabled:boolean;rosterStudents:number;contracts:SchoolSubscriptionContractPreview[];cycles:SchoolSubscriptionCyclePreview[];
 settlementReady?:boolean;settlementEnabled?:boolean;
};
