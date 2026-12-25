import type { CircleFineRule } from "./clarion-circle-fines.js";
import type { CircleLoanSchedule,CircleLoanPortfolio } from "./clarion-circle-installments.js";
export type CircleFinanceCycle={id:string;name:string;status:"proposed"|"open"|"closing"|"closed"|"cancelled";share_price:number;max_loan_multiple:number;reserve_amount:number;interest_bps:number;loan_term_days:number;pool_balance:number|null;created_at:string;closed_at:string|null};
export type CircleFinanceHolding={user_id:string;shares:number;paid:number};
export type CircleFinanceLoan={installmentCount?:number;schedule?:CircleLoanSchedule|null;id:string;user_id:string;amount:number;reason:string;repaid:number;status:"requested"|"disbursed"|"repaid"|"declined"|"withdrawn";interest_amount:number;term_days:number;due_at:string|null;created_at:string};
export type CircleFinanceCollection={id:string;user_id?:string;kind:"shares"|"repayment";loan_id?:string;amount:number;shares:number;status:"pending"|"confirmed"|"review"|"failed";redirect_url?:string|null;confirmed_at?:string|null};
export type CircleFinanceCollectionInput={requestKey:string;method:"wallet"|"mobile_money";msisdn?:string}&({kind:"shares";shares:number;policyVersion?:string}|{kind:"repayment";loanId:string;amount:number});
export type CircleFinanceDetail={checkoutPolicy?:{mode:"off"|"cash"|"digital"|"both"|null;version:string}|null;fineRules?:CircleFineRule[];fineReserved?:number|null;maxInstallments?:number;portfolio?:CircleLoanPortfolio|null;loanPolicy?:{approvalCount:number;requireLeadership:boolean};overdueLoans?:number;cycle:CircleFinanceCycle;former:boolean;accepted:boolean;role:"admin"|"member";holdings:CircleFinanceHolding[];loans:CircleFinanceLoan[];collections:CircleFinanceCollection[];journal:{id:string;user_id:string;kind:string;amount:number;created_at:string}[];payouts:{user_id:string;amount:number;paid_at:string|null}[];reconciliation:{balanced:boolean|null;pending:number};corrections:{id:string;reference_id:string;user_id:string;note:string;status:string;resolution?:string}[];adjustments:{id:string;correction_id:string;beneficiary_id:string;amount:number;reason:string;status:"proposed"|"released"|"cancelled";proposed_by:string;method:"wallet_reversal"|"sandbox_external_wallet_return"}[];providerChecks:{id:string;collection_id:string;provider:string;expected_amount:number;currency:string;outcome:string;evidence_kind:string;created_at:string}[];reports:{id:string;period:string;pool_balance:number;ledger_balance:number;pending_collections:number;journal_balance:number;pending_amount:number;review_amount:number;open_loans:number;outstanding_principal:number;outstanding_interest:number;unpaid_shareout:number;former_member_principal:number;former_member_outstanding:number;unresolved_corrections:number;created_at:string;note:string}[]};

/** Elected titles are a social mandate, not a financial or meeting permission. */
export const circleElectionOffices=["chair","vice_chair","secretary","treasurer","money_counter","mobilizer"] as const;
export type CircleElectionOffice=(typeof circleElectionOffices)[number];
export type CircleElectionView={
 canStart:boolean;
 offices:{office:CircleElectionOffice;user_id:string;name:string;election_id:string}[];
 history:{id:string;office:CircleElectionOffice;status:"published"|"cancelled"|"invalidated";winner_id:string|null;winner_name:string;finished_at:string}[];
 election:null|{id:string;office:CircleElectionOffice;status:"nominations"|"voting";candidates:{user_id:string;name:string;statement:string}[];electorate:number;cast:number;voted:boolean};
};
