"use client";

import {useEffect,useState} from "react";
import {adminRequest,requestErrorMessage} from "../../../lib/admin-request";

type Case={id:string;label:string;brief:string;baseline:unknown};
type Report={blocked:boolean;checks:{label:string;passed:boolean;detail:string}[];metrics:{modules:number;lessons:number;slides:number;interactive:number;questions:number;references:number}|null;disclaimer:string};
type Metrics={
 available:boolean;reason?:string;asOf?:string;days:number;sampleLimit?:number;truncated?:boolean;
 totals?:{total:number;completed:number;failed:number;cancelled:number;queued:number;running:number;unknown:number};
 completionRate?:number|null;
 byMode?:{mode:string;total:number;completed:number;failed:number;cancelled:number;queued:number;running:number}[];
 recordedRoutes?:{route:string;jobs:number;completed:number;failed:number}[];
 completedJobElapsedSeconds?:{p50:number|null;p95:number|null;measured:number};
 costDisclosure?:string;routeDisclosure?:string;usageDisclosure?:string;
 objectiveTextCalls?:{task:string;route:string;calls:number;completed:number;failedOrEmpty:number;reportedInputCalls:number;reportedOutputCalls:number;reportedInputTokens:number;reportedOutputTokens:number;averageObjectiveElapsedMs:number}[];
};
const fmt=(s:number|null|undefined)=>s==null?"Not measured":s>=60?(s/60).toFixed(1)+" min":s+" s";
const blank={json:"",report:null as Report|null,error:"",busy:false};
export default function LearnQualityPanel(){
 const [cases,setCases]=useState<Case[]>([]);
 const [selected,setSelected]=useState("cake");
 const [metrics,setMetrics]=useState<Metrics|null>(null);
 const [days,setDays]=useState(7);
 const [error,setError]=useState("");
 const [loading,setLoading]=useState(false);
 const [candidates,setCandidates]=useState([{...blank},{...blank}]);
 const current=cases.find(c=>c.id===selected);
 async function refresh(windowDays=days){
   setLoading(true);setError("");
   try{setMetrics(await adminRequest<Metrics>(`/admin/learning-ai/generation-metrics?days=${windowDays}`));}
   catch(e){setError(requestErrorMessage(e));}finally{setLoading(false);}
 }
 useEffect(()=>{
   let active=true;
   adminRequest<{cases:Case[]}>("/admin/learning-ai/benchmark-cases").then(r=>{if(active)setCases(r.cases);}).catch(e=>{if(active)setError(requestErrorMessage(e));});
   refresh(7);return()=>{active=false;};
 // One initial read; explicit refresh thereafter.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[]);
 const setCandidate=(idx:number,patch:Partial<typeof blank>)=>setCandidates(prev=>prev.map((c,i)=>i===idx?{...c,...patch}:c));
 async function assess(idx:number){
   if(candidates[idx].busy)return;
   let candidate:unknown;
   try{candidate=JSON.parse(candidates[idx].json);if(candidates[idx].json.length>500000)throw Error("Too large");}
   catch{setCandidate(idx,{error:"Paste valid course JSON, up to 500 KB.",report:null});return;}
   setCandidate(idx,{busy:true,error:"",report:null});
   try{const report=await adminRequest<Report>("/admin/learning-ai/benchmark",{method:"POST",body:{caseId:selected,candidate}});
    setCandidate(idx,{report,busy:false});}
   catch(e){setCandidate(idx,{error:requestErrorMessage(e),busy:false});}
 }
 const totals=metrics?.totals;
 const metricsTiles=totals?[["Job records",totals.total],["Completed",totals.completed],["Failed",totals.failed],["Stopped by learner",totals.cancelled],["Active",totals.queued+totals.running],["Completion rate",metrics?.completionRate==null?"Not measured":(metrics.completionRate*100).toFixed(1)+"%"]]:[];
 return <section className="admin-card space-y-4 p-5">
   <div><h2 className="text-base font-extrabold text-ink">Quality checks and generation reliability</h2><p className="mt-1 text-xs text-ink-500">Read-only job records and isolated, synthetic benchmark cases. No provider requests, model switching or spending are performed here.</p></div>
   <div className="flex flex-wrap items-center gap-2">
    {[7,30].map(n=><button key={n} type="button" disabled={loading} aria-pressed={days===n} onClick={()=>{setDays(n);void refresh(n);}} className={`rounded-xl border border-[var(--border-faint)] px-3 py-2 text-xs font-bold ${days===n?"bg-gold text-ink-gold":"text-ink"}`}>Last {n} days</button>)}
    <button disabled={loading} type="button" onClick={()=>void refresh()} className="rounded-xl border border-[var(--border-faint)] px-3 py-2 text-xs font-bold">{loading?"Loading…":"Refresh metrics"}</button>
   </div>
   {error&&<p role="alert" className="text-xs text-red-600">{error}</p>}
   {metrics&&!metrics.available&&<p className="text-xs text-ink-500">{metrics.reason}</p>}
   {metrics?.available&&totals&&<>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{metricsTiles.map(([label,value])=><div key={label} className="rounded-xl border border-[var(--border-faint)] p-3"><p className="text-xs text-ink-500">{label}</p><p className="text-lg font-extrabold text-ink">{value}</p></div>)}</div>
    <p className="text-xs text-ink-500">Completed job elapsed time: median {fmt(metrics.completedJobElapsedSeconds?.p50)}, 95th percentile {fmt(metrics.completedJobElapsedSeconds?.p95)} ({metrics.completedJobElapsedSeconds?.measured??0} measured). {metrics.truncated?"Latest 1,000 records only.":"All available records, capped at 1,000."} {metrics.routeDisclosure}</p>
    <div className="space-y-1 text-xs"><h3 className="font-bold">By learner tier / provider</h3>{metrics.byMode?.map(m=><p key={m.mode} className="text-ink-500">{m.mode.replaceAll("_"," ")}: {m.completed} completed · {m.failed} failed · {m.cancelled} cancelled · {m.queued+m.running} active / {m.total}</p>)}</div>
    <div className="space-y-1 text-xs"><h3 className="font-bold">Recorded text routes</h3>{metrics.recordedRoutes?.map(r=><p key={r.route} className="text-ink-500">{r.route}: {r.jobs} jobs · {r.completed} completed · {r.failed} failed</p>)}</div>
    <div className="space-y-1 text-xs"><h3 className="font-bold">Observed objective calls and reported tokens</h3>
      {!metrics.objectiveTextCalls?.length&&<p className="text-ink-500">No objective-call usage observations in this sample.</p>}
      {metrics.objectiveTextCalls?.map(r=><div key={r.task+":"+r.route} className="rounded-lg border border-[var(--border-faint)] p-2">
        <p className="font-bold">{r.task} · {r.route}</p><p className="text-ink-500">{r.calls} objective calls, {r.completed} completed · average {fmt(Math.round(r.averageObjectiveElapsedMs/1000))}</p>
        <p className="text-ink-500">Reported input tokens: {r.reportedInputCalls?r.reportedInputTokens.toLocaleString():"Unknown"} ({r.reportedInputCalls}/{r.calls}); output: {r.reportedOutputCalls?r.reportedOutputTokens.toLocaleString():"Unknown"} ({r.reportedOutputCalls}/{r.calls})</p>
      </div>)}
      <p className="text-ink-500">{metrics.usageDisclosure}</p>
    </div>
    <p className="rounded-xl bg-[rgb(var(--surface-muted))] p-3 text-xs font-bold">{metrics.costDisclosure}</p>
   </>}
   <div className="space-y-3 border-t border-[var(--border-faint)] pt-4">
    <h3 className="text-sm font-extrabold">Compare candidate outputs</h3>
    <p className="text-xs text-ink-500">Use the public synthetic cases, not student prompts or private information. Paste structured JSON from an authorized test run, or load a reviewed reference. Passing checks do not certify the model; human review and actual latency/cost measurement are still required.</p>
    <div className="flex flex-wrap gap-2">{cases.map(c=><button type="button" key={c.id} disabled={candidates.some(x=>x.busy)} aria-pressed={selected===c.id} onClick={()=>{setSelected(c.id);setCandidates([{...blank},{...blank}]);}} className={`rounded-xl border border-[var(--border-faint)] px-3 py-2 text-xs font-bold ${selected===c.id?"bg-gold text-ink-gold":""}`}>{c.label}</button>)}</div>
    {current&&<p className="rounded-xl bg-[rgb(var(--surface-muted))] p-3 text-xs">{current.brief}</p>}
    <div className="grid gap-3 lg:grid-cols-2">{candidates.map((candidate,i)=><div key={i} className="space-y-2 rounded-xl border border-[var(--border-faint)] p-3">
      <h4 className="text-sm font-bold">Candidate {i===0?"A":"B"}</h4>
      <button type="button" disabled={!current||candidate.busy} onClick={()=>setCandidate(i,{json:JSON.stringify(current?.baseline,null,2),report:null,error:""})} className="text-xs font-bold text-gold">Load reviewed reference JSON</button>
      <textarea aria-label={`Candidate ${i===0?"A":"B"} structured JSON`} maxLength={500000} spellCheck={false} rows={7} value={candidate.json} onChange={e=>setCandidate(i,{json:e.target.value,report:null,error:""})} className="w-full rounded-lg bg-[rgb(var(--surface-muted))] p-2 font-mono text-xs" placeholder="Paste synthetic course JSON here"/>
      <button type="button" disabled={!candidate.json.trim()||candidate.busy||!current} onClick={()=>void assess(i)} className="rounded-xl bg-gold px-3 py-2 text-xs font-bold text-ink-gold">{candidate.busy?"Checking…":"Evaluate candidate"}</button>
      {candidate.error&&<p role="alert" className="text-xs text-red-600">{candidate.error}</p>}
      {candidate.report&&<div className="space-y-2 text-xs"><p className="font-bold">{candidate.report.blocked?"Needs correction before review":"Screen passed; manual review required"}</p>
        {candidate.report.metrics&&<p className="text-ink-500">{candidate.report.metrics.modules} modules · {candidate.report.metrics.lessons} lessons · {candidate.report.metrics.interactive} interactive slides · {candidate.report.metrics.questions} questions</p>}
        {candidate.report.checks.map(c=><div key={c.label} className="border-t border-[var(--border-faint)] pt-1"><p className={c.passed?"font-semibold text-emerald-700 dark:text-emerald-400":"font-semibold text-red-600"}>{c.passed?"✓":"!"} {c.label}</p><p className="text-ink-500">{c.detail}</p></div>)}
        <p className="text-ink-500">{candidate.report.disclaimer}</p>
      </div>}
    </div>)}</div>
   </div>
 </section>;
}
