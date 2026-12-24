"use client";
import {useEffect,useState} from "react";
import type {SproutsCustodyView} from "@peebee/shared";
import {adminRequest,requestErrorMessage} from "../../../lib/admin-request";
export function SproutsCustodyReview({canManage}:{canManage:boolean}){
 const [view,setView]=useState<SproutsCustodyView|null>(null),[selected,setSelected]=useState(""),[checked,setChecked]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 async function load(){setView(await adminRequest<SproutsCustodyView>("/admin/sprouts-custody"))}
 useEffect(()=>{void load().catch(e=>setMessage(requestErrorMessage(e)))},[]);
 const review=view?.cases.find(c=>c.id===selected&&c.status==="review_requested");
 async function act(decision:"retain"|"clear"){if(!review||!checked||!canManage)return;setBusy(true);setMessage("");try{await adminRequest("/admin/sprouts-custody/"+encodeURIComponent(review.id)+"/review",{method:"POST",body:{revision:review.revision,decision,independentEvidenceConfirmed:true}});await load();setSelected("");setChecked(false);setMessage(decision==="clear"?"Synthetic restriction cleared; old passes remain revoked. No release authorized.":"Restriction retained.")}catch(e){setMessage(requestErrorMessage(e));await load().catch(()=>{})}finally{setBusy(false)}}
 if(!view?.ready)return null;
 return <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold text-lg">Independent Sprouts custody review</h2><p className="text-sm">Synthetic case review, not legal custody. A school's review request is required; clearance never releases a child, restores a pass or changes guardian authority.</p>
 {view.cases.map(c=><p className="text-sm" key={c.id}>{c.schoolId} · {c.learnerRef} · {c.reason.replaceAll("_"," ")} · {c.status.replaceAll("_"," ")}</p>)}
 <label className="block">School-requested review<select className="w-full rounded-xl border p-3" value={selected} onChange={e=>{setSelected(e.target.value);setChecked(false)}}><option value="">Choose</option>{view.cases.filter(c=>c.status==="review_requested").map(c=><option key={c.id} value={c.id}>{c.schoolId} · {c.learnerRef}</option>)}</select></label>
 {review&&<><label className="flex gap-2"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/>I independently verified the synthetic review evidence.</label><div className="flex flex-wrap gap-2"><button disabled={!checked||!canManage||busy} className="rounded-xl border p-3" onClick={()=>void act("retain")}>Retain restriction</button><button disabled={!checked||!canManage||busy} className="rounded-xl bg-gold text-black p-3" onClick={()=>void act("clear")}>Clear synthetic restriction</button></div></>}
 {message&&<p role="status">{message}</p>}</section>
}
