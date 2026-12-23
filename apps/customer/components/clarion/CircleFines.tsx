"use client";
import { useCallback,useEffect,useState } from "react";
import type { CircleFineView,CircleFineCase,CircleFineReceipt,ClarionCircleMemberView } from "@peebee/shared";
import { api,errorMessage } from "../../lib/api";
import { CHECKOUT_METHODS,CheckoutMethodCards,type CheckoutMethod } from "../CheckoutMethodCards";
import { CcNativeSelect } from "./circles/native";
const methods=CHECKOUT_METHODS.filter(m=>m.id==="wallet"||m.id==="mobile_money");
const money=(v:number)=>"UGX "+Number(v).toLocaleString("en-UG");
const decisionLabel={approve:"Approve assessment",reject:"Reject assessment",uphold:"Uphold assessment",waive:"Waive assessment",refund:"Approve refund",deny:"Deny refund"} as const;
type Decision=keyof typeof decisionLabel;
type Intent={requestKey:string;method:"wallet"|"mobile_money"};
export function CircleFines({circleId,cycleId,userId,members,onChanged}:{circleId:string;cycleId:string;userId:string;members:ClarionCircleMemberView[];onChanged:()=>Promise<void>}){
 const [view,setView]=useState<CircleFineView|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [member,setMember]=useState(""),[rule,setRule]=useState(""),[reference,setReference]=useState(""),[evidence,setEvidence]=useState(""),[proposalKey,setProposalKey]=useState("");
 const [disputeNotes,setDisputeNotes]=useState<Record<string,string>>({}),[checkout,setCheckout]=useState(""),[method,setMethod]=useState<CheckoutMethod>("wallet"),[phone,setPhone]=useState(""),[locked,setLocked]=useState<Intent|null>(null),[receipt,setReceipt]=useState<CircleFineReceipt|null>(null);
 const key=(id:string)=>"circle-fine-checkout:"+userId+":"+circleId+":"+cycleId+":"+id;
 const load=useCallback(async()=>{setView(await api.circleFines(circleId,cycleId));},[circleId,cycleId]);
 useEffect(()=>{let current=true;void api.circleFines(circleId,cycleId).then(v=>{if(current)setView(v);}).catch(()=>{if(current)setView(null);});return()=>{current=false;};},[circleId,cycleId]);
 async function run(fn:()=>Promise<void>,refresh=true){setBusy(true);setError("");setNotice("");try{await fn();if(refresh){await load();await onChanged();}}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}
 function openCheckout(f:CircleFineCase){setCheckout(f.id);setReceipt(null);setPhone("");try{const saved=JSON.parse(sessionStorage.getItem(key(f.id))??"null") as Intent|null;setLocked(saved);setMethod(saved?.method??"wallet");}catch{setLocked(null);setMethod("wallet");}}
 async function confirm(f:CircleFineCase){
  if(method!=="wallet"&&method!=="mobile_money")return;
  const intent:Intent=locked??{requestKey:crypto.randomUUID(),method};
  try{sessionStorage.setItem(key(f.id),JSON.stringify(intent));}catch{setError("Cannot persist a safe payment retry. No payment was sent.");return;}
  setLocked(intent);
  await run(async()=>{const next=await api.circleFinePay(circleId,cycleId,f.id,{...intent,...(intent.method==="mobile_money"?{msisdn:phone}:{})});setReceipt(next);
   if(next.status==="failed"||next.status==="confirmed"){sessionStorage.removeItem(key(f.id));setLocked(null);}
   setNotice(next.status==="confirmed"?"Fine payment confirmed; contributes to the Circle income, not new shares.":"Payment "+next.status+"; check this receipt before another attempt.");});
 }
 async function check(f:CircleFineCase){if(!f.payment_id)return;await run(async()=>{const next=await api.circleFineCheck(circleId,cycleId,f.payment_id!,f.member_id!==userId);setReceipt(next);if(next.status==="confirmed"||next.status==="failed"){sessionStorage.removeItem(key(f.id));setLocked(null);}setNotice("Payment "+next.status+".");});}
 if(!view||(!view.rules.length&&!view.cases.length))return null;
 const getName=(id:string)=>members.find(m=>m.userId===id)?.displayName??(id===userId?"You":"Member");
 return <section className="clm-panel" aria-label="Agreed Circle fines">
 <h3 className="clr-h3">Agreed fees and fines</h3><p>Only fixed rules accepted for this cycle can be assessed. Two independent finance officers approve assessments and refunds. No automatic debit or late charge. Confirmed net fine income joins the Circle pool for the agreed proportional share-out, without issuing shares.</p>
 {view.rules.map(r=><p key={r.id}>{r.label} · {money(r.amount_ugx)}</p>)}{error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
 {view.canPropose&&<form className="clm-stack" onSubmit={e=>{e.preventDefault();const requestKey=proposalKey||crypto.randomUUID();setProposalKey(requestKey);void run(async()=>{await api.circleFinePropose(circleId,cycleId,{memberId:member,ruleId:rule,caseReference:reference,evidence,requestKey});setProposalKey("");setMember("");setRule("");setReference("");setEvidence("");setNotice("Assessment proposed; no funds moved.");});}}>
 <label>Affected member<CcNativeSelect required value={member} onChange={e=>setMember(e.target.value)}><option value="">Choose</option>{members.filter(m=>m.userId!==userId).map(m=><option value={m.userId} key={m.userId}>{m.displayName}</option>)}</CcNativeSelect></label>
 <label>Agreed fine rule<CcNativeSelect required value={rule} onChange={e=>setRule(e.target.value)}><option value="">Choose</option>{view.rules.map(r=><option key={r.id} value={r.id}>{r.label} · {money(r.amount_ugx)}</option>)}</CcNativeSelect></label>
 <label>Unique case reference<input required minLength={3} maxLength={100} value={reference} onChange={e=>setReference(e.target.value)}/></label><label>Reason or evidence<textarea required minLength={3} maxLength={300} value={evidence} onChange={e=>setEvidence(e.target.value)}/></label><button className="clr-btn" disabled={busy}>Propose assessment</button></form>}
 {view.cases.map(f=>{
 const pending=f.payment_status==="pending"||f.payment_status==="review";
 const decisions:Decision[]=f.status==="proposed"?["approve","reject"]:f.status==="disputed"?["uphold","waive"]:f.status==="paid_disputed"?["refund","deny"]:f.status==="refund_authorized"?["refund"]:[];
 return <div className="clm-agenda-card" key={f.id}><strong>{getName(f.member_id)} · {f.label} · {money(f.amount_ugx)}</strong><span>{f.status.replace(/_/g," ")} · {f.case_reference}</span><small>{f.evidence}</small>{f.dispute_note&&<small>Review request: {f.dispute_note}</small>}{decisions.length>0&&<small>{f.vote_count} current votes recorded in this review round.</small>}
 {view.admin&&f.member_id!==userId&&decisions.map(d=><button className="clr-btn" key={d} disabled={busy} onClick={()=>void run(async()=>{await api.circleFineVote(circleId,cycleId,f.id,d);setNotice("Independent review vote recorded.");})}>{decisionLabel[d]}</button>)}
 {["assessed","paid","refund_authorized"].includes(f.status)&&!pending&&(view.admin||f.member_id===userId)&&<><label>Dispute or waiver review reason<input value={disputeNotes[f.id]??""} maxLength={300} onChange={e=>setDisputeNotes(v=>({...v,[f.id]:e.target.value}))}/></label><button className="clr-btn" disabled={busy||(disputeNotes[f.id]??"").trim().length<3} onClick={()=>void run(async()=>{await api.circleFineDispute(circleId,cycleId,f.id,disputeNotes[f.id]);setNotice("Review opened; payment or refund is paused until independent decision.");})}>Request review</button></>}
 {f.status==="refund_authorized"&&view.admin&&f.member_id!==userId&&<button className="clr-btn" disabled={busy} onClick={()=>void run(async()=>{await api.circleFineRefund(circleId,cycleId,f.id);setNotice("Approved sandbox return to original member wallet completed. No external provider refund.");})}>Release approved refund</button>}
 {f.member_id===userId&&f.status==="assessed"&&!pending&&checkout!==f.id&&<button className="clr-btn" onClick={()=>openCheckout(f)}>Review fine payment</button>}
 {f.member_id===userId&&f.status==="assessed"&&!pending&&checkout===f.id&&<form className="clm-stack" onSubmit={e=>{e.preventDefault();void confirm(f);}}><strong>Confirm {money(f.amount_ugx)} to this Circle</strong><CheckoutMethodCards methods={methods} method={method} disabled={busy||!!locked} onChange={setMethod}/>{method==="mobile_money"&&<label>Mobile money number<input required type="tel" value={phone} onChange={e=>setPhone(e.target.value)} minLength={9}/></label>}<small>Voluntary confirmed checkout only. If a connection was lost, this same request ID must be reused.</small><button className="clr-btn" disabled={busy}>Confirm fine payment</button><button type="button" className="clr-btn" onClick={()=>setCheckout("")}>Back</button></form>}
 {pending&&<button className="clr-btn" disabled={busy} onClick={()=>void check(f)}>{f.member_id===userId?"Check fine payment":"Reconcile fine payment"}</button>}
 {f.payment_id&&receipt?.id===f.payment_id&&receipt.redirect_url?.startsWith("https://")&&receipt.status==="pending"&&f.member_id===userId&&<a className="clr-btn" href={receipt.redirect_url} target="_blank" rel="noopener noreferrer">Continue shared checkout</a>}
 </div>;})}
 </section>;
}
