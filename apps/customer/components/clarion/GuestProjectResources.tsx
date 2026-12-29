"use client";
import { useEffect,useState,type FormEvent } from "react";
import { api } from "@/lib/api";
import { recordedResourceOutcome } from "../../lib/project-resource-presentation";
type Resource={id:string;title:string;unit:string;target:number;committed:number;delivered:number};
type GuestOption={resource_id:string;accepted:string;general_area:string;window_label:string};
type Pledge={id:string;resource_id:string;resource_title:string;unit:string;quantity:number;received:number;status:string;review_state:string;review_note:string|null;resolution:string|null};
type Data={options:GuestOption[];pledges:Pledge[];canConfigure:boolean;maxQuantity:number};
type Receipt={projectTitle:string;resourceTitle:string;unit:string;quantity:number;received:number;status:string;instructions:string|null;canTravel:boolean;review:string;resolution:string|null};
const base="/guest-resource";
const msg=(e:unknown)=>e instanceof Error?e.message:"Unable to finish. Keep your private receipt and retry.";
const secret=()=>Array.from(crypto.getRandomValues(new Uint8Array(32))).map(b=>b.toString(16).padStart(2,"0")).join("");
function receiptLink(token:string){const basePath=typeof window!=="undefined"&&window.location.pathname.startsWith("/clarion-web")?"/clarion-web/projects":"/clarion/projects";return new URL(basePath+"#guest="+token,window.location.origin).toString();}
function ReceiptPanel({token,receipt,reload}:{token:string;receipt:Receipt;reload:()=>Promise<void>}){
 const [error,setError]=useState(""),[busy,setBusy]=useState(false),[note,setNote]=useState("");
 async function action(kind:"cancel"|"review"){setBusy(true);setError("");try{await api.clarionProjects(base+"/action","POST",{secret:token,action:kind,...(kind==="review"?{note}:{})});await reload();}catch(e){setError(msg(e));}finally{setBusy(false);}}
 return <section className="clr-inset space-y-2"><h2 className="clr-h3">Your private resource receipt</h2><p>{receipt.projectTitle} · {receipt.resourceTitle}</p><p>{receipt.quantity} {receipt.unit} offered · {receipt.received} received</p>
 {receipt.status==="pending"&&<p role="status">Waiting for the coordinator. Do not travel until drop-off is confirmed.</p>}
 {receipt.status==="confirmed"&&<p role="status">{receipt.canTravel?"Confirmed drop-off: "+receipt.instructions:"The project is not currently active. Do not travel."}</p>}
 {receipt.status==="delivered"&&<p>{recordedResourceOutcome(receipt.quantity,receipt.received,receipt.status)??"Recorded outcome needs review"}</p>}
 {receipt.status==="cancelled"&&<p>{recordedResourceOutcome(receipt.quantity,receipt.received,receipt.status)??"Recorded outcome needs review"}</p>}
 <p className="clr-meta">Save this private link. Anyone holding it can view and manage this offer; do not share it publicly. No account or payment is required.</p>
 <a className="underline break-all" href={receiptLink(token)}>Open private receipt</a>
 {["pending","confirmed"].includes(receipt.status)&&<button className="clr-btn" disabled={busy} onClick={()=>void action("cancel")}>Cancel my offer</button>}
 {receipt.status==="delivered"&&receipt.review==="none"&&<form className="space-y-2" onSubmit={e=>{e.preventDefault();void action("review");}}><label>Ask the coordinator to check the count<textarea className="clr-field w-full" required maxLength={400} value={note} onChange={e=>setNote(e.target.value)}/></label><button className="clr-btn" disabled={busy}>Request count review</button></form>}
 {receipt.review==="pending"&&<p role="status">Under review. Recorded received quantity remains unchanged.</p>}{receipt.review==="resolved"&&<p>Review resolved: {receipt.resolution}</p>}{error&&<p role="alert">{error}</p>}</section>
}
export function GuestPrivateReceipt({token}:{token:string}){
 const [receipt,setReceipt]=useState<Receipt|null>(null),[error,setError]=useState("");
 async function load(){try{setReceipt(await api.clarionProjects<Receipt>(base+"/receipt","POST",{secret:token}));setError("");}catch(e){setError(msg(e));}}
 useEffect(()=>{void load();},[token]);
 return receipt?<ReceiptPanel token={token} receipt={receipt} reload={load}/>:<section className="clr-inset"><h2 className="clr-h3">Private resource receipt</h2>{error?<><p role="alert">{error}</p><button onClick={()=>void load()} className="clr-btn">Try again</button></>:<p>Opening receipt…</p>}</section>;
}
function GuestOffer({projectId,resource,option,max,onChange}:{projectId:string;resource:Resource;option:GuestOption;max:number;onChange:()=>void}){
 const key="clarion.guest.offer."+projectId+"."+resource.id;
 const [attempt,setAttempt]=useState<{secret:string;quantity:number}|null>(null),[receipt,setReceipt]=useState<Receipt|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 useEffect(()=>{try{const r=localStorage.getItem(key);if(r)setAttempt(JSON.parse(r));}catch{}},[key]);
 async function offer(e:FormEvent<HTMLFormElement>){e.preventDefault();setBusy(true);setError("");try{
 const data=new FormData(e.currentTarget),a=attempt??{secret:secret(),quantity:Number(data.get("quantity"))};
 if(!attempt){localStorage.setItem(key,JSON.stringify(a));setAttempt(a);}
 const r=await api.clarionProjects<Receipt>(base+"/offer","POST",{projectId,resourceId:resource.id,quantity:a.quantity,secret:a.secret});setReceipt(r);onChange();
 }catch(e){setError(msg(e));}finally{setBusy(false);}}
 async function reload(){if(!attempt)return;setReceipt(await api.clarionProjects<Receipt>(base+"/receipt","POST",{secret:attempt.secret}));onChange();}
 return <section className="clr-card p-3 space-y-2"><h3>{resource.title}</h3><p>Accepted: {option.accepted}</p><p>General area: {option.general_area} · Expected window: {option.window_label}</p><p>Do not travel until the coordinator confirms your drop-off.</p>
 {receipt&&attempt?<ReceiptPanel token={attempt.secret} receipt={receipt} reload={reload}/>:<form className="space-y-2" onSubmit={offer}>{attempt?<><p>Recover your original offer of {attempt.quantity} {resource.unit}.</p><a className="underline break-all" href={receiptLink(attempt.secret)}>Open private receipt</a></>:<label>Quantity offered<input className="clr-field w-full" type="number" name="quantity" min={1} max={Math.min(max,resource.target-resource.committed-resource.delivered)} required/></label>}
 <button className="clr-btn clr-btn--gold" disabled={busy||(!attempt&&resource.target<=resource.committed+resource.delivered)} type="submit">{attempt?"Recover offer":"Offer without an account"}</button></form>}{error&&<p role="alert">{error}</p>}</section>
}
export function GuestProjectResources({projectId,resources,coordinator,signedIn,onChange}:{projectId:string;resources:Resource[];coordinator:boolean;signedIn:boolean;onChange:()=>void}){
 const [data,setData]=useState<Data|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[saved,setSaved]=useState<{secret:string;quantity:number}[]>([]);
 const path="/"+encodeURIComponent(projectId);
 async function load(){try{setData(await api.clarionProjects<Data>(path+"/guest-resources"));}catch{setData(null);}}
 useEffect(()=>{void load();},[projectId]);
 useEffect(()=>{try{const prefix="clarion.guest.offer."+projectId+".";setSaved(Object.keys(localStorage).filter(k=>k.startsWith(prefix)).map(k=>JSON.parse(localStorage.getItem(k)??"null")).filter(a=>a&&/^[a-f0-9]{64}$/.test(a.secret)&&Number.isInteger(a.quantity)));}catch{}},[projectId,resources]);
 async function change(url:string,body:unknown){setBusy(true);setError("");try{await api.clarionProjects(url,"POST",body);await load();onChange();}catch(e){setError(msg(e));}finally{setBusy(false);}}
 if(!data)return null;
 return <>{!signedIn&&data.options.length===0&&saved.length>0&&<section className="clr-inset"><h2 className="clr-h3">Your saved private offers</h2>{saved.map(a=><p key={a.secret}><a className="underline break-all" href={receiptLink(a.secret)}>Recover offer of {a.quantity}</a></p>)}</section>}{!signedIn&&data.options.length>0&&<section className="clr-inset space-y-2"><h2 className="clr-h3">Offer resources without installing Peebee</h2>{data.options.map(option=>{const r=resources.find(x=>x.id===option.resource_id);return r?<GuestOffer key={r.id} projectId={projectId} resource={r} option={option} max={data.maxQuantity} onChange={onChange}/>:null;})}</section>}
 {coordinator&&(data.canConfigure||data.pledges.length>0)&&<section className="clr-inset space-y-2"><h2 className="clr-h3">Guest resource coordination</h2>
 {data.canConfigure&&resources.map(r=><form key={r.id} className="clr-card p-3 space-y-2" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void change(path+"/guest-resources/"+encodeURIComponent(r.id)+"/configure",{accepted:String(f.get("accepted")),generalArea:String(f.get("area")),windowLabel:String(f.get("window")),enabled:f.get("enabled")==="on"});}}><h3>{r.title}</h3><p>Public resource requests only. Never enter a private home or exact address here.</p><label>Accepted items<input required maxLength={300} name="accepted" className="clr-field w-full" defaultValue={data.options.find(x=>x.resource_id===r.id)?.accepted}/></label><label>General area<input required maxLength={120} name="area" className="clr-field w-full" defaultValue={data.options.find(x=>x.resource_id===r.id)?.general_area}/></label><label>Expected drop-off window<input required maxLength={160} name="window" className="clr-field w-full" defaultValue={data.options.find(x=>x.resource_id===r.id)?.window_label}/></label><label><input type="checkbox" name="enabled" defaultChecked={data.options.some(x=>x.resource_id===r.id)}/> Accept guest offers</label><button className="clr-btn" disabled={busy}>Save guest resource setup</button></form>)}
 {data.pledges.map(q=><article key={q.id} className="clr-card p-3 space-y-2"><p>{q.resource_title} · {q.quantity} {q.unit} offered · {q.received} received · {q.status}</p>{["delivered","cancelled"].includes(q.status)&&<p>{recordedResourceOutcome(q.quantity,q.received,q.status)??"Recorded outcome needs review"}</p>}{q.status==="pending"&&<form className="space-y-2" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void change(path+"/guest-pledges/"+q.id,{action:"confirm",instructions:String(f.get("instructions"))});}}><label>Private approved drop-off instructions<textarea className="clr-field w-full" required maxLength={400} name="instructions"/></label><button className="clr-btn" disabled={busy}>Confirm drop-off</button></form>}{["pending","confirmed"].includes(q.status)&&<button disabled={busy} className="clr-btn" onClick={()=>void change(path+"/guest-pledges/"+q.id,{action:"cancel"})}>Cancel guest pledge</button>}
 {q.status==="confirmed"&&<form className="space-y-2" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void change(path+"/guest-pledges/"+q.id,{action:"deliver",received:Number(f.get("received"))});}}><label>Actual quantity received<input className="clr-field w-full" type="number" min={0} max={q.quantity} required name="received"/></label><label className="block"><input type="checkbox" required/> I understand this closes the offer and any unreceived quantity will no longer be reserved.</label><button className="clr-btn" disabled={busy}>Record guest handover and close offer</button></form>}
 {q.review_state==="pending"&&<form className="space-y-2" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void change(path+"/guest-pledges/"+q.id,{action:"resolve",received:Number(f.get("received")),reason:String(f.get("reason"))});}}><p>Count review: {q.review_note}</p><label>Verified quantity<input className="clr-field w-full" type="number" min={0} max={q.quantity} required name="received" defaultValue={q.received}/></label><label>Review evidence<textarea className="clr-field w-full" required maxLength={400} name="reason"/></label><button className="clr-btn" disabled={busy}>Resolve count review</button></form>}</article>)}
 {error&&<p role="alert">{error}</p>}</section>}</>;
}
