"use client";
import {useState} from "react";
import {isPracticeMode,type SchoolReportView,type SchoolInterimReport} from "@peebee/shared";
import {api,errorMessage} from "../../lib/api";
const label=(stage:SchoolInterimReport["stage"])=>stage==="foundations"?"Foundations term learning report":stage==="academy"?"Academy examination summary":"Campus interim assessment record";
export function SchoolInterimReport({schoolId,admissions}:{schoolId:string;admissions:{id:string;learnerRef:string;termLabel:string}[]}){
 const [target,setTarget]=useState(""),[view,setView]=useState<SchoolReportView|null>(null),[confirm,setConfirm]=useState(false),[error,setError]=useState(""),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");
 async function load(){if(!target||isPracticeMode())return;setBusy(true);setError("");setConfirm(false);setView(null);try{setView(await api.schoolInterimReport(schoolId,target))}catch(e){setError(errorMessage(e))}finally{setBusy(false)}}
 async function issue(){const p=view?.preview;if(!p||!confirm||!target||isPracticeMode()||busy)return;setBusy(true);setError("");setNotice("");try{await api.schoolIssueInterimReport(schoolId,target,p.admissionRevision,p.snapshot);setNotice("Synthetic interim summary issued. No credential or progression granted.");setConfirm(false);setView(await api.schoolInterimReport(schoolId,target))}catch(e){setError(errorMessage(e));setConfirm(false);setView(null)}finally{setBusy(false)}}
 if(isPracticeMode())return null;
 const p=view?.preview;
 return <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold">Interim academic reports</h2><p>Sandbox only. A dated summary of approved completed exams, not a final transcript, promotion or credential.</p>
 <label>Report learner<select className="w-full rounded-xl border p-3" value={target} disabled={busy} onChange={e=>{setTarget(e.target.value);setView(null);setConfirm(false);setNotice("")}}><option value="">Choose fictional learner</option>{admissions.map(a=><option key={a.id} value={a.id}>{a.learnerRef} · {a.termLabel}</option>)}</select></label>
 <button disabled={!target||busy} className="rounded-xl border p-3" onClick={()=>void load()}>Preview interim report</button>
 {error&&<p role="alert" className="text-red-600">{error}</p>}{notice&&<p role="status">{notice}</p>}
 {view&&!view.ready&&<p>Report preview unavailable.</p>}
 {p&&<><h3 className="font-semibold">{label(p.stage)} · {p.termLabel}</h3><p>{p.releasedCount} of {p.dueCount} completed exams have reviewed evidence</p>
 {p.rows.map(r=><p key={r.sessionId}>{r.sessionRef}: {r.points}/{r.maxPoints}</p>)}
 {p.dueCount!==p.releasedCount&&<p>Unresolved marks or attendance must be reviewed first.</p>}
 <label className="flex gap-2"><input type="checkbox" checked={confirm} disabled={busy||p.dueCount===0||p.dueCount!==p.releasedCount} onChange={e=>setConfirm(e.target.checked)}/>I reviewed this exact fictional summary</label>
 <button disabled={busy||!confirm||p.dueCount===0||p.dueCount!==p.releasedCount} className="rounded-xl bg-gold text-black p-3 disabled:opacity-50" onClick={()=>void issue()}>Issue reviewed interim report</button></>}
 {view?.reports.map(r=><div className="border-t pt-2" key={r.id}><p className="font-semibold">Issued version {r.version} · {r.issuedAt}</p>{r.rows.map(x=><p key={x.sessionId}>{x.sessionRef}: {x.points}/{x.maxPoints}</p>)}</div>)}
 </section>
}
