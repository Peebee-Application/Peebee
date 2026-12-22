"use client";

import type { StageDetail, StageLoan,StageInstallmentTerms,StageInstallmentFlags,StageReminderPreview } from "@peebee/shared";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { rslaIntentKey, clearRslaIntentKey } from "../../../../lib/rsla-intent";
import { api, errorMessage } from "../../../../lib/api";
import { formatUgx } from "../../../../lib/order-display";
import { useAuth } from "../../../../lib/auth-context";

const STATUS_LABEL: Record<StageLoan["status"], string> = {
  pending: "Awaiting votes",
  approved: "Approved — collect it",
  rejected: "Rejected",
  disbursed: "Disbursed",
  repaid: "Repaid",
  defaulted: "Defaulted",
};

export default function StageLoanPage() {
  const params = useParams<{ id: string }>();
  const stageId = params.id;
  const router = useRouter();
  const { user } = useAuth();
  const [detail, setDetail] = useState<StageDetail | null>(null);
  const [loans, setLoans] = useState<StageLoan[]>([]);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flags,setFlags]=useState<StageInstallmentFlags>({schedule:false,reminders:false});
  const [count,setCount]=useState("1"),[preview,setPreview]=useState<{terms:StageInstallmentTerms;consent:string}|null>(null),[consented,setConsented]=useState(false),[useSchedule,setUseSchedule]=useState(false);
  const [reminder,setReminder]=useState<StageReminderPreview|null>(null),[reminderEnabled,setReminderEnabled]=useState(false),[leadDays,setLeadDays]=useState("3");
  useEffect(()=>{let active=true;api.getStageInstallmentOptions(stageId).then(v=>{if(active)setFlags(v.flags);return api.getStageReminderPreview(stageId);}).then(v=>{if(active&&v){setReminder(v);setReminderEnabled(v.enabled&&v.available);setLeadDays(String(v.leadDays));}}).catch(()=>{});return()=>{active=false;};},[stageId,user?.id]);
  async function getPreview(){setError(null);try{const v=await api.previewStageInstallments(stageId,{amount:Number(amount),count:Number(count)});setPreview(v);setConsented(false);}catch(e){setError(errorMessage(e));}}
  async function saveReminder(){try{await api.setStageReminderPreview(stageId,{enabled:reminderEnabled,leadDays:Number(leadDays)});setReminder(await api.getStageReminderPreview(stageId));}catch(e){setError(errorMessage(e));}}

  const load=useCallback(async()=>{
    const [d,l]=await Promise.all([api.getStage(stageId),api.getStageLoans(stageId)]);
    setDetail(d);setLoans(l.loans);
  },[stageId]);

  useEffect(()=>{
    let active=true;
    Promise.all([api.getStage(stageId),api.getStageLoans(stageId)]).then(([d,l])=>{
      if(active){setDetail(d);setLoans(l.loans);}
    }).catch(err=>{if(active)setError(errorMessage(err));});
    return()=>{active=false;};
  },[stageId,user?.id]);

  // Whether this rider's role is named anywhere in the cycle's approval
  // workflow — covers the officer roles above and, when the group admin has
  // added it, a "member" approver pool any regular member can vote through.
  const canVote = detail ? detail.approvalWorkflow.some((w) => w.role === detail.myRole) : false;

  async function requestLoan(e: React.FormEvent) {
    e.preventDefault();
    const value = Number(amount);
    if (!value || value <= 0) return;
    setBusy(true);
    setError(null);
    try {
      const scope = `loan:${user?.id}:${stageId}`;
      if(useSchedule&&(!preview||!consented||preview.terms.principal!==value||preview.terms.count!==Number(count))){setError("Review and accept the exact schedule first.");return;}
      const payload = { amount:value,reason:reason.trim()||undefined,...(useSchedule&&preview?{numberOfInstallments:preview.terms.count,scheduleConsent:preview.consent}:{}) };
      await api.requestStageLoan(stageId,{...payload,idempotencyKey:rslaIntentKey(scope,payload)});
      clearRslaIntentKey(scope);
      setAmount("");
      setReason("");setPreview(null);setConsented(false);setUseSchedule(false);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function vote(loanId: string, status: "approved" | "rejected") {
    try {
      await api.voteStageLoan(loanId, { status });
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function recordHandover(loanId:string) {
    try { await api.recordStageLoanHandover(loanId); await load(); }
    catch(err) { setError(errorMessage(err)); }
  }

  async function confirmReceived(loanId: string) {
    try {
      await api.confirmStageLoanDisbursement(loanId);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="space-y-5 px-4 pb-6 pt-4">
      <h1 className="text-xl font-bold text-ink">Loans</h1>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <form onSubmit={requestLoan} className="home-card space-y-3">
        <p className="text-sm font-semibold text-ink">Request a loan</p>
        <input
          inputMode="numeric"
          value={amount}
          onChange={(e) => {setAmount(e.target.value.replace(/[^\d]/g, ""));setPreview(null);setConsented(false);}}
          placeholder="Amount (UGX)"
          className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold"
        />
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Reason (optional)"
          className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold"
        />
        {detail?.cycle && (
          <p className="text-xs text-ink-500">
            Max up to your savings × {detail.cycle.loanable_contribution_multiple}, interest {detail.cycle.interest_rate}%.
          </p>
        )}
        {flags.schedule&&<div className="space-y-2"><label className="flex gap-2 text-sm"><input type="checkbox" checked={useSchedule} onChange={e=>{setUseSchedule(e.target.checked);setPreview(null);setConsented(false);}}/>Request an agreed installment schedule</label>{useSchedule&&<><label className="block text-xs">Number of installments<input aria-label="Number of installments" inputMode="numeric" value={count} onChange={e=>{setCount(e.target.value.replace(/[^\d]/g,""));setPreview(null);setConsented(false);}} className="w-full rounded-xl border p-2"/></label><button type="button" className="rounded-full border px-3 py-2 text-sm" onClick={()=>void getPreview()}>Preview exact terms</button>{preview&&<div className="space-y-1 text-xs"><p>Principal {formatUgx(preview.terms.principal)} · Total {formatUgx(preview.terms.total)} · {preview.terms.interestRate}% interest</p><p>Due dates are counted from actual confirmed receipt, not your request date.</p>{preview.terms.items.map(i=><p key={i.month}>Month {i.month}: {formatUgx(i.amount)}</p>)}<label className="flex gap-2"><input type="checkbox" checked={consented} onChange={e=>setConsented(e.target.checked)}/>I accept these exact repayment terms and oldest-installment-first allocation.</label></div>}</>}</div>}
        <button
          type="submit"
          disabled={busy || !amount || (useSchedule&&(!preview||!consented))}
          className="min-h-11 w-full rounded-full bg-gold px-4 text-sm font-bold text-ink-gold disabled:opacity-60"
        >
          {busy ? "Sending…" : "Request loan"}
        </button>
      </form>

      {reminder&&<section className="home-card space-y-2"><h2 className="text-sm font-bold">My private reminder preview</h2><p className="text-xs">In-app preview only. No messages are sent.</p>{!reminder.available&&<p className="text-xs">New reminder previews are disabled by Admin.</p>}<label className="flex gap-2 text-xs"><input type="checkbox" checked={reminderEnabled} disabled={!reminder.available&&!reminderEnabled} onChange={e=>setReminderEnabled(e.target.checked)}/>Enable my reminder preview</label><label className="block text-xs">Days before due<input aria-label="Days before due" inputMode="numeric" value={leadDays} onChange={e=>setLeadDays(e.target.value)} className="w-full rounded-xl border p-2"/></label><button className="rounded-full border px-3 py-2 text-xs" onClick={()=>void saveReminder()}>Save reminder preference</button>{reminder.preview.map(r=><p className="text-xs" key={r.loanId}>{r.due} · {formatUgx(r.remaining)} remaining · {r.state}</p>)}</section>}
      <div className="space-y-2">
        {loans.map((loan) => (
          <div key={loan.id} className="home-card space-y-2 !py-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-ink">{loan.member_name}</span>
              <span className="rounded-full bg-[rgb(var(--surface-muted))] px-2 py-0.5 text-xs font-semibold text-ink-500">
                {STATUS_LABEL[loan.status]}
              </span>
            </div>
            <p className="text-lg font-extrabold text-ink">{formatUgx(loan.amount)}</p>
            {loan.confirmed_repaid!==undefined&&["disbursed","defaulted","repaid"].includes(loan.status)&&<p className="text-xs">Confirmed repayments {formatUgx(loan.confirmed_repaid)} · Amount remaining {formatUgx(Math.max(0,loan.total_repayment-loan.confirmed_repaid))}</p>}
            {loan.installmentSchedule&&<section className="space-y-1 text-xs"><p className="font-bold">Agreed installment schedule</p>{loan.installmentSchedule.items.map(i=><div key={i.month} className="flex justify-between gap-2"><span>{i.due??"Month "+i.month} · {i.state.replaceAll("_"," ")}</span><span>{formatUgx(i.remaining)} remaining</span></div>)}</section>}
            {loan.reason && <p className="text-xs text-ink-500">{loan.reason}</p>}

            {loan.status === "pending" && canVote && loan.member_id !== user?.id && (
              <div className="flex gap-2 pt-1">
                <button
                  onClick={() => vote(loan.id, "approved")}
                  className="flex-1 rounded-full bg-green py-2 text-xs font-bold text-white"
                >
                  Approve
                </button>
                <button
                  onClick={() => vote(loan.id, "rejected")}
                  className="flex-1 rounded-full border border-[var(--border-faint)] py-2 text-xs font-bold text-red-600"
                >
                  Reject
                </button>
              </div>
            )}

            {loan.status === "approved" && !loan.handover_recorded && loan.member_id !== user?.id && detail?.financeReviewAvailable && detail.myRole !== "member" && (
              <button className="min-h-10 w-full rounded-full bg-gold text-xs font-bold text-ink-gold" onClick={()=>recordHandover(loan.id)}>Confirm actual external handover</button>
            )}
            {loan.status === "approved" && loan.member_id === user?.id && !loan.handover_recorded && detail?.financeReviewAvailable && <p className="text-xs text-ink-500">An independent officer must record the actual handover before you confirm receipt.</p>}
            {loan.status === "approved" && loan.member_id === user?.id && (loan.handover_recorded || !detail?.financeReviewAvailable) && (
              <button
                onClick={() => confirmReceived(loan.id)}
                className="min-h-10 w-full rounded-full bg-gold text-xs font-bold text-ink-gold"
              >
                Confirm I received it
              </button>
            )}

            {["disbursed", "defaulted"].includes(loan.status) && loan.member_id === user?.id && (
              <a
                href={`/savings/${stageId}/loan/${loan.id}/repay`}
                className="block min-h-10 w-full rounded-full border border-[var(--border-faint)] py-2.5 text-center text-xs font-bold text-ink"
              >
                Repay
              </a>
            )}
          </div>
        ))}
      </div>

      <button type="button" onClick={() => router.back()} className="w-full py-2 text-center text-xs font-semibold text-ink-500">
        Back
      </button>
    </div>
  );
}
