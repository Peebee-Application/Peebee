"use client";
import {validSchoolReference} from "@peebee/shared";
import {useSchoolFormEnvironment} from "../../lib/school-form-environment";
import { useEffect,useState } from "react";
import Link from "next/link";
import { isPracticeMode,type AcademicAdmission,SchoolAdmissionsView,AcademicSchoolStage,SchoolDeliveryModel } from "@peebee/shared";
import { api,errorMessage } from "../../lib/api";
import {SchoolAcademicCalendar} from "./SchoolAcademicCalendar";

export function SchoolAdmissions({schoolId}:{schoolId:string}){
 const env=useSchoolFormEnvironment();
 const [view,setView]=useState<SchoolAdmissionsView|null>(null);
 const [err,setErr]=useState(""),[busy,setBusy]=useState(false);
 const [stage,setStage]=useState<AcademicSchoolStage>("sprouts"),[delivery,setDelivery]=useState<SchoolDeliveryModel>("physical"),[term,setTerm]=useState(""),[ref,setRef]=useState("");
 async function load(){if(isPracticeMode())return;let v:SchoolAdmissionsView;try{v=await api.schoolAdmissions(schoolId)}catch(e){setView(null);throw e}setView(v);if(v.profile){setStage(s=>v.profile!.stages.includes(s)?s:v.profile!.stages[0]);setDelivery(d=>v.profile!.deliveryModels.includes(d)?d:v.profile!.deliveryModels[0]);}}
 useEffect(()=>{setView(null);void load().catch(()=>{})},[schoolId]);
 if(!view?.ready||!view.profile)return null;
 const profile=view.profile;
 const matchingIntakes=view.calendar?.intakes.filter(i=>i.stage===stage&&i.acceptingApplications)??[];
 const admissionIntake=(a:AcademicAdmission)=>view.calendar?.intakes.find(i=>i.stage===a.stage&&i.intakeLabel===a.termLabel);
 const canEnrol=(a:AcademicAdmission)=>admissionIntake(a)?.acceptingApplications??!view.calendar?.required;
 const canComplete=(a:AcademicAdmission)=>admissionIntake(a)?.periodEnded??!view.calendar?.required;
 const selectedTerm=view.calendar?.required?(matchingIntakes.find(i=>i.intakeLabel===term)?.intakeLabel??matchingIntakes[0]?.intakeLabel??""):term;
 async function apply(){if(isPracticeMode()||!validSchoolReference(env,ref)||!selectedTerm)return;setBusy(true);setErr("");try{await api.applySchoolAdmission(schoolId,{stage,deliveryModel:delivery,termLabel:selectedTerm,learnerRef:ref});await load();setRef("")}catch(e){setErr(errorMessage(e));await load().catch(()=>{})}finally{setBusy(false)}}
 async function transition(a:AcademicAdmission,status:AcademicAdmission["status"]){if(isPracticeMode())return;setBusy(true);setErr("");try{await api.transitionSchoolAdmission(schoolId,a.id,a.revision,status);await load()}catch(e){setErr(errorMessage(e));await load().catch(()=>{})}finally{setBusy(false)}}
 return <section className="rounded-2xl border p-4 space-y-3">
 <h3 className="text-lg font-bold">{view.staffRole==="registrar"?"Registrar admissions desk":"Academic admissions"}{env==='sandbox'?' • Sandbox':env==='live'?' • Live':''}</h3><p className="text-sm text-ink-500">{env==='sandbox'?'Use fictional DEMO references, not actual children or student records.':'Use the institution-assigned learner reference.'} Admissions are distinct from course purchases and fees.</p>
 <p>{profile.campusLabel} · {profile.status.replaceAll("_"," ")} · {view.activeStudents}/{profile.enrolmentLimit} distinct active students.</p>
 {!view.staffRole&&profile.stages.includes("sprouts") && <Link href={"/schools/"+encodeURIComponent(schoolId)+"/sprouts"} className="inline-block rounded-xl border px-4 py-3">Open Sprouts care and handover</Link>}
 {!view.staffRole&&profile.stages.some(s=>s!=="sprouts")&&<Link href={"/schools/"+encodeURIComponent(schoolId)+"/academic-timetable"} className="inline-block rounded-xl border px-4 py-3">Academic timetable & rotating cohorts</Link>}
 {!view.subscriptionAcknowledged&&<p className="text-sm">A school owner must acknowledge an eligible platform subscription before enrolling a student.</p>}
 {err&&<p role="alert" className="text-red-600">{err}</p>}
 {profile.status==="pilot_approved"&&<div className="grid gap-3 md:grid-cols-2">
 <label>{env==='sandbox'?'Fictional learner reference':'Learner reference'}<input placeholder={env==='sandbox'?'DEMO-LEARNER':'Institution reference'} value={ref} onChange={e=>setRef(e.target.value.toUpperCase())} className="w-full rounded-xl border px-3 py-2" disabled={busy} /></label>
 {view.calendar?.required?<label>Approved academic intake<select value={selectedTerm} onChange={e=>setTerm(e.target.value)} className="w-full rounded-xl border px-3 py-2" disabled={busy||!matchingIntakes.length}><option value="">No open intake</option>{matchingIntakes.map(i=><option key={i.id} value={i.intakeLabel}>{i.intakeLabel} · report {i.reportingDate}</option>)}</select></label>:<label>Term reference<input value={term} onChange={e=>setTerm(e.target.value)} className="w-full rounded-xl border px-3 py-2" disabled={busy}/></label>}
 <label>Stage<select value={stage} onChange={e=>setStage(e.target.value as AcademicSchoolStage)} className="w-full rounded-xl border px-3 py-2" disabled={busy}>{profile.stages.map(s=><option value={s} key={s}>{s==="compass"?"Campus":s}</option>)}</select></label>
 <label>Attendance model<select value={delivery} onChange={e=>setDelivery(e.target.value as SchoolDeliveryModel)} className="w-full rounded-xl border px-3 py-2" disabled={busy}>{profile.deliveryModels.map(s=><option value={s} key={s}>{s.replaceAll("_"," ")}</option>)}</select></label>
 <button type="button" onClick={()=>void apply()} disabled={busy||!selectedTerm||!validSchoolReference(env,ref)} className="rounded-xl bg-gold px-4 py-3 text-black font-semibold disabled:opacity-50">Create sandbox application</button>
 </div>}
 {view.admissions.map(a=><div key={a.id} className="border-t pt-3 space-y-2"><p className="font-semibold">{a.learnerRef} · {a.stage==="compass"?"Campus":a.stage} · {a.termLabel}</p><p className="text-sm">{a.deliveryModel.replaceAll("_"," ")} • {a.status}</p>{admissionIntake(a)&&<p className="text-sm">Reports {admissionIntake(a)!.reportingDate} · period ends {admissionIntake(a)!.periodEnd}</p>}
 <div className="flex flex-wrap gap-2">{a.status==="applied"&&<>
 <button disabled={busy||profile.status!=="pilot_approved"||!view.subscriptionAcknowledged||!view.planningEnabled||!canEnrol(a)} onClick={()=>void transition(a,"enrolled")} className="border rounded-xl p-2 disabled:opacity-50">Enrol</button><button disabled={busy} onClick={()=>void transition(a,"declined")} className="border rounded-xl p-2">Decline</button></>}{a.status==="enrolled"&&!view.staffRole&&<button disabled={busy||!canComplete(a)} onClick={()=>void transition(a,"completed")} className="border rounded-xl p-2">Complete term</button>}{(a.status==="applied"||a.status==="enrolled")&&<button disabled={busy} onClick={()=>void transition(a,"withdrawn")} className="border rounded-xl p-2">Withdraw</button>}</div></div>)}
 {view.calendar?.ready&&<SchoolAcademicCalendar schoolId={schoolId} stages={profile.stages} view={view.calendar} onChanged={load} canEdit={profile.status==="pilot_approved"}/>}
 </section>
}
