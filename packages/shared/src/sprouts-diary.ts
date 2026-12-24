export const sproutsRoutineOutcomes={
 meal:["all","some","declined"],hydration:["offered","drank","declined"],nap:["started","ended","rested"],hygiene:["completed","assisted"],activity:["participated","observed","adapted"],
} as const;
export type SproutsRoutineCategory=keyof typeof sproutsRoutineOutcomes;
export interface SproutsDiaryEntry {id:string;visitId:string;schoolId:string;learnerRef:string;category:SproutsRoutineCategory;outcome:string|null;recordedAt:string;correctedAt:string|null}
export interface SproutsDiaryView {ready:boolean;entries:SproutsDiaryEntry[]}
export interface SproutsDiaryVisit {visitId:string;schoolId:string;learnerRef:string;responsibilityRevision:number;roomId:string;roomRef:string}
export interface SproutsStaffDiaryView extends SproutsDiaryView {visits:SproutsDiaryVisit[]}
export interface SproutsRoutineRecord {requestId:string;responsibilityRevision:number;roomId:string;category:SproutsRoutineCategory;outcome:string}
export type SproutsDiaryCorrectionReason="entry_error"|"duplicate"|"wrong_routine";
