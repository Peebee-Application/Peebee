"use client";
import { projectForecastLines } from "../../lib/project-forecast-presentation";
import {useState,type FormEvent} from "react";
import {api,errorMessage} from "../../lib/api";
type Portfolio={items:{id:string;title:string;status:string;role:string;group_owned:boolean;progress:{total:number;done:number;overdue:number}|null;actions:string[]}[];truncated:boolean};
export function ProjectPortfolio({onOpen}:{onOpen:(id:string)=>void}){
 const [data,setData]=useState<Portfolio|null>(null),[error,setError]=useState("");
 return <section className="clr-inset space-y-2"><h2 className="clr-h3">My project portfolio</h2>{!data?<button className="clr-btn" onClick={()=>void api.clarionProjects<Portfolio>("/portfolio").then(setData,e=>setError(errorMessage(e)))}>Show my projects and next actions</button>:<><p>{data.items.length} accessible projects · {data.items.filter(p=>p.status==="active").length} active · {data.items.filter(p=>p.status==="completed").length} completed</p>{data.truncated&&<p>Showing the latest 100 accessible records; not a full portfolio total.</p>}{data.items.map(p=><article className="clr-card p-3 space-y-1" key={p.id}><strong>{p.title}</strong><p>{p.status} · {p.group_owned?"Group":"Individual"} · {p.progress?.done??0} of {p.progress?.total??0} milestones</p>{p.actions.map(a=><p key={a}>{a}</p>)}<button className="clr-btn" onClick={()=>onOpen(p.id)}>Open project</button></article>)}</>}{error&&<p role="alert">{error}</p>}</section>;
}
type NotificationItem={id:string;projectId:string;projectTitle:string;kind:string;message:string;targetId:string|null};
export function ProjectNotifications({onOpen}:{onOpen:(id:string)=>void}){
 const [items,setItems]=useState<NotificationItem[]|null>(null),[error,setError]=useState("");
 return <section className="clr-inset space-y-2"><h2 className="clr-h3">Project reminders and alerts</h2>{!items?<button className="clr-btn" onClick={()=>void api.clarionProjects<{notifications:NotificationItem[]}>("/notifications").then(r=>setItems(r.notifications),e=>setError(errorMessage(e)))}>Check project alerts</button>:items.length===0?<p className="clr-meta">No pending project alerts.</p>:items.map(n=><article className="clr-card p-3 space-y-1" key={n.id}><strong>{n.projectTitle}</strong><p>{n.message}</p><button className="clr-btn" onClick={()=>onOpen(n.projectId)}>Open project</button></article>)}{error&&<p role="alert">{error}</p>}</section>;
}
type Forecast={completedMilestones:number;totalMilestones:number;remainingMilestones:number;overdueMilestones:number;blockedMilestones:number;dueSoonMilestones:number;completedTasks:number;totalTasks:number;overdueTasks:number;targetDate:string|null;daysToTarget:number|null;scheduleHealth:string;budgetCapUgx:number|null;committedUgx:number|null;spentUgx:number|null;remainingBudgetUgx:number|null;budgetVarianceUgx?:number|null;spendingBasis?:"sandbox_ledger"|"reported_expenses"|null};
type Report={sandbox?:boolean;institutionReports?:{organization_label:string;report_date:string;body:string;public_reference:string;authority_state:string}[];audience:string;generatedAt:string;period:string;summary:{title:string;objective:string;status:string;targetDate?:string|null;closeout?:string|null;custodian?:string|null;maintenance?:string|null;communityMonitoring?:boolean};updates:{kind:string;body:string;observed_on:string|null;location_label:string|null;created_at:string}[];resources:{title:string;unit:string;target:number;committed:number;delivered:number}[];milestones:{title:string;workstream:string;status:string;due_date:string|null;evidence:string}[];tasks?:{milestone_title:string;title:string;status:string;due_date:string|null}[];forecast?:Forecast|null;financial:{mode:string;balance?:Record<string,number>;budget?:{label:string;cap:number;committed:number;spent:number}[];totals?:Record<string,number>}|null};
const money=(x:number)=>"UGX "+Number(x).toLocaleString("en-UG");
function csvCell(value:unknown){const raw=String(value??"").replace(/\r?\n/g," ");const safe=/^[=+\-@\t\r]/.test(raw)?"'"+raw:raw;return /[",]/.test(safe)?`"${safe.replaceAll('"','""')}"`:safe;}
function reportCsv(r:Report){
 const rows:string[][]=[["Section","Item","Status_or_Unit","Date_or_Target","Detail_or_Amount"]];
 rows.push(["Summary",r.summary.title,r.summary.status,r.summary.targetDate??"",r.summary.objective]);
 if(r.forecast)rows.push(["Forecast","Schedule health",r.forecast.scheduleHealth,r.forecast.targetDate??"",`${r.forecast.completedMilestones}/${r.forecast.totalMilestones} milestones, ${r.forecast.completedTasks}/${r.forecast.totalTasks} tasks`]);
 if(r.forecast)for(const line of projectForecastLines(r.forecast))rows.push(["Forecast","Planning finances","","",line]);
 for(const m of r.milestones)rows.push(["Milestone",m.title,m.status,m.due_date??"",m.evidence||m.workstream]);
 for(const t of (r.tasks??[]))rows.push(["Task",t.title,t.status,t.due_date??"",t.milestone_title]);
 for(const x of r.resources)rows.push(["Resource",x.title,x.unit,String(x.target),`delivered=${x.delivered}; committed=${x.committed}`]);
 for(const u of r.updates)rows.push(["Update",u.kind,u.location_label??"",u.observed_on??u.created_at,u.body]);
 if(r.financial){
  for(const [k,v] of Object.entries(r.financial.balance??r.financial.totals??{}))rows.push(["Finance",k,r.financial.mode,"",String(v)]);
  for(const b of (r.financial.budget??[]))rows.push(["Budget",b.label,"cap="+b.cap,"committed="+b.committed,"spent="+b.spent]);
 }
 return rows.map(line=>line.map(csvCell).join(",")).join("\n")+"\n";
}
function reportText(r:Report){const s=r.summary;
 return [s.title,(r.sandbox===false?"Clarion live accountability report · ":"Clarion sandbox accountability report · ")+r.audience+" audience","Generated "+r.generatedAt,r.period,"",s.objective,"Status: "+s.status+(s.targetDate?" · Target "+s.targetDate:""),s.communityMonitoring?"Community monitoring; not an official authority record.":"",s.closeout?"Closeout: "+s.closeout:"",s.custodian?"Custodian: "+s.custodian:"",s.maintenance?"Maintenance: "+s.maintenance:"",...(r.forecast?["","FORECAST","Schedule health: "+r.forecast.scheduleHealth.replaceAll("_"," ")+" · Milestones "+r.forecast.completedMilestones+"/"+r.forecast.totalMilestones+" · Tasks "+r.forecast.completedTasks+"/"+r.forecast.totalTasks+(r.forecast.daysToTarget!==null?" · Days to target: "+r.forecast.daysToTarget:""),...projectForecastLines(r.forecast)]:[]),"","PROGRESS",...r.milestones.map(m=>"• "+m.title+" · "+m.status+(m.due_date?" · "+m.due_date:"")+(m.evidence?" — "+m.evidence:"")),...(r.tasks&&r.tasks.length?["","TASKS",...r.tasks.map(t=>"• "+t.title+" ("+t.milestone_title+") · "+t.status+(t.due_date?" · "+t.due_date:""))]:[]),"","RESOURCES",...r.resources.map(x=>"• "+x.title+": "+x.delivered+" received, "+x.committed+" pledged, "+x.target+" target "+x.unit),...(r.institutionReports&&r.institutionReports.length?["","SYNTHETIC INSTITUTION REPORTS (not actual verification)",...r.institutionReports.map(x=>"• "+x.report_date+" · "+x.organization_label+" · "+x.authority_state+": "+x.body+" · Declared source "+x.public_reference)]:[]),"","UPDATES",...r.updates.map(u=>"• "+u.created_at+" · "+(u.kind==="observation"?"Unverified community observation":u.kind==="response"?"Organizer response":"Organizer update")+": "+u.body),...(r.financial?["","FINANCES — "+r.financial.mode,...Object.entries(r.financial.balance??r.financial.totals??{}).map(([k,v])=>k.replaceAll("_"," ")+": "+(k==="disputes"?v:money(v))),...(r.financial.budget??[]).map(b=>b.label+" · Cap "+money(b.cap)+" · Committed "+money(b.committed)+" · Paid "+money(b.spent))]:[])].filter(x=>x!=="").join("\n");}
async function saveOrCopy(filename:string,content:string,mime:string,onNotice:(m:string)=>void){
 const blob=new Blob([content],{type:mime});
 try{
  const file=new File([blob],filename,{type:mime});
  if(typeof navigator!=="undefined"&&typeof navigator.canShare==="function"&&navigator.canShare({files:[file]})){
   await navigator.share({files:[file],title:filename});
   onNotice("Statement shared.");
   return;
  }
 }catch{}
 try{
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a");a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  onNotice("Statement download started.");
 }catch{
  try{await navigator.clipboard.writeText(content);onNotice("Statement copied to clipboard.");}catch{onNotice("Unable to export automatically; copy from preview.");}
 }
}
export function ProjectReports({projectId,role,audience,status,onReuse}:{projectId:string;role?:string|null;audience:string;status?:string;onReuse:(id:string)=>void}){
 const [report,setReport]=useState<Report|null>(null),[error,setError]=useState(""),[notice,setNotice]=useState(""),[reuse,setReuse]=useState(false);
 const path="/"+encodeURIComponent(projectId);
 async function preview(mode:string){setError("");setNotice("");setReport(null);try{setReport(await api.clarionProjects<Report>(path+"/report?audience="+mode));}catch(e){setError(errorMessage(e));}}
 function copy(e:FormEvent<HTMLFormElement>){e.preventDefault();const f=new FormData(e.currentTarget);void api.clarionProjects<{id:string}>(path+"/reuse","POST",{title:String(f.get("title")),objective:String(f.get("objective")),includeMilestones:f.get("milestones")==="on",confirm:f.get("confirm")==="on"}).then(r=>onReuse(r.id),e=>setError(errorMessage(e)));}
 return <section className="clr-inset space-y-2"><h2 className="clr-h3">Project report and reusable plan</h2>{error&&<p role="alert">{error}</p>}{notice&&<p className="clr-meta" role="status">{notice}</p>}<div className="flex flex-wrap gap-2">{role&&<button className="clr-btn" onClick={()=>void preview("members")}>Preview member report</button>}{audience==="public"&&status!=="draft"&&<button className="clr-btn" onClick={()=>void preview("public")}>Preview public report</button>}{role==="owner"&&<button className="clr-btn" onClick={()=>setReuse(!reuse)}>Reuse plan in a new project</button>}</div>
 {report&&<article className="clr-card p-3 space-y-2"><strong>Audience: {String(report.audience)}</strong><p>{report.audience==="members"?"Contains member-only information. Do not share outside authorized participants.":"Approved public summary and updates only; no private records."}</p><pre className="whitespace-pre-wrap break-words text-sm max-h-72 overflow-auto">{reportText(report)}</pre><div className="flex flex-wrap gap-2"><button className="clr-btn" onClick={()=>void saveOrCopy("clarion-project-"+String(report.audience)+"-report.txt",reportText(report),"text/plain;charset=utf-8",setNotice)}>Download text report</button><button className="clr-btn" onClick={()=>void saveOrCopy("clarion-project-"+String(report.audience)+"-statement.csv",reportCsv(report),"text/csv;charset=utf-8",setNotice)}>Download CSV statement</button></div></article>}
 {reuse&&<form className="space-y-2" onSubmit={copy}><p>Creates a new private, unfunded draft owned by you. No people, payments, deadlines, documents or evidence are copied.</p><label>New project name<input className="clr-field w-full" name="title" required/></label><label>New objective<textarea className="clr-field w-full" name="objective" required/></label><label><input type="checkbox" name="milestones"/> Copy milestone names, workstreams, dependencies and tasks</label><label><input type="checkbox" name="confirm" required/> I confirm the copied structure is suitable for this new project</label><button className="clr-btn">Create reusable draft</button></form>}
 </section>;
}


// Access follows the original contributor, not current group membership.
export function GroupFundingReceipts(){
 const [receipts,setReceipts]=useState<{projectReference:string;id:string;amount:number;created_at:string;refund_amount:number|null;refund_status:string|null}[]|null>(null),[error,setError]=useState("");
 return <section className="clr-inset space-y-2"><h2 className="clr-h3">My group-project funding receipts</h2><p>Your own synthetic contribution and refund history remains available even if you leave a group. No private group records are shown.</p><button className="clr-btn" onClick={()=>void api.clarionProjects<{receipts:NonNullable<typeof receipts>}>("/my-group-funding").then(r=>setReceipts(r.receipts),e=>setError(errorMessage(e)))}>Show my funding receipts</button>{error&&<p role="alert">{error}</p>}{receipts&&receipts.length===0&&<p>No group-project contributions.</p>}{receipts?.map(r=><article key={r.id} className="clr-card p-3 space-y-1"><strong>{money(r.amount)} · Sandbox receipt</strong><p>{r.created_at} · {r.id}</p><p className="break-all">Project reference: {r.projectReference}</p><p>{r.refund_status?"Proportional return: "+money(r.refund_amount??0)+" · "+r.refund_status:"No return prepared; contribution remains in project accounting."}</p></article>)}</section>;
}
