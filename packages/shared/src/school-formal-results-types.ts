export type FormalResultReason="initial_mark"|"entry_error"|"moderated_mark"|"appeal_review";
export type FormalResultStaffRow={id:string|null;admissionId:string;learnerRef:string;eligible:boolean;approvedPoints:number|null;pendingPoints:number|null;pendingReason:FormalResultReason|null;revision:number};
export type FormalResultsView={ready:boolean;owner:boolean;teacher:boolean;student:boolean;examiner?:boolean;ended:boolean;rule:{maxPoints:number;passPoints:number|null}|null;rows:(FormalResultStaffRow|{approvedPoints:number})[]};
