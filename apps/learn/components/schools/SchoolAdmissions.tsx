"use client";
import { useEffect,useState } from "react";
import Link from "next/link";
import { isPracticeMode,type AcademicAdmission,SchoolAdmissionsView,AcademicSchoolStage,SchoolDeliveryModel } from "@peebee/shared";
import { api,errorMessage } from "../../lib/api";

export function SchoolAdmissions({schoolId}:{schoolId:string}){
 const [view,setView]=useState<SchoolAdmissionsView|null>(null);
 const [err,setErr]=useState(""),[busy,setBusy]=useState(false);
 const [stage,setStage]=useState<AcademicSchoolStage>("sprouts"),[delivery,setDelivery]=useState<SchoolDeliveryModel>("physical"),[term,setTerm]=useState("Demo term"),[ref,setRef]=useState("DEMO-");
 async function load(){if(isPracticeMode())return;const v=await api.schoolAdmissions(schoolId);setView(v);if(v.profile){setStage(v.profile.stages[0]);setDelivery(v.profile.deliveryModels[0]);}}
 useEffect(()=>{setView(null);void load().catch(()=>{})},[schoolId]);
 if(!view?.ready||!view.profile)return null;
 const profile=view.profile;
 async function apply(){if(isPracticeMode())return;setBusy(true);setErr("");try{await api.applySchoolAdmission(schoolId,{stage,deliveryModel:delivery,termLabel:term,learnerRef:ref});await load();setRef("DEMO-")}catch(e){setErr(errorMessage(e))}finally{setBusy(false)}}
 async function transition(a:AcademicAdmission,status:AcademicAdmission["status"]){if(isPracticeMode())return;setBusy(true);setErr("");try{await api.transitionSchoolAdmission(schoolId,a.id,a.revision,status);await load()}catch(e){setErr(errorMessage(e))}finally{setBusy(false)}}
 return <section className="rounded-2xl border p-4 space-y-3">
 <h3 className="text-lg font-bold">Academic admissions • Sandbox</h3><p className="text-sm text-ink-500">Use fictional DEMO references, not actual children or student records. Admissions are distinct from course purchases and fees.</p>
 <p>{profile.campusLabel} · {profile.status.replaceAll("_"," ")} · {view.activeStudents}/{profile.enrolmentLimit} distinct active students.</p>
 {profile.stages.includes("sprouts") && <Link href={"/schools/"+encodeURIComponent(schoolId)+"/sprouts"} className="inline-block rounded-xl border px-4 py-3">Open Sprouts care and handover</Link>}
 {profile.stages.some(s=>s!=="sprouts")&&<Link href={"/schools/"+encodeURIComponent(schoolId)+"/academic-timetable"} className="inline-block rounded-xl border px-4 py-3">Academic timetable & rotating cohorts</Link>}
 {!view.subscriptionAcknowledged&&<p className="text-sm">A school owner must acknowledge an eligible platform subscription before enrolling a sandbox student.</p>}
 {err&&<p role="alert" className="text-red-600">{err}</p>}
 {profile.status==="pilot_approved"&&<div className="grid gap-3 md:grid-cols-2">
 <label>Fictional learner reference<input value={ref} onChange={e=>setRef(e.target.value.toUpperCase())} className="w-full rounded-xl border px-3 py-2" disabled={busy} /></label>
 <label>Demo term<input value={term} onChange={e=>setTerm(e.target.value)} className="w-full rounded-xl border px-3 py-2" disabled={busy}/></label>
 <label>Stage<select value={stage} onChange={e=>setStage(e.target.value as AcademicSchoolStage)} className="w-full rounded-xl border px-3 py-2" disabled={busy}>{profile.stages.map(s=><option value={s} key={s}>{s==="compass"?"Campus":s}</option>)}</select></label>
 <label>Attendance model<select value={delivery} onChange={e=>setDelivery(e.target.value as SchoolDeliveryModel)} className="w-full rounded-xl border px-3 py-2" disabled={busy}>{profile.deliveryModels.map(s=><option value={s} key={s}>{s.replaceAll("_"," ")}</option>)}</select></label>
 <button type="button" onClick={()=>void apply()} disabled={busy||!/^DEMO-[A-Z0-9_-]{1,32}$/.test(ref)} className="rounded-xl bg-gold px-4 py-3 text-black font-semibold disabled:opacity-50">Create sandbox application</button>
 </div>}
 {view.admissions.map(a=><div key={a.id} className="border-t pt-3 space-y-2"><p className="font-semibold">{a.learnerRef} · {a.stage==="compass"?"Campus":a.stage} · {a.termLabel}</p><p className="text-sm">{a.deliveryModel.replaceAll("_"," ")} • {a.status}</p>
 <div className="flex flex-wrap gap-2">{a.status==="applied"&&<>
 <button disabled={busy||profile.status!=="pilot_approved"||!view.subscriptionAcknowledged||!view.planningEnabled} onClick={()=>void transition(a,"enrolled")} className="border rounded-xl p-2 disabled:opacity-50">Enrol</button><button disabled={busy} onClick={()=>void transition(a,"declined")} className="border rounded-xl p-2">Decline</button></>}{a.status==="enrolled"&&<button disabled={busy} onClick={()=>void transition(a,"completed")} className="border rounded-xl p-2">Complete term</button>}{(a.status==="applied"||a.status==="enrolled")&&<button disabled={busy} onClick={()=>void transition(a,"withdrawn")} className="border rounded-xl p-2">Withdraw</button>}</div></div>)}
 </section>
}
