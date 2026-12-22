"use client";
import {useState,type FormEvent} from "react";
import {api,errorMessage} from "../../lib/api";
import {CARD} from "./ui";
type Claim={id:string;title:string;organization_label:string;public_reference:string;authority_explanation:string;state:string;review_reason:string|null};
export function ProjectInstitutionReview(){
 const [claims,setClaims]=useState<Claim[]|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const path="/institution-admin";
 async function load(){setClaims((await api.clarionProjects<{claims:Claim[]}>(path+"/queue")).claims);}
 async function run(fn:()=>Promise<void>){if(busy)return;setBusy(true);setError("");try{await fn();await load();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}
 function review(e:FormEvent<HTMLFormElement>,claim:Claim){e.preventDefault();const f=new FormData(e.currentTarget);void run(async()=>{await api.clarionProjects(path+"/"+claim.id+"/review","POST",{decision:String(f.get("decision")),reason:String(f.get("reason")),confirmSyntheticOnly:f.get("confirm")==="on"});});}
 return <section className={CARD}><h2 className="text-lg font-bold">Sandbox institution review</h2><p className="text-sm text-ink-500">This verifies only test workflow. Do not submit or approve a real government identity using this screen.</p><button type="button" disabled={busy} className="rounded-xl p-3 text-gold" onClick={()=>void run(load)}>Open synthetic institution queue</button>{error&&<p role="alert" className="text-sm">{error}</p>}{claims&&claims.length===0&&<p>No synthetic claims.</p>}
 {claims?.map(c=><article className="rounded-xl border border-ink/10 p-3 space-y-2" key={c.id}><strong>{c.title} · {c.organization_label}</strong><p>{c.state}</p><p className="break-all">{c.public_reference}</p><p>{c.authority_explanation}</p>{c.review_reason&&<p>{c.review_reason}</p>}{["pending","sandbox_approved"].includes(c.state)&&<form className="space-y-2" onSubmit={e=>review(e,c)}><label className="block">Decision<select className="w-full" name="decision">{c.state==="pending"?<><option value="sandbox_approved">Approve synthetic review only</option><option value="declined">Decline</option></>:<option value="revoked">Revoke synthetic approval</option>}</select></label><label className="block">Review reason<textarea className="w-full" name="reason" required/></label><label><input type="checkbox" name="confirm" required/> Confirm synthetic-only review</label><button type="submit" disabled={busy} className="p-2 text-gold">Record decision</button></form>}</article>)}</section>;
}
