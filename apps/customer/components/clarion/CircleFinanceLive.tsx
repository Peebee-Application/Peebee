"use client";
import { useCallback,useEffect,useRef,useState } from "react";
import type { CircleFinanceCycle,CircleFinanceDetail,CircleFinanceCollectionInput,CircleFinanceCollection,ClarionCircleMemberView } from "@peebee/shared";
import { api,errorMessage } from "../../lib/api";
import { CHECKOUT_METHODS,CheckoutMethodCards,type CheckoutMethod } from "../CheckoutMethodCards";
import { useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
const money=(amount:number)=>"UGX "+Number(amount).toLocaleString("en-UG");
const methods=CHECKOUT_METHODS.filter(m=>m.id==="wallet"||m.id==="mobile_money");
export type FinancePanel="summary"|"shares"|"loan";
export function CircleFinanceLive({circleId,userId,members,panel,onPanel}:{circleId:string;userId:string;members:ClarionCircleMemberView[];panel:FinancePanel;onPanel:(panel:FinancePanel)=>void}){
 const [cycles,setCycles]=useState<CircleFinanceCycle[]>([]);
 const [selected,setSelected]=useState("");
 const [detail,setDetail]=useState<CircleFinanceDetail|null>(null);
 const [role,setRole]=useState<"admin"|"member">("member");
 const [available,setAvailable]=useState<boolean|null>(null);
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState("");
 const [error,setError]=useState("");
 const [name,setName]=useState("");
 const [price,setPrice]=useState("");
 const [multiple,setMultiple]=useState("2");
 const [reserve,setReserve]=useState("0");
 const [interest,setInterest]=useState("0");
 const [term,setTerm]=useState("30");
 const [shares,setShares]=useState("1");
 const [amount,setAmount]=useState("");
 const [reason,setReason]=useState("");
 const [method,setMethod]=useState<CheckoutMethod>("wallet");
 const [phone,setPhone]=useState("");
 const [repayLoan,setRepayLoan]=useState("");
 const [preparedSlot,setPreparedSlot]=useState<{key:string;value:CircleFinanceCollectionInput|null}|null>(null);
 const sequence=useRef(0);
 const invalidate=useCallback(()=>{sequence.current++;},[]);
 const [receipt,setReceipt]=useState<CircleFinanceCollection|null>(null);
 const [correction,setCorrection]=useState("");
 const [note,setNote]=useState("");
 const [period,setPeriod]=useState(new Date().toISOString().slice(0,7));
 const [requestKey,setRequestKey]=useState("");
 const getName=(id:string)=>members.find(m=>m.userId===id)?.displayName??(id===userId?"You":"Member");
 const reload=useCallback(async()=>{
   const revision=++sequence.current;
   const list=await api.circleFinanceList(circleId);
   const current=list.cycles.find(c=>c.id===selected)??list.cycles.find(c=>c.status!=="closed"&&c.status!=="cancelled")??list.cycles[0];
   const next=current?await api.circleFinanceDetail(circleId,current.id):null;
   if(revision!==sequence.current)return;
   setAvailable(true);setCycles(list.cycles);setRole(list.role);setSelected(current?.id??"");setDetail(next);
 },[circleId,selected]);
 useEffect(()=>{let active=true;void Promise.resolve().then(()=>active?reload():undefined).catch(e=>{if(active){setAvailable(false);setError(errorMessage(e));}});return()=>{active=false;invalidate();};},[reload,invalidate]);
 const storeKey="circle-payment:"+circleId+":"+selected+":"+userId;
 const prepared=preparedSlot?.key===storeKey?preparedSlot.value:null;
 const setPrepared=(value:CircleFinanceCollectionInput|null)=>setPreparedSlot({key:storeKey,value});
 useEffect(()=>{let active=true;void Promise.resolve().then(()=>{if(!active||!selected)return;try{const pending=sessionStorage.getItem(storeKey);setPreparedSlot({key:storeKey,value:pending?JSON.parse(pending):null});}catch{setPreparedSlot({key:storeKey,value:null});}});return()=>{active=false;};},[selected,storeKey]);
 async function run(fn:()=>Promise<void>,refresh=true){setBusy(true);setError("");try{await fn();if(refresh)await reload();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}
 const cycle=detail?.cycle.id===selected?detail.cycle:null;
 const own=detail?.holdings.find(h=>h.user_id===userId);
 const loan=detail?.loans.find(l=>l.id===repayLoan);
 const shareCount=Number(shares);
 const paymentAmount=repayLoan?Number(amount):shareCount*(cycle?.share_price??0);
 function prepare(){
   if(!cycle||!Number.isSafeInteger(paymentAmount)||paymentAmount<=0||(!repayLoan&&!Number.isSafeInteger(shareCount))||method==="cash"||method==="card")return;
   const payment:CircleFinanceCollectionInput={requestKey:crypto.randomUUID(),method, ...(method==="mobile_money"?{msisdn:phone}:{}),...(repayLoan?{kind:"repayment" as const,loanId:repayLoan,amount:paymentAmount}:{kind:"shares" as const,shares:shareCount})};
   sessionStorage.setItem(storeKey,JSON.stringify(payment));setPrepared(payment);setReceipt(null);
 }
 async function confirmPayment(){
   if(!prepared||!selected)return;
   await run(async()=>{const next=await api.circleFinanceCollect(circleId,selected,prepared);setReceipt(next);if(next.status==="confirmed"||next.status==="failed"){sessionStorage.removeItem(storeKey);setPrepared(null);}setNotice(next.status==="confirmed"?"Payment confirmed. Your statement is updated.":"Payment "+next.status+". Check status before trying again.");});
 }
 async function check(id:string){await run(async()=>{const next=await api.circleFinanceCheck(circleId,selected,id);setReceipt(next);if(next.status==="confirmed"||next.status==="failed"){sessionStorage.removeItem(storeKey);setPrepared(null);}setNotice("Payment "+next.status+".");});}
 const reviewedAmount=prepared?.kind==="shares"?prepared.shares*(cycle?.share_price??0):prepared?.kind==="repayment"?prepared.amount:0;
 useRegisterNavPrimaryAction(prepared&&detail?.accepted&&cycle?.status==="open"&&panel!=="summary"&&!receipt?{label:"Confirm payment",detail:money(reviewedAmount),confirmation:true,disabled:busy,busy,onClick:confirmPayment}:null,6);
 if(available===null)return <p className="clr-meeting-muted">Loading Circle finances…</p>;
 if(!available)return <section className="clm-panel"><strong>Circle finance</strong><p className="clr-meeting-muted">Financial transactions are not available yet.</p>{error&&<small>{error}</small>}<button className="clr-btn" onClick={()=>void reload().catch(e=>setError(errorMessage(e)))}>Try again</button></section>;
 return <section className="clm-panel" aria-label="Circle finances">
 <div className="clm-hero-row"><strong>My shares & loans</strong><button className="clr-btn" type="button" onClick={()=>onPanel("summary")}>Statement</button></div>
 {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
 {cycles.length>0&&<label>Cycle<select value={selected} onChange={e=>{setSelected(e.target.value);setReceipt(null);setRepayLoan("");}}>{cycles.map(c=><option value={c.id} key={c.id}>{c.name} · {c.status}</option>)}</select></label>}
 {role==="admin"&&!cycles.some(c=>c.status!=="closed"&&c.status!=="cancelled")&&<form className="clm-stack" onSubmit={e=>{e.preventDefault();void run(async()=>{const c=await api.circleFinanceCreate(circleId,{name,sharePrice:Number(price),maxLoanMultiple:Number(multiple),reserveAmount:Number(reserve),interestBps:Math.round(Number(interest)*100),loanTermDays:Number(term)});setSelected(c.id);setNotice("Cycle rules proposed. Two officers must approve before opening.");},false);}}>
 <label>Cycle name<input required value={name} onChange={e=>setName(e.target.value)}/></label><label>Price per share (UGX)<input required type="number" min="1" value={price} onChange={e=>setPrice(e.target.value)}/></label><label>Maximum loan as a multiple of paid shares<input required type="number" min="1" max="10" value={multiple} onChange={e=>setMultiple(e.target.value)}/></label><label>Minimum liquidity reserve (UGX)<input required type="number" min="0" value={reserve} onChange={e=>setReserve(e.target.value)}/></label><label>One-time interest per loan (%)<input type="number" min="0" max="100" step="0.01" value={interest} onChange={e=>setInterest(e.target.value)}/></label><label>Repayment term (days)<input type="number" min="1" max="365" value={term} onChange={e=>setTerm(e.target.value)}/></label><button className="ph-primary" disabled={busy}>Propose new cycle</button></form>}
 {cycle&&detail&&<>
 <div className="clm-agenda-card"><strong>{cycle.name}</strong><span>{cycle.status} · {money(cycle.share_price)} per share</span><span>{own?.shares??0} shares · {money(own?.paid??0)} paid</span><small>Digital Circle funds available: {money(cycle.pool_balance)} · {detail.reconciliation.balanced?"Ledger reconciled":"Reconciliation required"}</small></div>
 {cycle.status==="proposed"&&<div className="clm-agenda-card"><strong>Proposed cycle rules</strong><span>{money(cycle.share_price)} per share, {cycle.interest_bps/100}% one-time interest, {cycle.loan_term_days} days to repay, {cycle.max_loan_multiple}× maximum loan, {money(cycle.reserve_amount)} reserve.</span>{role==="admin"&&<div className="clm-hero-row"><button className="clr-btn" disabled={busy} onClick={()=>void run(async()=>{await api.circleFinanceVoteOpen(circleId,selected);setNotice("Cycle approval recorded.");})}>Approve rules</button><button className="clr-btn" disabled={busy} onClick={()=>void run(async()=>{await api.circleFinanceOpen(circleId,selected);setNotice("Cycle is open.");})}>Open cycle</button><button className="clr-btn" disabled={busy} onClick={()=>void run(async()=>{await api.circleFinanceCancelProposal(circleId,selected);setNotice("Proposal cancelled; no funds moved.");})}>Cancel proposal</button></div>}</div>}
 {!detail.accepted&&cycle.status==="open"&&<div className="clm-agenda-card"><strong>Review cycle rules before joining its finances</strong><span>{money(cycle.share_price)} per share; loans up to {cycle.max_loan_multiple}× paid shares; minimum reserve {money(cycle.reserve_amount)}; {cycle.interest_bps/100}% one-time interest and {cycle.loan_term_days} days to repay. Loans need two independent approvals. Share-out follows confirmed holdings at closure.</span><button className="clr-btn" disabled={busy} onClick={()=>void run(async()=>{await api.circleFinanceAccept(circleId,selected);setNotice("Cycle rules accepted.");})}>Accept cycle rules</button></div>}
 <div className="clm-hero-row"><button className="clr-btn" disabled={cycle.status!=="open"||!detail.accepted} onClick={()=>{setRepayLoan("");onPanel("shares");}}>Buy shares</button><button className="clr-btn" disabled={cycle.status!=="open"||!detail.accepted} onClick={()=>{setRequestKey(crypto.randomUUID());onPanel("loan");}}>Request loan</button></div>
 {panel==="shares"&&cycle.status==="open"&&detail.accepted&&<div className="clm-stack">
 {receipt?<div className="clm-agenda-card"><strong>{money(receipt.amount)} · {receipt.status}</strong>{receipt.redirect_url?.startsWith("https://")&&receipt.status==="pending"&&<a className="clr-btn" href={receipt.redirect_url} target="_blank" rel="noopener noreferrer">Continue shared checkout</a>}{["pending","review"].includes(receipt.status)&&<button className="clr-btn" disabled={busy} onClick={()=>void check(receipt.id)}>Check payment</button>}<button className="clr-btn" onClick={()=>{setReceipt(null);onPanel("summary");}}>Back to statement</button></div>:prepared?<div className="clm-agenda-card"><strong>Review payment: {money(reviewedAmount)}</strong><span>{prepared.kind==="shares"?prepared.shares+" shares":"Loan repayment"} · {prepared.method==="wallet"?"Peebee Wallet":"Mobile Money"}</span><small>Use the confirmation action. Retrying this exact request will not create a new collection.</small><button className="clr-btn" disabled={busy} onClick={()=>{onPanel("summary");}}>Return to statement</button></div>:<>
 {repayLoan?<label>Repayment amount (max {money(Number(loan?.amount)+Number(loan?.interest_amount)-Number(loan?.repaid))})<input type="number" min="1" max={Number(loan?.amount)+Number(loan?.interest_amount)-Number(loan?.repaid)} value={amount} onChange={e=>setAmount(e.target.value)} /></label>:<><div className="clm-hero-row">{[1,2,3].map(n=><button key={n} type="button" aria-pressed={Number(shares)===n} className="clr-btn" onClick={()=>setShares(String(n))}>{n} {n===1?"share":"shares"}</button>)}</div><label>Custom shares<input type="number" min="1" value={shares} onChange={e=>setShares(e.target.value)}/></label></>}
 <CheckoutMethodCards methods={methods} method={method} onChange={setMethod} disabled={busy}/>
 {method==="mobile_money"&&<label>Mobile money number<input type="tel" value={phone} onChange={e=>setPhone(e.target.value)} /></label>}
 <button className="ph-primary" disabled={busy||!Number.isSafeInteger(paymentAmount)||paymentAmount<=0||(method==="mobile_money"&&phone.length<9)} onClick={prepare}>Review {money(paymentAmount)}</button>
 </>}
 </div>}
 {panel==="loan"&&cycle.status==="open"&&detail.accepted&&<form className="clm-stack" onSubmit={e=>{e.preventDefault();void run(async()=>{await api.circleFinanceLoan(circleId,selected,{amount:Number(amount),reason,requestKey:requestKey||crypto.randomUUID()});setNotice("Loan requested. Two independent approvals required; funds go to your wallet only after release.");onPanel("summary");});}}>
 <label>Amount to borrow (UGX)<input required type="number" min="1" value={amount} onChange={e=>setAmount(e.target.value)}/></label><label>Reason<textarea required value={reason} maxLength={300} onChange={e=>setReason(e.target.value)}/></label><p>One-time interest {money(Math.floor(Number(amount||0)*cycle.interest_bps/10000))}. Total repayable {money(Number(amount||0)+Math.floor(Number(amount||0)*cycle.interest_bps/10000))}; due {cycle.loan_term_days} days after disbursement.</p><button className="ph-primary" disabled={busy}>Submit loan request</button></form>}
 <h3 className="clr-h3">Loans</h3>{detail.loans.length===0&&<p>No loan records.</p>}
 {detail.loans.map(l=><div className="clm-agenda-card" key={l.id}><strong>{getName(l.user_id)} · {money(l.amount)} · {l.status}</strong><small>{money(l.repaid)} repaid of {money(l.amount+l.interest_amount)} · {l.due_at?"Due "+l.due_at.slice(0,10):l.term_days+" day term"}</small>{l.user_id===userId&&l.status==="requested"&&<button className="clr-btn" disabled={busy} onClick={()=>void run(async()=>{await api.circleFinanceWithdrawLoan(circleId,selected,l.id);})}>Withdraw request</button>}{role==="admin"&&l.status==="requested"&&l.user_id!==userId&&<><span>{l.reason}</span><div className="clm-hero-row"><button className="clr-btn" disabled={busy} onClick={()=>void run(async()=>{await api.circleFinanceVote(circleId,selected,l.id,"approve");setNotice("Approval recorded.");})}>Approve</button><button className="clr-btn" disabled={busy} onClick={()=>void run(async()=>{await api.circleFinanceVote(circleId,selected,l.id,"decline");})}>Decline</button><button className="clr-btn" disabled={busy} onClick={()=>void run(async()=>{await api.circleFinanceRelease(circleId,selected,l.id);setNotice("Loan credited to member wallet.");})}>Release</button></div></>}
 {l.user_id===userId&&l.status==="disbursed"&&<button className="clr-btn" onClick={()=>{setRepayLoan(l.id);setAmount(String(l.amount+l.interest_amount-l.repaid));onPanel("shares");}}>Repay loan</button>}</div>)}
 <h3 className="clr-h3">Payment history</h3>{detail.collections.map(p=><div className="clm-agenda-card" key={p.id}><strong>{getName(p.user_id??userId)} · {money(p.amount)}</strong><small>{p.kind} · {p.status}</small>{p.user_id===userId&&["pending","review"].includes(p.status)&&<button className="clr-btn" disabled={busy} onClick={()=>void check(p.id)}>Check status</button>}</div>)}
 <h3 className="clr-h3">Statement</h3>{detail.journal.map(j=><div key={j.id} className="clm-agenda-card"><strong>{getName(j.user_id)} · {j.kind} · {money(j.amount)}</strong><small>{j.created_at}</small><button className="clr-btn" onClick={()=>{setCorrection(j.id);setNote("");}}>Request review</button></div>)}
 {correction&&<form onSubmit={e=>{e.preventDefault();void run(async()=>{await api.circleFinanceCorrection(circleId,selected,{referenceId:correction,note});setCorrection("");setNote("");});}}><label>Explain what needs checking<textarea required value={note} onChange={e=>setNote(e.target.value)}/></label><button className="clr-btn" disabled={busy}>Send review request</button></form>}
 {detail.corrections.map(c=><div className="clm-agenda-card" key={c.id}><strong>{c.status} · {c.note}</strong>{c.resolution&&<span>{c.resolution}</span>}{role==="admin"&&c.status==="open"&&c.user_id!==userId&&<><label>Review outcome<input value={note} onChange={e=>setNote(e.target.value)}/></label><button className="clr-btn" disabled={busy||note.trim().length<3} onClick={()=>void run(async()=>{await api.circleFinanceResolve(circleId,selected,c.id,note);setNote("");})}>Record outcome (no balance edit)</button>{!detail.adjustments.some(a=>a.correction_id===c.id)&&<button className="clr-btn" disabled={busy||note.trim().length<3} onClick={()=>void run(async()=>{await api.circleFinanceProposeAdjustment(circleId,selected,c.id,note);setNote("");setNotice("Wallet reversal proposed. Two independent officer approvals required.");})}>Propose wallet reversal</button>}</>}</div>)}
 {detail.adjustments.map(a=><div className="clm-agenda-card" key={a.id}><strong>Wallet reversal · {money(a.amount)} · {a.status}</strong><span>{a.reason}</span>{role==="admin"&&a.status==="proposed"&&a.beneficiary_id!==userId&&<div className="clm-hero-row"><button className="clr-btn" disabled={busy} onClick={()=>void run(async()=>{await api.circleFinanceVoteAdjustment(circleId,selected,a.id);setNotice("Reversal approval recorded.");})}>Approve reversal</button><button className="clr-btn" disabled={busy} onClick={()=>void run(async()=>{await api.circleFinanceReleaseAdjustment(circleId,selected,a.id);setNotice("Wallet reversal released.");})}>Release reversal</button>{a.proposed_by===userId&&<button className="clr-btn" disabled={busy} onClick={()=>void run(async()=>{await api.circleFinanceCancelAdjustment(circleId,selected,a.id);setNotice("Unapproved proposal cancelled.");})}>Cancel unapproved</button>}</div>}</div>)}
 {role==="admin"&&<><h3 className="clr-h3">Reconcile and close cycle</h3><p>Pending collections: {detail.reconciliation.pending}. Close requires two independent approvals, no open loans, unresolved corrections or unmatched payments.</p><label>Month<input type="month" value={period} onChange={e=>setPeriod(e.target.value)}/></label><button className="clr-btn" disabled={busy} onClick={()=>void run(async()=>{await api.circleFinanceReconcile(circleId,selected,{period,note:"Monthly review"});setNotice("Reconciliation snapshot recorded.");})}>Save reconciliation snapshot</button>{detail.reports.map(r=><small key={r.id}>{r.period}: {money(r.pool_balance)} pool / {money(r.ledger_balance)} ledger; {r.pending_collections} pending</small>)}
 {cycle.status==="open"&&<div className="clm-hero-row"><button className="clr-btn" disabled={busy} onClick={()=>void run(async()=>{await api.circleFinanceVoteClose(circleId,selected);setNotice("Close approval recorded for today's exact journal.");})}>Approve closure</button><button className="clr-btn" disabled={busy} onClick={()=>void run(async()=>{await api.circleFinanceClose(circleId,selected);setNotice("Share-out allocation prepared.");})}>Close cycle</button></div>}</>}
 {detail.payouts.map(p=><div className="clm-agenda-card" key={p.user_id}><strong>{getName(p.user_id)} · {money(p.amount)}</strong><small>{p.paid_at?"Paid to wallet":"Awaiting wallet payment"}</small>{role==="admin"&&!p.paid_at&&<button className="clr-btn" disabled={busy} onClick={()=>void run(async()=>{await api.circleFinancePayout(circleId,selected,p.user_id);})}>Release share-out</button>}</div>)}
 </>}
 </section>
}
