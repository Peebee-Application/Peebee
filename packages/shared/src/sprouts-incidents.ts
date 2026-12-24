import type {SproutsDiaryVisit} from "./sprouts-diary.js";
export const sproutsIncidentCategories=["injury_observed","unwell_observed","environment_concern","confidential_safeguarding"] as const;
export type SproutsIncidentCategory=typeof sproutsIncidentCategories[number];
export type SproutsIncidentPriority="attention"|"immediate_attention";
export type SproutsIncidentOutcome="followup_documented"|"school_procedure_completed";
export interface SproutsIncidentRecord {requestId:string;responsibilityRevision:number;roomId:string;category:SproutsIncidentCategory;priority:SproutsIncidentPriority}
export interface SproutsIncidentReport {id:string;visitId:string;schoolId:string;learnerRef:string;category:SproutsIncidentCategory;priority:SproutsIncidentPriority;createdAt:string;reviewedAt:string|null;familyNotice:boolean;completedAt:string|null;outcome:SproutsIncidentOutcome|null;noticeAllowed?:boolean}
export interface SproutsIncidentView {ready:boolean;reports:SproutsIncidentReport[]}
export interface SproutsStaffIncidentView extends SproutsIncidentView {visits:SproutsDiaryVisit[]}
export interface SproutsFamilyIncidentNotice {id:string;schoolId:string;learnerRef:string;category:Exclude<SproutsIncidentCategory,"confidential_safeguarding">;createdAt:string;reviewedAt:string;completedAt:string|null}
export interface SproutsFamilyIncidentView {ready:boolean;notices:SproutsFamilyIncidentNotice[]}
