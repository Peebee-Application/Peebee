export type CircleLoanInstallment={number:number;amount:number;paid:number;remaining:number;dueAt:string;state:"paid"|"upcoming"|"overdue"};
export type CircleLoanSchedule={count:number;installments:CircleLoanInstallment[];overdueAmount:number;remaining:number};
export type CircleLoanPortfolio={
 originatedCount:number;activeCount:number;repaidCount:number;overdueCount:number;principalOriginated:number;contractualInterest:number;
 confirmedRepayments:number;outstandingPrincipal:number;outstandingInterest:number;overdueAmount:number;
 months:{month:string;originatedCount:number;principal:number;contractualInterest:number;confirmedRepayments:number;outstandingAmount:number}[];
};
