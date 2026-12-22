export type CircleFineRule={id:string;label:string;amount_ugx:number};
export type CircleFineRuleInput={label:string;amountUgx:number};
export type CircleFineCase={id:string;member_id:string;rule_id:string;label:string;amount_ugx:number;created_by:string;case_reference:string;evidence:string;review_round:number;status:"proposed"|"assessed"|"rejected"|"disputed"|"waived"|"paid"|"paid_disputed"|"refund_authorized"|"refunded";created_at:string;dispute_note:string|null;payment_id:string|null;payment_status:"pending"|"confirmed"|"review"|"failed"|null;vote_count:number};
export type CircleFineView={rules:CircleFineRule[];cases:CircleFineCase[];canPropose:boolean;admin:boolean;former:boolean};
export type CircleFineReceipt={id:string;status:"pending"|"confirmed"|"review"|"failed";amount:number;method:"wallet"|"mobile_money";redirect_url:string|null};
