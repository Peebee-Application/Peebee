import type { CircleFineRule } from "./clarion-circle-fines.js";
export type CircleOfflineFeature="cash_contribution"|"cash_repayment"|"enrollment";
type OfflineScope={uuid:string;ownerUserId:string;circleId:string;cycleId:string};
type OfflineCash={amountUgx:number;handoverReference:string};
export type CircleOfflineIntent=OfflineScope & ({kind:"cash_contribution";policyVersion?:string}&OfflineCash | {kind:"cash_repayment";loanId:string}&OfflineCash | {kind:"enrollment";accountCode:string});
export type CircleOfflineFlags=Record<CircleOfflineFeature,boolean>;
export type CircleOfflineBootstrap={environment:"sandbox";circleId:string;circleName:string;ownerUserId:string;cycleId:string|null;cycleName:string|null;checkoutPolicy?:{mode:"off"|"cash"|"digital"|"both"|null;version:string}|null;flags:CircleOfflineFlags;loans:string[];maxCash:number;canReview:boolean;enrollments:{id:string;status:string;target_name:string;submitted_by_me:number;contact_verified:number;invitation_status:string|null;review_note:string|null}[]};
export type CircleOfflineReceipt={id:string;state:string;replay:boolean};
export type CircleEnrollmentRules={fineRules?:CircleFineRule[];maxInstallments?:number;cycleId:string;name:string;available:boolean;sharePrice:number;maxLoanMultiple:number;reserveAmount:number;interestBps:number;loanTermDays:number;approvalCount:number;requireLeadership:boolean};
