import type {SchoolProgressionOutcome} from "./school-progression-types.js";
export type SchoolStatementSnapshot={
 schoolName:string;learnerRef:string;stage:"foundations"|"academy"|"compass";intakeLabel:string;periodRef:string;periodStart:string;periodEnd:string;
 outcome:SchoolProgressionOutcome;finalizedAt:string;passedSubjects:number;subjectCount:number;reviewedCredits:number;minimumCredits:number;
 subjects:{name:string;points:number;maxPoints:number;passed:boolean;credits:number}[];
};
export type SchoolStatementRecord={id:string;version:number;revision:number;status:"proposed"|"released"|"rejected"|"revoked";snapshot:SchoolStatementSnapshot;proposedAt:string;reviewedAt:string|null;revokedAt:string|null};
export type SchoolStatementDesk={ready:boolean;enabled:boolean;owner:boolean;registrar:boolean;eligible:{decisionId:string;decisionRevision:number;snapshot:SchoolStatementSnapshot;exactSnapshot:string}[];records:SchoolStatementRecord[]};
export type MySchoolStatements={ready:boolean;records:SchoolStatementRecord[]};
