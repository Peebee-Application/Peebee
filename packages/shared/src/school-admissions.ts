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
  calendar?:SchoolCalendarView;
  staffRole?:"registrar";
};

/** Academic scheduling pilot, not a live classroom or actual attendance record. */
export type AcademicTimetableStage = "foundations"|"academy"|"compass";
export type AcademicTimetableCohort = {id:string;classId:string;stage:AcademicTimetableStage;deliveryModel:SchoolDeliveryModel;cohortRef:string;revision:number;students:number};
export type AcademicTimetableMember = {id:string;cohortId:string;admissionId:string;learnerRef:string;revision:number;status:"active"|"removed";enrolled:boolean};
export type AcademicAttendanceMode = "onsite"|"online";
export type AcademicSessionKind = "lesson"|"exam"|"activity"|"practical";
export type AcademicSessionCohort = {cohortId:string;revision:number;expectedStudents:number;attendance:AcademicAttendanceMode};
export type AcademicTimetableSession = {id:string;classId:string;stage:AcademicTimetableStage;sessionRef:string;kind:AcademicSessionKind;startsAt:string;endsAt:string;roomId:string|null;onsiteSeats:number;onlineSeats:number;status:"scheduled"|"cancelled";revision:number;cohorts:AcademicSessionCohort[]};
export type AcademicTimetableView = {
 ready:boolean;capacity:{onsiteLimit:number;revision:number};staffRole?:"academic_coordinator";
 classes:{id:string;name:string;stage:AcademicTimetableStage;capacity:number}[];
 admissions:{id:string;learnerRef:string;stage:AcademicTimetableStage;deliveryModel:SchoolDeliveryModel;termLabel:string}[];
 rooms:{id:string;roomRef:string;capacity:number;status:"active"|"closed";revision:number}[];
 cohorts:AcademicTimetableCohort[];members:AcademicTimetableMember[];sessions:AcademicTimetableSession[];
};

/** Calendar dates are UTC civil dates. Each school defines its own verified calendar. */
export type SchoolAcademicPeriodKind = "care_cycle"|"term"|"semester"|"custom";
export type SchoolCalendarIntake = {
 id:string;stage:AcademicSchoolStage;periodKind:SchoolAcademicPeriodKind;periodRef:string;intakeLabel:string;
 periodStart:string;periodEnd:string;applicationOpen:string;applicationClose:string;reportingDate:string;
 status:"open"|"closed";revision:number;acceptingApplications:boolean;periodEnded:boolean;
};
export type SchoolCalendarIntakeInput = Omit<SchoolCalendarIntake,"id"|"status"|"revision"|"acceptingApplications"|"periodEnded">;
export type SchoolCalendarView = {
 ready:boolean;required:boolean;policyRevision:number;intakes:SchoolCalendarIntake[];unmatchedActiveAdmissions:number;
};

export type SchoolStaffRole="registrar"|"bursar"|"academic_coordinator"|"examiner";
export type SchoolStaffAppointment={id:string;schoolId:string;schoolName:string;accountId:string;role:SchoolStaffRole;status:"invited"|"accepted"|"verified"|"revoked";revision:number;eligible:boolean};
export type SchoolStaffAppointmentsView={ready:boolean;enabled:boolean;appointments:SchoolStaffAppointment[]};

export type SchoolExaminerSession={id:string;classId:string;stage:AcademicTimetableStage;sessionRef:string;startsAt:string;endsAt:string;pendingCount:number};
export type SchoolExaminerView={ready:boolean;sessions:SchoolExaminerSession[]};
