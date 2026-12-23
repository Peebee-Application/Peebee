"use client";
import { useCallback,useEffect,useState } from "react";
import { circleElectionOffices,type CircleElectionOffice,type CircleElectionView } from "@peebee/shared";
import { api,errorMessage } from "../../lib/api";
import { CcDetails, CcNativeSelect, CcSummary } from "./circles/native";
const titles:Record<CircleElectionOffice,string>={chair:"Chairperson",vice_chair:"Vice-chairperson",secretary:"Secretary",treasurer:"Treasurer",money_counter:"Money counter",mobilizer:"Mobilizer"};
export function CircleElections({circleId,userId,admin}:{circleId:string;userId:string;admin:boolean}) {
 const [view,setView]=useState<CircleElectionView|null>(null);
 const [office,setOffice]=useState<CircleElectionOffice>("chair");
 const [statement,setStatement]=useState("");
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [choice,setChoice]=useState<string>("");
 const reload=useCallback(async()=>setView(await api.circleElections(circleId)),[circleId]);
 useEffect(()=>{let current=true;void api.circleElections(circleId).then(v=>{if(current)setView(v);}).catch(()=>{if(current)setView(null);});return()=>{current=false;};},[circleId]);
 async function run(work:()=>Promise<unknown>){setBusy(true);setError("");try{await work();await reload();setChoice("");}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}
 if(!view||(!view.canStart&&!view.election&&!view.offices.length&&!view.history.length))return null;
 const e=view.election;
 return <section className="clm-panel" aria-label="Circle officer elections">
 <h3 className="clr-h3">Officer elections</h3>
 <p className="clr-meeting-muted">Elected offices organize the group. Financial authority requires a separate accepted finance mandate. Ballots are private; a majority of the full membership elects a candidate.</p>
 {error&&<p role="alert">{error}</p>}
 {view.offices.length>0&&<div className="clm-stack">{view.offices.map(o=><div key={o.office} className="clm-agenda-card"><strong>{titles[o.office]}</strong><span>{o.name}</span></div>)}</div>}
 {!e&&admin&&view.canStart&&<form className="clm-stack" onSubmit={ev=>{ev.preventDefault();void run(()=>api.circleElectionCreate(circleId,office));}}><label>Elect an officer<CcNativeSelect value={office} onChange={ev=>setOffice(ev.target.value as CircleElectionOffice)}>{circleElectionOffices.map(o=><option key={o} value={o}>{titles[o]}</option>)}</CcNativeSelect></label><button className="clr-btn" disabled={busy}>Open nominations</button></form>}
 {e&&<div className="clm-stack"><strong>{titles[e.office]} · {e.status==="nominations"?"Nominations open":"Voting open"}</strong><small>{e.electorate} eligible members. Changing membership restarts the election.</small>
 {e.candidates.map(c=><div className="clm-agenda-card" key={c.user_id}><strong>{c.name}</strong><span>{c.statement}</span></div>)}
 {e.status==="nominations"&&!e.candidates.some(c=>c.user_id===userId)&&<form className="clm-stack" onSubmit={ev=>{ev.preventDefault();void run(()=>api.circleElectionNominate(circleId,e.id,statement));}}><label>Your nomination statement<textarea required maxLength={400} value={statement} onChange={ev=>setStatement(ev.target.value)}/></label><button className="clr-btn" disabled={busy}>Stand for election</button></form>}
 {e.status==="nominations"&&admin&&<div className="clm-hero-row"><button className="clr-btn" disabled={busy||!e.candidates.length} onClick={()=>void run(()=>api.circleElectionStart(circleId,e.id))}>Start voting</button><button className="clr-btn" disabled={busy} onClick={()=>void run(()=>api.circleElectionCancel(circleId,e.id))}>Cancel nominations</button></div>}
 {e.status==="voting"&&<><span>{e.cast} of {e.electorate} ballots received</span>{e.voted?<small>Your private ballot is recorded.</small>:<form className="clm-stack" onSubmit={ev=>{ev.preventDefault();void run(()=>api.circleElectionVote(circleId,e.id,choice==="abstain"?null:choice));}}><label>Choose one candidate<CcNativeSelect required value={choice} onChange={ev=>setChoice(ev.target.value)}><option value="">Select</option>{e.candidates.map(c=><option key={c.user_id} value={c.user_id}>{c.name}</option>)}<option value="abstain">Abstain</option></CcNativeSelect></label><small>Your vote cannot be changed.</small><button className="clr-btn" disabled={busy||!choice}>Cast private ballot</button></form>}<button className="clr-btn" disabled={busy} onClick={()=>void run(()=>api.circleElectionFinish(circleId,e.id))}>Publish result</button></>}
 </div>}
 {view.history.length>0&&<CcDetails><CcSummary>Election history</CcSummary>{view.history.map(h=><p key={h.id}>{titles[h.office]} · {h.status==="published"?(h.winner_id?h.winner_name:"No majority; no winner"):h.status} · {h.finished_at?.slice(0,10)}</p>)}</CcDetails>}
 </section>;
}
