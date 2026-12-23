"use client";
import { useCallback,useEffect,useState,type FormEvent } from "react";
import type { CircleCashStatement,CircleCashEntry,CircleCashSnapshot,CircleCashRecordInput,CircleCashCorrectionInput,ClarionCircleMemberView } from "@peebee/shared";
import { api,errorMessage } from "../../lib/api";
import { CcMonthInput, CcNativeSelect, CcNumberInput } from "./circles/native";

type Intent={kind:"record";input:CircleCashRecordInput}|{kind:"correction";input:CircleCashCorrectionInput};
const money=(n:number)=>"UGX "+n.toLocaleString("en-UG");
function receiptStatus(value:string){return value==="confirmed"?"Independently reviewed":value==="rejected"?"Rejected":"Recorded · awaiting independent review";}
function downloadCsv(filename:string,rows:(string|number|null|undefined)[][]){
 const escape=(value:string|number|null|undefined)=>{const raw=String(value??"");const safe=typeof value==="string"&&/^[=+@-]/.test(raw)?"'"+raw:raw;return '"'+safe.replace(/"/g,'""')+'"';};
 const blob=new Blob([rows.map(row=>row.map(escape).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"});
 const url=URL.createObjectURL(blob);const link=document.createElement("a");link.href=url;link.download=filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
/** Physical cash is a separate attested record, never spendable Peebee money.
 * Persist exact pending intent before dispatch. Retrying or hard reloading the
 * page does not re-key the handover. Receipt uniqueness also protects lost storage.
 */
export function CircleCashStatement({circleId,currentUserId,members=[]}:{circleId:string;currentUserId:string;members?:ClarionCircleMemberView[]}){
 const [statement,setStatement]=useState<CircleCashStatement|null>(null);
 const [queue,setQueue]=useState<CircleCashEntry[]>([]);
 const [snapshots,setSnapshots]=useState<CircleCashSnapshot[]>([]);
 const [pending,setPending]=useState<Intent|null>(null);
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState(""),[error,setError]=useState("");
 const [showRecord,setShowRecord]=useState(false),[showCorrection,setShowCorrection]=useState(false);
 const [reviewNotes,setReviewNotes]=useState<Record<string,string>>({});
 const [period,setPeriod]=useState(new Date().toISOString().slice(0,7));
 const [counted,setCounted]=useState(""),[snapshotNote,setSnapshotNote]=useState("");
 const key=statement?"peebee:circle-cash:"+statement.environment+":"+circleId+":"+currentUserId:"";
 const hydrate=useCallback(async()=>{
  const view=await api.circleCashStatement(circleId);setStatement(view);
  if(view.officer){const [review,rec]=await Promise.all([api.circleCashReviewQueue(circleId),api.circleCashSnapshots(circleId)]);setQueue(review.entries);setSnapshots(rec.snapshots);}
  else{setQueue([]);setSnapshots([]);}
 },[circleId]);
 useEffect(()=>{const reload=()=>void hydrate().catch(()=>{});window.addEventListener("peebee:circle-offline-synced",reload);return()=>window.removeEventListener("peebee:circle-offline-synced",reload);},[hydrate]);
 useEffect(()=>{let active=true;void Promise.resolve().then(()=>active?hydrate():undefined).catch(e=>{if(active&&!(e instanceof Error&&e.message.includes("unavailable")))setError(errorMessage(e));});return()=>{active=false;};},[hydrate]);
 useEffect(()=>{let active=true;void Promise.resolve().then(()=>{if(!active||!key)return;try{const saved=sessionStorage.getItem(key);setPending(saved?JSON.parse(saved):null);}catch{setPending(null);}});return()=>{active=false;};},[key]);
 async function run(fn:()=>Promise<void>){setBusy(true);setError("");setNotice("");try{await fn();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}
 async function send(intent:Intent){
  if(!key)return;
  // A user-facing pending intent is saved before first network call; if
  // storage fails no request is sent, so an uncertain retry cannot re-key.
  try{sessionStorage.setItem(key,JSON.stringify(intent));}catch{setError("Cannot save a safe retry on this device. No cash record was sent.");return;}
  setPending(intent);
  await run(async()=>{
   const receipt=intent.kind==="record"?await api.circleCashRecord(circleId,intent.input):await api.circleCashCorrection(circleId,intent.input);
   sessionStorage.removeItem(key);setPending(null);setShowRecord(false);setShowCorrection(false);
   setNotice(receiptStatus(receipt.state)+". No Peebee wallet funds moved.");
   await hydrate();
  });
 }
 function record(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(pending||statement?.former)return;
  const f=new FormData(e.currentTarget);
  void send({kind:"record",input:{amountUgx:Number(f.get("amount")),handoverReference:String(f.get("receipt")),note:String(f.get("note")),idempotencyKey:crypto.randomUUID()}});
 }
 function correct(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(pending)return;const f=new FormData(e.currentTarget);
  void send({kind:"correction",input:{deltaUgx:Number(f.get("delta")),referenceEntryId:String(f.get("reference")),note:String(f.get("note")),idempotencyKey:crypto.randomUUID()}});
 }
 function review(entry:CircleCashEntry,decision:"confirmed"|"rejected"){
  const note=reviewNotes[entry.id]?.trim()??"";
  if(note.length<3)return;
  void run(async()=>{await api.circleCashReview(circleId,entry.id,{decision,note});setNotice("Independent physical-record review recorded.");await hydrate();});
 }
 const memberName=(userId:string|undefined)=>members.find(m=>m.userId===userId)?.displayName??(userId===currentUserId?"You":"Member");
 if(!statement)return error?<p role="alert">{error}</p>:null;
 return <section className="clm-panel space-y-3" aria-label="Private physical cash statement">
 <h2 className="clr-h3">Physical cash records</h2><p>{statement.label}</p>
 <p><strong>Confirmed records:</strong> {money(statement.confirmedTotalUgx)} · <strong>Recorded, awaiting review:</strong> {money(statement.recordedPendingUgx)}</p>
 {statement.former&&<p>Historical record only. You may request a correction to your own reviewed receipt, but cannot add a new cash handover.</p>}
 {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
 {pending?<div className="clm-agenda-card"><strong>Saved cash attempt · {pending.kind==="record"?money(pending.input.amountUgx):money(pending.input.deltaUgx)}</strong><span>{pending.kind==="record"?pending.input.handoverReference:pending.input.referenceEntryId} · {pending.input.note}</span><small>Retry this exact attempt to recover the same receipt. It may already be recorded.</small>{statement.former&&pending.kind==="record"?<button className="clr-btn" onClick={()=>{sessionStorage.removeItem(key);setPending(null);}}>Clear saved handover attempt (check statement)</button>:<button className="clr-btn" disabled={busy} onClick={()=>void send(pending)}>Retry saved cash record</button>}</div>:<>
 {!statement.former&&<button className="clr-btn" type="button" onClick={()=>setShowRecord(v=>!v)}>{showRecord?"Cancel":"Record physical cash"}</button>}
 {showRecord&&!statement.former&&<form className="clm-stack" onSubmit={record}><p>Enter the reference written on the Circle&apos;s receipt or agreed handover record. Recording is not proof that cash is held and does not credit a wallet.</p><label>Amount UGX<CcNumberInput name="amount" required min="1"/></label><label>Unique receipt or handover reference<input name="receipt" required minLength={3} maxLength={100}/></label><label>Private handover evidence note<textarea name="note" required minLength={3} maxLength={500}/></label><button className="ph-primary" disabled={busy}>Record for independent review</button></form>}
 {statement.entries.some(e=>e.decision==="confirmed")&&<button className="clr-btn" type="button" onClick={()=>setShowCorrection(v=>!v)}>{showCorrection?"Cancel correction":"Request correction"}</button>}
 {showCorrection&&<form className="clm-stack" onSubmit={correct}><label>Reviewed entry<CcNativeSelect name="reference" required>{statement.entries.filter(e=>e.decision==="confirmed").map(e=><option key={e.id} value={e.id}>{e.handover_reference??"Correction"} · {money(e.delta_ugx)}</option>)}</CcNativeSelect></label><label>Adjustment UGX (negative or positive)<CcNumberInput name="delta" required/></label><label>Reason and evidence note<textarea name="note" required minLength={3} maxLength={500}/></label><button className="clr-btn" disabled={busy}>Request independent correction</button></form>}
 </>}
 {statement.entries.length>0&&<button className="clr-btn" type="button" onClick={()=>downloadCsv("circle-physical-cash-"+circleId+".csv",[["Date","Kind","Reference","Amount UGX","Review status","Note"],...statement.entries.map(e=>[e.created_at,e.kind,e.handover_reference??"Linked correction",e.delta_ugx,receiptStatus(e.decision??"recorded"),e.note])])}>Download cash statement CSV</button>}
 <ul className="space-y-2">{statement.entries.map(e=><li className="clm-agenda-card" key={e.id}><strong>{e.kind==="record"?"Cash handover":"Correction"} · {money(e.delta_ugx)}</strong><span>{e.handover_reference??"Linked correction"} · {receiptStatus(e.decision??"recorded")}</span><small>{e.note}</small></li>)}</ul>
 {statement.officer&&<section className="space-y-2" aria-label="Independent physical cash review"><h3 className="clr-h3">Finance officer review</h3>
 {queue.length===0&&<p>No pending cash records.</p>}
 {queue.map(e=><div className="clm-agenda-card" key={e.id}><strong>{memberName(e.member_id)} · {e.kind} · {money(e.delta_ugx)}</strong><span>{e.handover_reference??"Linked correction"} · {e.note}</span>{e.member_id===currentUserId||e.submitted_by===currentUserId?<small>Another officer must review your own record.</small>:<><label>Evidence checked / reason<input value={reviewNotes[e.id]??""} onChange={ev=>setReviewNotes(v=>({...v,[e.id]:ev.target.value}))} maxLength={500}/></label><div className="clm-hero-row"><button className="clr-btn" disabled={busy||(reviewNotes[e.id]??"").trim().length<3} onClick={()=>review(e,"confirmed")}>Confirm record</button><button className="clr-btn" disabled={busy||(reviewNotes[e.id]??"").trim().length<3} onClick={()=>review(e,"rejected")}>Reject record</button></div></>}</div>)}
 <h3 className="clr-h3">Physical count reconciliation</h3><p>This is a dated officer count and discrepancy report. It does not close the digital cycle, prove custody or create spendable funds.</p>
 <form className="clm-stack" onSubmit={e=>{e.preventDefault();void run(async()=>{await api.circleCashSnapshot(circleId,{period,countedCashUgx:Number(counted),note:snapshotNote});setCounted("");setSnapshotNote("");setNotice("Physical cash count recorded; no wallet funds moved.");await hydrate();});}}>
 <label>Month<CcMonthInput required value={period} onChange={e=>setPeriod(e.target.value)}/></label><label>Physical cash actually counted (UGX)<CcNumberInput min="0" required value={counted} onChange={e=>setCounted(e.target.value)}/></label><label>Count evidence / discrepancy explanation<textarea required minLength={3} maxLength={500} value={snapshotNote} onChange={e=>setSnapshotNote(e.target.value)}/></label><button className="clr-btn" disabled={busy}>Record physical count</button></form>
 {snapshots.length>0&&<button className="clr-btn" type="button" onClick={()=>downloadCsv("circle-cash-counts-"+circleId+".csv",[["As of","Period","Counted UGX","Reviewed records UGX","Discrepancy UGX","Pending count","Pending UGX","Note"],...snapshots.map(s=>[s.created_at,s.period,s.counted_ugx,s.confirmed_records_ugx,s.discrepancy_ugx,s.pending_count,s.pending_records_ugx,s.note])])}>Download count reconciliation CSV</button>}
 {snapshots.map(s=><div className="clm-agenda-card" key={s.id}><strong>{s.period} · as of {s.created_at}</strong><span>Counted {money(s.counted_ugx)} / reviewed records {money(s.confirmed_records_ugx)}</span><small>Difference {money(s.discrepancy_ugx)} · {s.pending_count} pending records ({money(s.pending_records_ugx)}) · {s.note}</small></div>)}
 </section>}
 </section>
}
