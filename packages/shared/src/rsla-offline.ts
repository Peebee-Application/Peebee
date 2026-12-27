export type StageOfflineKind="cash_contribution"|"cash_repayment"|"enrollment";
export type StageOfflineFlags=Record<StageOfflineKind,boolean>;
export type StageOfflineCycle={id:string;start_date:string;end_date:string;share_price:number;interest_rate:number;loanable_contribution_multiple:number;max_loan_duration_months:number;snapshot:string};
export type StageOfflineBootstrap={
 environment:"sandbox";ownerUserId:string;stageId:string;stageName:string;cycle:StageOfflineCycle|null;checkoutPolicy?:{mode:"off"|"cash"|"digital"|"both"|null;version:string}|null;
 flags:StageOfflineFlags;loans:{id:string;remaining:number}[];canReview:boolean;
 prospects:{id:string;status:string;target_name:string;submitted_by_me:number;target_is_me:number;contact_verified:number;created_at:string}[];
};
type Base={uuid:string;ownerUserId:string;stageId:string;cycleId:string;cycleSnapshot:string};
export type StageOfflineIntent=Base&(
 {kind:"cash_contribution";policyVersion?:string;shares:number;amountUgx:number;handoverReference:string}|
 {kind:"cash_repayment";loanId:string;amountUgx:number;handoverReference:string}|
 {kind:"enrollment";accountCode:string});
export type StageOfflineReceipt={id:string;state:string;replay:boolean};
export type StageOfflineInvitation={id:string;stage_id:string;stage_name:string;area:string|null;status:"invited"|"accepted"|"declined";cycle_snapshot:string;start_date:string;end_date:string;share_price:number;interest_rate:number;loanable_contribution_multiple:number;max_loan_duration_months:number;terms_current:number};
