import type { CircleLoanInstallment,CircleLoanSchedule,CircleLoanPortfolio } from "@peebee/shared";
type Loan=Record<string,unknown>;
const timestamp=(value:unknown)=>{
 if(typeof value!=="string")return NaN;
 const s=value.replace(" ","T");
 return Date.parse(/[zZ]$|[+-]\d\d:\d\d$/.test(s)?s:s+"Z");
};
const DAY=86_400_000;
/** Derive the immutable schedule from the exact accepted loan terms and
 * server disbursement timestamp. Confirmed repayments allocate oldest
 * installment first. No late fee, default, debit or write is computed here. */
export function loanSchedule(loan:Loan,count:number,now=Date.now()):CircleLoanSchedule|null{
 if(!["disbursed","repaid"].includes(String(loan.status)))return null;
 const total=Number(loan.amount)+Number(loan.interest_amount),term=Number(loan.term_days);
 const due=timestamp(loan.due_at),disbursed=timestamp(loan.disbursed_at);
 if(!Number.isSafeInteger(total)||total<=0||!Number.isSafeInteger(count)||count<1||count>total||count>term||!Number.isFinite(due)||!Number.isFinite(disbursed))return null;
 let remainingPaid=Math.max(0,Math.min(total,Number(loan.repaid))),overdueAmount=0,remaining=0;
 const installments:CircleLoanInstallment[]=[];
 const base=Math.floor(total/count);
 for(let i=1;i<=count;i++){
  const amount=i===count?total-base*(count-1):base;
  const dueMs=i===count?due:disbursed+Math.ceil(term*i/count)*DAY;
  const paid=Math.min(amount,remainingPaid);remainingPaid-=paid;const outstanding=amount-paid;
  const state=outstanding===0?"paid":dueMs<now?"overdue":"upcoming";
  if(state==="overdue")overdueAmount+=outstanding;
  remaining+=outstanding;
  installments.push({number:i,amount,paid,remaining:outstanding,dueAt:new Date(dueMs).toISOString(),state});
 }
 return {count,installments,overdueAmount,remaining};
}
export function loanPortfolio(loans:(Loan&{schedule:CircleLoanSchedule|null})[]):CircleLoanPortfolio{
 const result:CircleLoanPortfolio={originatedCount:0,activeCount:0,repaidCount:0,overdueCount:0,principalOriginated:0,contractualInterest:0,confirmedRepayments:0,outstandingPrincipal:0,outstandingInterest:0,overdueAmount:0,months:[]};
 const months=new Map<string,CircleLoanPortfolio["months"][number]>();
 for(const l of loans){
  if(!["disbursed","repaid"].includes(String(l.status)))continue;
  const amount=Number(l.amount),interest=Number(l.interest_amount),paid=Number(l.repaid),principal=Math.max(0,amount-paid),outstanding=Math.max(0,amount+interest-paid);
  result.originatedCount++;result.principalOriginated+=amount;result.contractualInterest+=interest;result.confirmedRepayments+=paid;
  result.outstandingPrincipal+=principal;result.outstandingInterest+=outstanding-principal;
  if(l.status==="repaid")result.repaidCount++;else result.activeCount++;
  if(l.schedule?.overdueAmount){result.overdueCount++;result.overdueAmount+=l.schedule.overdueAmount;}
  const ms=timestamp(l.disbursed_at);if(!Number.isFinite(ms))continue;
  const month=new Date(ms).toISOString().slice(0,7),row=months.get(month)??{month,originatedCount:0,principal:0,contractualInterest:0,confirmedRepayments:0,outstandingAmount:0};
  row.originatedCount++;row.principal+=amount;row.contractualInterest+=interest;row.confirmedRepayments+=paid;row.outstandingAmount+=outstanding;months.set(month,row);
 }
 result.months=[...months.values()].sort((a,b)=>a.month.localeCompare(b.month));
 return result;
}
