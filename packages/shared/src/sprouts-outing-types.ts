export type SproutsOuting={id:string;schoolId:string;visitId:string;learnerRef:string;destinationRef:string;status:"proposed"|"consented"|"outbound"|"returned"|"completed"|"cancelled";revision:number;consentRevoked:boolean;changedAt:string};
export type SproutsOutingView={ready:boolean;outings:SproutsOuting[]};
export type SproutsSchoolOutingView=SproutsOutingView&{visits:{visitId:string;learnerRef:string;responsibilityRevision:number}[]};
