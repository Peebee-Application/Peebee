"use client";
import { useEffect,useState } from "react";
import type { CircleShortResponse,CircleShortIntent,CircleSmsTemplate } from "@peebee/shared";
import { api,errorMessage } from "../../lib/api";
import { CcNativeSelect, CcNumberInput } from "./circles/native";
const templates:Record<CircleSmsTemplate,string>={payment_update:"Private payment update",loan_update:"Private Circle update",meeting_reminder:"Private meeting reminder",circle_action:"Private action reminder"};
export function CircleShortMenu({circleId,cycleId,onDraft}:{circleId:string;cycleId:string;onDraft:(draft:CircleShortIntent)=>void}){
 const [status,setStatus]=useState<Awaited<ReturnType<typeof api.circleChannelStatus>>|null>(null);
 const [session,setSession]=useState<CircleShortResponse|null>(null),[startKey,setStartKey]=useState(""),[choice,setChoice]=useState("");
 const [pending,setPending]=useState<{sequence:number;choice:string}|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[template,setTemplate]=useState<CircleSmsTemplate>("payment_update"),[sms,setSms]=useState("");
 useEffect(()=>{let active=true;void api.circleChannelStatus(circleId,cycleId).then(r=>{if(active)setStatus(r);}).catch(()=>{if(active)setStatus(null);});return()=>{active=false;};},[circleId,cycleId]);
 async function start(newSession=false){setBusy(true);setError("");const key=newSession||!startKey?crypto.randomUUID():startKey;setStartKey(key);try{setSession(await api.circleShortStart(circleId,cycleId,key));setPending(null);setChoice("");}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}
 async function step(value:string){if(!session)return;const request=pending??{sequence:session.nextSequence,choice:value};setPending(request);setBusy(true);setError("");try{setSession(await api.circleShortStep(circleId,cycleId,session.sessionId,request.sequence,request.choice));setPending(null);setChoice("");}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}
 async function review(id:string){setBusy(true);setError("");try{onDraft(await api.circleShortIntent(circleId,cycleId,id));}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}
 async function preview(){setBusy(true);setError("");setSms("");try{const result=await api.circleSmsPreview(circleId,cycleId,template);setSms(result.text);}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}
 if(!status||(!status.shortMenuEnabled&&!status.smsPreviewEnabled))return null;
 return <section className="clm-panel" aria-label="Low-bandwidth Circle access">
 <h3 className="clr-h3">Low-bandwidth access</h3>
 <p>Authenticated Sandbox preview of the short-menu engine. A telecom operator dial-in is not connected. No text message is sent and no funds move from this menu.</p>{error&&<p role="alert">{error}</p>}
 {status.shortMenuEnabled&&<section className="clm-stack" aria-label="Authenticated short menu">
 {!session||session.screen.terminal?<button className="clr-btn" disabled={busy} onClick={()=>void start(!!session)}>Start short menu</button>:<>
 <pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{session.screen.text}</pre>
 {session.screen.intentId&&<button className="clr-btn" disabled={busy} onClick={()=>void review(session.screen.intentId!)}>Review prepared draft in Peebee</button>}
 {session.screen.amountInput&&<form className="clm-stack" onSubmit={e=>{e.preventDefault();void step(choice);}}><label>Enter whole number<CcNumberInput min="1" max="1000000000" required value={choice} disabled={busy||!!pending} onChange={e=>setChoice(e.target.value)}/></label><button className="clr-btn" disabled={busy||!!pending}>Prepare draft</button></form>}
 <div className="clm-stack">{session.screen.actions.map(a=><button key={a.choice} className="clr-btn" disabled={busy||!!pending} onClick={()=>void step(a.choice)}>{a.choice}. {a.label}</button>)}</div>
 {pending&&<button className="clr-btn" disabled={busy} onClick={()=>void step(pending.choice)}>Retry same menu step</button>}
 <button className="clr-btn" disabled={busy} onClick={()=>void start(true)}>Restart menu</button>
 </>}
 </section>}
 {status.smsPreviewEnabled&&<section className="clm-stack" aria-label="Private SMS template preview"><strong>SMS template preview (not sent)</strong><label>Template<CcNativeSelect value={template} onChange={e=>setTemplate(e.target.value as CircleSmsTemplate)}>{Object.entries(templates).map(([key,label])=><option key={key} value={key}>{label}</option>)}</CcNativeSelect></label><button className="clr-btn" disabled={busy} onClick={()=>void preview()}>Preview message only</button>{sms&&<div className="clm-agenda-card"><span>{sms}</span><small>Preview only · no recipient or delivery.</small></div>}</section>}
 </section>;
}
