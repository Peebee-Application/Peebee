export type SproutsRollCallItem={drillId:string;visitId:string;schoolId:string;learnerRef:string;responsibilityRevision:number;checkedAt:string|null;currentCheck:boolean;eligible:boolean};
export type SproutsRollCallView={ready:boolean;drill:{id:string;status:"open"|"completed"|"abandoned";openedAt:string;closedAt:string|null;newVisits:boolean}|null;roster:SproutsRollCallItem[]};
export type SproutsStaffRollCallView={ready:boolean;roster:SproutsRollCallItem[]};
