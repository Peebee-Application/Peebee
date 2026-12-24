"use client";
import {useState,type FormEvent} from "react";
import {api,errorMessage} from "../../lib/api";
type Case={id:string;project_id:string;reason:string;original_contributed:number;original_pending:number;state:string};
type Eligible={project_id:string;contributed:number;refunded:number;pending:number};
type Event={case_id:string;state:string;reason:string;created_at:string};
type Recovery={cases:Case[];eligible:Eligible[];events:Event[]};
export function ProjectRecovery(){
 const [data,setData]=useState<Recovery|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 async function load(){setData(await api.clarionProjects<Recovery>("/recovery/my-cases"));}
 async function run(fn:()=>Promise<void>){setBusy(true);setError("");try{await fn();await load();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}
 function submit(e:FormEvent<HTMLFormElement>,p:string){e.preventDefault();const f=new FormData(e.currentTarget);void run(async()=>{await api.clarionProjects("/recovery/"+p+"/submit","POST",{reason:String(f.get("reason")),confirmSyntheticOnly:f.get("confirm")==="on"});});}
 return <section className="clr-inset space-y-2"><h2 className="clr-h3">My project funding recovery</h2><p>Request reviewed help for a blocked synthetic group project or pending return, even if you left the group. A case does not authorize a payment or appoint a new manager.</p><button type="button" className="clr-btn" disabled={busy} onClick={()=>void run(load)}>Show recovery options</button>{error&&<p role="alert">{error}</p>}
 {data?.eligible.filter(e=>!data.cases.some(c=>c.project_id===e.project_id&&c.state!=="verified_existing_resolution")).map(e=><form className="clr-card p-3 space-y-2" key={e.project_id} onSubmit={ev=>submit(ev,e.project_id)}><p className="break-all">Project reference: {e.project_id}</p><p>Your contribution: UGX {e.contributed.toLocaleString()} · Pending return: UGX {e.pending.toLocaleString()}</p><label className="block">What needs review?<textarea className="clr-field w-full" name="reason" required maxLength={800}/></label><label className="block"><input type="checkbox" name="confirm" required/> Synthetic sandbox case only</label><button className="clr-btn" disabled={busy}>Submit recovery case</button></form>)}
 {data?.cases.map(c=><article className="clr-card p-3 space-y-1" key={c.id}><strong>{c.state.replaceAll("_"," ")}</strong><p className="break-all">Project reference: {c.project_id}</p><p>{c.reason}</p>{data.events.filter(e=>e.case_id===c.id).map((e,i)=><p key={i}>{e.created_at} · {e.state.replaceAll("_"," ")}: {e.reason}</p>)}</article>)}{data&&data.cases.length===0&&data.eligible.length===0&&<p>No recovery cases or eligible blocked projects.</p>}</section>;
}
