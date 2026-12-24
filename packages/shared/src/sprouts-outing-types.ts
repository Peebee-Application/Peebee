export type SproutsOuting={id:string;schoolId:string;visitId:string;learnerRef:string;destinationRef:string;status:"proposed"|"consented"|"outbound"|"returned"|"completed"|"cancelled";revision:number;consentRevoked:boolean;changedAt:string;transport?:{manifestId:string;vehicleRef:string;driverName:string;attendantName:string;status:string;childState:string}};
export type SproutsOutingView={ready:boolean;outings:SproutsOuting[]};
export type SproutsSchoolOutingView=SproutsOutingView&{visits:{visitId:string;learnerRef:string;responsibilityRevision:number}[]};
