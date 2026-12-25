export const SCHOOL_TUITION_CATEGORIES=["tuition","meals","transport","materials","activities","examination"] as const;
export type SchoolTuitionCategory=typeof SCHOOL_TUITION_CATEGORIES[number];
export type SchoolTuitionPayerKind="student"|"academic_guardian"|"sprouts_guardian";
export type SchoolTuitionCandidate={admissionId:string;learnerRef:string;termLabel:string;stage:string;deliveryModel:string;payerKind:SchoolTuitionPayerKind;payerLinkId:string;payerId:string};
export type SchoolTuitionRecord={id:string;revision:number;status:"proposed"|"issued"|"rejected"|"void";schoolName:string;learnerRef:string;termLabel:string;stage:string;deliveryModel:string;category:SchoolTuitionCategory;label:string;grossUgx:number;waiverUgx:number;netUgx:number;waiverReason:string;dueDay:string;payerKind:SchoolTuitionPayerKind;issuedAt:string|null;voidedAt:string|null};
export type SchoolTuitionDesk={ready:boolean;enabled:boolean;owner:boolean;bursar:boolean;maxGrossUgx:number;candidates:SchoolTuitionCandidate[];records:(SchoolTuitionRecord&{payerId:string})[]};
export type SchoolTuitionDraft={admissionId:string;payerKind:SchoolTuitionPayerKind;payerLinkId:string;category:SchoolTuitionCategory;label:string;grossUgx:number;waiverUgx:number;waiverReason:string;dueDay:string;confirmed:true};
