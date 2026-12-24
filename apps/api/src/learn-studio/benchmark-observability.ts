import {db} from "../db/client.js";
import {generatedCourseSchema,safeGeneratedChart} from "./ai/text-provider.js";
import {matchReviewedPhysicsPreview,matchReviewedQuickPack} from "@peebee/shared/reviewed-quick-packs";
import {LEARN_LLM_PROVIDERS} from "./learning-ai-config.js";
import {GENERATION_CANCELLED} from "./generation-lifecycle.js";

const cases=[
 {id:"cake",label:"Quick Learn · sponge cake",brief:"How do I bake a sponge cake? English, beginner, useful cook-along.",anchors:[["Measured flour","200 g"],["Four eggs","4 medium eggs"],["Fan temperature","170°C"],["Baking time","20 minutes"]],sourceHosts:["bbcgoodfood.com"],interaction:"checklist"},
 {id:"history",label:"Quick Learn · French history",brief:"French Revolution and Napoleon, English; explain chronology, key causes and political change.",anchors:[["Revolution","1789"],["Republic","1792"],["Consulate","1799"],["Empire","1804"],["End of Empire","1815"]],sourceHosts:["assemblee-nationale.fr","napoleon.org","vie-publique.fr"],interaction:"timeline"},
 {id:"physics",label:"Deep preview · Uganda S4 Physics",brief:"Uganda UCE S4 Physics, Ohm's law and resistance, original worked problem and illustrative graph.",anchors:[["Resistance unit","Ω"],["Ohm's law","V=IR"],["Worked result","20 Ω"],["Curriculum page","page=48"]],sourceHosts:["ncdc.go.ug","uneb.ac.ug"],interaction:"chart"},
] as const;
export type BenchmarkCaseId=typeof cases[number]["id"];
const find=(id:string)=>cases.find(c=>c.id===id);
function baseline(id:BenchmarkCaseId){
 return id==="cake"?matchReviewedQuickPack("How do I bake a sponge cake?","English"):
 id==="history"?matchReviewedQuickPack("French Revolution and Napoleon","English","b"):
 matchReviewedPhysicsPreview({topic:"Ohm's law and resistance",language:"English",curriculum:"Uganda UCE S4 Physics",priorKnowledge:"Starting from scratch"});
}
export function benchmarkCases(){return cases.map(c=>({id:c.id,label:c.label,brief:c.brief,baseline:baseline(c.id)}));}
type Check={label:string;passed:boolean;detail:string};
export function assessBenchmarkCandidate(caseId:string,input:unknown){
 const def=find(caseId);if(!def)return null;
 const checks:Check[]=[];
 const add=(label:string,passed:boolean,detail:string)=>checks.push({label,passed,detail});
 const raw=JSON.stringify(input??null);
 if(raw.length>500_000)return {blocked:true,checks:[{label:"Payload size",passed:false,detail:"Candidate is larger than the bounded 500 KB benchmark."}],metrics:null,disclaimer:"No provider call or configuration change."};
 const schema=generatedCourseSchema.safeParse(input);
 add("Structured course schema",schema.success,schema.success?"Matches existing course contract.":"Invalid course structure; correct the candidate before review.");
 const unsafe=/<\/?(?:script|iframe|object|embed|style|html|img|svg|link)\b|javascript\s*:|on(?:error|load|click)\s*=/i.test(raw);
 add("Executable markup screen",!unsafe,unsafe?"Potential executable markup or embedded UI detected.":"No known executable markup detected by this screen.");
 // Even passing this limited screen is NOT a complete security/accuracy test.
 if(!schema.success)return {blocked:true,checks,metrics:null,disclaimer:"Schema and heuristic checks are not educational review; no model was called."};
 const c=schema.data,lessons=c.modules.flatMap(m=>m.lessons),slides=lessons.flatMap(l=>l.slides),questions=[...lessons.flatMap(l=>l.questions),...c.finalExam];
 const content=JSON.stringify(lessons.map(l=>({title:l.title,slides:l.slides,notes:l.studyNotes,audioScript:l.audioScript}))).toLowerCase();
 for(const [label,anchor] of def.anchors)add("Coverage: "+label,content.includes(anchor.toLowerCase()),"Literal fact/term anchor only; a human must verify context and correctness.");
 const urls=[...new Set(lessons.flatMap(l=>l.studyNotes.match(/https?:\/\/[^\s<>"'\])]+/g)??[]))];
 const allowed=(url:string)=>{try{const u=new URL(url);return u.protocol==="https:"&&def.sourceHosts.some(h=>u.hostname===h||u.hostname.endsWith("."+h));}catch{return false;}};
 const sourceEvidence=urls.some(allowed);const unfamiliar=urls.filter(u=>!allowed(u)).length;
 add("Reference-domain evidence",sourceEvidence&&unfamiliar===0,sourceEvidence?(unfamiliar?"Some references need independent checking.":"Expected source domain present; URL and claim still require verification."):"No expected institutional or recipe source in lesson notes.");
 add("Question integrity",questions.every(q=>q.correctIndex<q.options.length&&new Set(q.options.map(o=>o.trim().toLowerCase())).size===q.options.length),"Check answer indexing and duplicate options; educational correctness still requires review.");
 add("Relevant interaction",def.interaction==="checklist"?slides.some(s=>s.checklist?.length):def.interaction==="timeline"?slides.some(s=>s.template==="timeline_story"||s.decision):slides.some(s=>s.chart&&safeGeneratedChart(s.chart,urls.filter(allowed))),"Expected task-specific component is present and structurally valid.");
 add("Chart provenance",slides.every(s=>!s.chart||!!safeGeneratedChart(s.chart,urls.filter(allowed))),"Charts must be illustrative or use a listed candidate reference; source and units still require human checking.");
 return {blocked:checks.some(x=>!x.passed),checks,metrics:{modules:c.modules.length,lessons:lessons.length,slides:slides.length,interactive:slides.filter(s=>s.checklist?.length||s.decision||s.chart||s.template==="timeline_story").length,questions:questions.length,references:urls.length},
 disclaimer:"Passing means ready for manual review, NOT verified accuracy, licensing, privacy, production model eligibility or rollout approval. No model called; latency and monetary cost are not measured here."};
}

type JobMetricRow={status:unknown;mode:unknown;origin:unknown;provider:unknown;elapsed:unknown;cancelled:unknown;textMetrics?:unknown};
const knownProviders=new Set<string>([...LEARN_LLM_PROVIDERS.map(p=>p.value),"reviewed-pack","mock","fallback","reviewed-fixture","multiple-text-routes","gemini-2.5-flash-lite"]);
const pct=(list:number[],p:number)=>list.length?list[Math.ceil(list.length*p)-1]:null;
export function summarizeGenerationJobs(rows:JobMetricRow[],days:number,asOf:string){
 const sample=rows.slice(0,1000),byMode=new Map<string,{mode:string;total:number;completed:number;failed:number;cancelled:number;queued:number;running:number}>();
 const byRoute=new Map<string,{route:string;jobs:number;completed:number;failed:number}>();
 const totals={total:sample.length,completed:0,failed:0,cancelled:0,queued:0,running:0,unknown:0};
 const durations:number[]=[];
 type ObjectiveMetric={task:string;route:string;calls:number;completed:number;failedOrEmpty:number;reportedInputCalls:number;reportedOutputCalls:number;reportedInputTokens:number;reportedOutputTokens:number;elapsedMs:number;};
 const objectives=new Map<string,ObjectiveMetric>();
 const validNumber=(x:unknown,max:number)=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=0&&x<=max;
 for(const row of sample){
   const mode=["provider","admin"].includes(String(row.origin))?"professional":["quick","deep_trial","deep_paid"].includes(String(row.mode))?String(row.mode):"unknown";
   const outcome=Number(row.cancelled)===1?"cancelled":String(row.status);
   const state=["completed","failed","cancelled","queued","running"].includes(outcome)?outcome as "completed"|"failed"|"cancelled"|"queued"|"running":"unknown";
   totals[state]++;
   const m=byMode.get(mode)??{mode,total:0,completed:0,failed:0,cancelled:0,queued:0,running:0};m.total++;if(state!=="unknown")m[state]++;byMode.set(mode,m);
   const route=knownProviders.has(String(row.provider))?String(row.provider):"unknown-or-legacy";
   const r=byRoute.get(route)??{route,jobs:0,completed:0,failed:0};r.jobs++;if(state==="completed"||state==="failed")r[state]++;byRoute.set(route,r);
   if(state==="completed"&&row.elapsed!==null&&Number.isFinite(Number(row.elapsed))&&Number(row.elapsed)>=0)durations.push(Math.round(Number(row.elapsed)));
   try{
     const parsed=typeof row.textMetrics==="string"&&row.textMetrics.length<=20_000?JSON.parse(row.textMetrics):null;
     if(!Array.isArray(parsed))continue;
     for(const m of parsed.slice(0,24)){
       if(!m||!["outline","lesson","quiz"].includes(m.task)||!["completed","empty","failed"].includes(m.outcome)||!validNumber(m.elapsedMs,600_000))continue;
       const r=knownProviders.has(String(m.route))?String(m.route):"unknown-or-legacy",key=m.task+":"+r;
       const group=objectives.get(key)??{task:m.task,route:r,calls:0,completed:0,failedOrEmpty:0,reportedInputCalls:0,reportedOutputCalls:0,reportedInputTokens:0,reportedOutputTokens:0,elapsedMs:0};
       group.calls++;group.elapsedMs+=m.elapsedMs;
       if(m.outcome==="completed")group.completed++;else group.failedOrEmpty++;
       if(validNumber(m.inputTokens,100_000_000)){group.reportedInputCalls++;group.reportedInputTokens+=m.inputTokens;}
       if(validNumber(m.outputTokens,100_000_000)){group.reportedOutputCalls++;group.reportedOutputTokens+=m.outputTokens;}
       objectives.set(key,group);
     }
   }catch{/* Invalid or older telemetry is not a zero-usage report. */}
 }
 durations.sort((a,b)=>a-b);
 return {available:true,asOf,days,sampleLimit:1000,truncated:rows.length>1000,totals,
   completionRate:totals.completed+totals.failed?totals.completed/(totals.completed+totals.failed):null,
   byMode:[...byMode.values()],recordedRoutes:[...byRoute.values()],completedJobElapsedSeconds:{p50:pct(durations,.5),p95:pct(durations,.95),measured:durations.length},
   objectiveTextCalls:[...objectives.values()].map(({elapsedMs,...m})=>({...m,averageObjectiveElapsedMs:Math.round(elapsedMs/m.calls)})),
   usageDisclosure:"Only observed objective-call final responses with provider-reported token counts. An empty/failed objective can name its configured route, not a successful provider. Earlier failed fallback attempts, cancelled in-flight work, image/audio costs and invoices are not fully captured. Missing usage is not zero; elapsed time can include fallback attempts.",
   cost:null,costDisclosure:"Provider invoices and actual monetary charges are not measured here. Unknown cost is not zero.",routeDisclosure:"Recorded job route may be a configured route, not the actual billed fallback. Completion elapsed time uses creation to last job update, not time to first useful result."};
}
export async function readGenerationMetrics(days:number){
 try{
 const result=await db.execute({sql:`SELECT j.status,c.origin_mode AS origin,
   CASE WHEN json_valid(j.job_payload_json) THEN json_extract(j.job_payload_json,'$.learnerMode') ELSE NULL END AS mode,
   CASE WHEN json_valid(j.providers_json) THEN json_extract(j.providers_json,'$.text') ELSE NULL END AS provider,
   CASE WHEN json_valid(j.providers_json) THEN json_extract(j.providers_json,'$.textMetrics') ELSE NULL END AS textMetrics,
   CASE WHEN j.error_message=? THEN 1 ELSE 0 END AS cancelled,
   ROUND((julianday(j.updated_at)-julianday(j.created_at))*86400) AS elapsed
   FROM learn_generation_jobs j JOIN learn_courses c ON c.id=j.course_id
   WHERE j.created_at>=datetime('now',?) ORDER BY j.created_at DESC LIMIT 1001`,
     args:[GENERATION_CANCELLED,`-${Math.min(30,Math.max(1,Math.floor(days)))} days`]});
 return summarizeGenerationJobs(result.rows.map(row=>({status:row.status,mode:row.mode,origin:row.origin,provider:row.provider,elapsed:row.elapsed,cancelled:row.cancelled,textMetrics:row.textMetrics})),days,new Date().toISOString());
 }catch{return {available:false,reason:"Generation metrics schema unavailable; do not treat missing data as zero.",days};}
}
