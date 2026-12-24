"use client";
import {useEffect,useState} from "react";
import {isPracticeMode,type SchoolProgressionDecision} from "@peebee/shared";
import {api,errorMessage} from "../../../lib/api";
import {isCustomerUiPractice} from "../../../lib/practice/mode";
export function SchoolProgressionHistory(){
 const [rows,setRows]=useState<SchoolProgressionDecision[]>([]),[notice,setNotice]=useState("");
 useEffect(()=>{if(!isCustomerUiPractice()&&!isPracticeMode())void api.mySchoolProgression().then(r=>setRows(r.decisions)).catch(e=>{setRows([]);setNotice(errorMessage(e))})},[]);
 if(isCustomerUiPractice()||isPracticeMode()||!rows.length)return notice?<p role="alert">{notice}</p>:null;
 return <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold">My reviewed term outcomes</h2><p className="text-sm">Private internal sandbox records, not externally accredited credentials. Completion does not grant a new class enrolment.</p>{rows.map(d=><article key={d.id} className="border-t pt-3 space-y-2"><p className="font-semibold">{d.stage==="compass"?"Campus":d.stage==="academy"?"Academy":"Foundations"} · {d.intakeLabel}</p><p>{d.outcome.replaceAll("_"," ")} · version {d.version}</p><p>{d.evidence.passedSubjects}/{d.evidence.subjectCount} subjects met school criteria{d.stage==="compass"?` · ${d.evidence.reviewedCredits}/${d.evidence.minimumCredits} internal reviewed credits`:""}</p><p className="whitespace-pre-wrap">{d.rationale}</p><p className="text-sm">Finalized {d.finalizedAt} UTC</p></article>)}</section>
}
