"use client";
import {useState} from "react";
import type {AcademicSchoolStage,SchoolAcademicPeriodKind,SchoolCalendarIntakeInput,SchoolCalendarView} from "@peebee/shared";
import {api,errorMessage} from "../../lib/api";
const stageName=(s:AcademicSchoolStage)=>({sprouts:"Sprouts",foundations:"Foundations",academy:"Academy",compass:"Campus"})[s];
const defaultKind=(s:AcademicSchoolStage):SchoolAcademicPeriodKind=>s==="sprouts"?"care_cycle":s==="compass"?"semester":"term";
const empty=(s:AcademicSchoolStage):SchoolCalendarIntakeInput=>({stage:s,periodKind:defaultKind(s),periodRef:"",intakeLabel:"",periodStart:"",periodEnd:"",applicationOpen:"",applicationClose:"",reportingDate:""});
export function SchoolAcademicCalendar({schoolId,stages,view,onChanged,canEdit}:{schoolId:string;stages:AcademicSchoolStage[];view:SchoolCalendarView;onChanged:()=>Promise<void>;canEdit:boolean}){
 const [draft,setDraft]=useState(()=>empty(stages[0]??"sprouts")),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");
 const update=<K extends keyof SchoolCalendarIntakeInput,>(k:K,v:SchoolCalendarIntakeInput[K])=>setDraft(x=>({...x,[k]:v}));
 async function act(fn:()=>Promise<unknown>,message:string){setBusy(true);setNotice("");try{await fn();await onChanged();setNotice(message)}catch(e){setNotice(errorMessage(e))}finally{setBusy(false)}}
 if(!view.ready)return null;
 const kinds:SchoolAcademicPeriodKind[]=draft.stage==="sprouts"?["care_cycle","custom"]:draft.stage==="compass"?["semester","term","custom"]:["term","custom"];
 const selectedDates=[["periodStart","Teaching/care begins"],["periodEnd","Teaching/care ends"],["applicationOpen","Applications open"],["applicationClose","Applications close"],["reportingDate","Intake reporting date"]] as const;
 return <section className="border-t pt-4 space-y-3">
 <h3 className="text-lg font-bold">Academic calendar and intakes</h3>
 <p className="text-sm">Define periods and staggered reporting dates by stage. Dates are UTC calendar days. The school supplies its own approved calendar; no national dates are assumed.</p>
 <p className="text-sm">{view.required?"Admin requires a published intake for applications, enrolment and scheduled sessions.":"Admin has not required structured intakes yet. Prepare the calendar before enabling it."} {view.unmatchedActiveAdmissions>0&&`${view.unmatchedActiveAdmissions} existing active applications or enrolments need a matching intake.`}</p>
 {!canEdit&&<p>School pilot approval is required before changing the calendar.</p>}
 {notice&&<p role="status">{notice}</p>}
 <div className="grid gap-3 md:grid-cols-2">
 <label>Calendar stage<select value={draft.stage} onChange={e=>{const stage=e.target.value as AcademicSchoolStage;setDraft(x=>({...x,stage,periodKind:defaultKind(stage)}))}} className="w-full rounded-xl border px-3 py-2">{stages.map(s=><option value={s} key={s}>{stageName(s)}</option>)}</select></label>
 <label>Period type<select value={draft.periodKind} onChange={e=>update("periodKind",e.target.value as SchoolAcademicPeriodKind)} className="w-full rounded-xl border px-3 py-2">{kinds.map(k=><option key={k} value={k}>{k.replaceAll("_"," ")}</option>)}</select></label>
 <label>Common period label<input value={draft.periodRef} onChange={e=>update("periodRef",e.target.value)} maxLength={60} placeholder="2027 Term 1" className="w-full rounded-xl border px-3 py-2"/></label>
 <label>Unique intake label<input value={draft.intakeLabel} onChange={e=>update("intakeLabel",e.target.value)} maxLength={60} placeholder="2027 Term 1 – Senior One" className="w-full rounded-xl border px-3 py-2"/></label>
 {selectedDates.map(([k,label])=><label key={k}>{label}<input type="date" value={draft[k]} onChange={e=>update(k,e.target.value)} className="w-full rounded-xl border px-3 py-2"/></label>)}
 <button disabled={!canEdit||busy||!draft.periodRef.trim()||!draft.intakeLabel.trim()||selectedDates.some(([k])=>!draft[k])} className="rounded-xl bg-gold px-4 py-3 text-black font-semibold disabled:opacity-50" onClick={()=>void act(()=>api.createSchoolCalendarIntake(schoolId,draft),"Intake saved. Dates and label remain fixed.")}>Save academic intake</button>
 </div>
 {view.intakes.map(i=><div key={i.id} className="rounded-xl border p-3 space-y-2"><p className="font-semibold">{stageName(i.stage)} · {i.periodRef}</p><p>{i.intakeLabel} · {i.periodKind.replaceAll("_"," ")} · {i.status}</p><p className="text-sm">Period {i.periodStart} to {i.periodEnd} · report {i.reportingDate}</p><p className="text-sm">Applications {i.applicationOpen} to {i.applicationClose} · {i.acceptingApplications?"Accepting applications":"Not accepting applications"}</p><button disabled={!canEdit||busy} className="rounded-xl border px-3 py-2" onClick={()=>void act(()=>api.changeSchoolCalendarIntakeStatus(schoolId,i.id,i.revision,i.status==="open"?"closed":"open"),"Intake application status updated; existing enrolments retained.")}>{i.status==="open"?"Close applications":"Reopen applications"}</button></div>)}
 </section>
}
