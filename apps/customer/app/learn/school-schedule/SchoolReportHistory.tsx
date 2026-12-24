"use client";
import {useEffect,useState} from "react";
import {isPracticeMode,type MySchoolReportsView,type SchoolInterimReport} from "@peebee/shared";
import {api,errorMessage} from "../../../lib/api";
import {isCustomerUiPractice} from "../../../lib/practice/mode";
const label=(s:SchoolInterimReport["stage"])=>s==="foundations"?"Foundations term learning report":s==="academy"?"Academy examination summary":"Campus interim assessment record";
export function SchoolReportHistory(){
 const [view,setView]=useState<MySchoolReportsView|null>(null),[error,setError]=useState("");
 useEffect(()=>{if(!isCustomerUiPractice()&&!isPracticeMode())void api.mySchoolInterimReports().then(setView).catch(e=>setError(errorMessage(e)))},[]);
 if(isCustomerUiPractice()||isPracticeMode()||!view?.ready)return error?<p role="alert">{error}</p>:null;
 return <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold">My issued academic summaries</h2><p>Fictional interim records only. These are dated snapshots, not transcripts or credentials.</p>{!view.reports.length&&<p>No issued summaries.</p>}{view.reports.map(r=><article className="border-t pt-3 space-y-2" key={r.id}><h3 className="font-semibold">{label(r.stage)} · {r.termLabel}</h3><p>School {r.schoolId} · Version {r.version} · {r.issuedAt}</p>{r.rows.map(x=><p key={x.sessionId}>{x.sessionRef}: {x.points}/{x.maxPoints}</p>)}</article>)}</section>
}
