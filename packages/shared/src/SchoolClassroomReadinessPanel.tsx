"use client";
import {SchoolPrivateClassroomPanel,type PrivateSchoolApi} from "./SchoolPrivateClassroomPanel.js";
import {useEffect,useState} from "react";

type Mode="fixed_indoor"|"portable_indoor"|"portable_outdoor";
type View={ready:boolean;environment?:"live"|"sandbox";owner:boolean;teacher:boolean;student:boolean;teacherRoles:{id:string;accountId:string;revision:number}[];plan:{status:string;captureMode:string;revision:number;teacherRoleId?:string}|null;mediaAvailable:false};
type Api=PrivateSchoolApi & {schoolClassroomReadiness:(id:string)=>Promise<View>;schoolProposeClassroom:(id:string,input:{teacherRoleId:string;captureMode:Mode;revision:number})=>Promise<unknown>;schoolCheckClassroom:(id:string,revision:number)=>Promise<unknown>;schoolReviewClassroom:(id:string,revision:number,approve:boolean)=>Promise<unknown>};
export function SchoolClassroomReadinessPanel({sessionId,api,blocked,errorMessage}:{sessionId:string;api:Api;blocked:()=>boolean;errorMessage:(e:unknown)=>string}){
 const [view,setView]=useState<View|null>(null),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false),[role,setRole]=useState(""),[mode,setMode]=useState<Mode>("fixed_indoor"),[checks,setChecks]=useState<boolean[]>([false,false,false,false]);
 async function load(){if(blocked())return;const v=await api.schoolClassroomReadiness(sessionId);setView(v);setRole(v.plan?.teacherRoleId??"");setMode((v.plan?.captureMode as Mode)??"fixed_indoor");setChecks([false,false,false,false])}
 useEffect(()=>{void load().catch(e=>setNotice(errorMessage(e)))},[sessionId]);
 async function act(f:()=>Promise<unknown>){if(blocked())return;setBusy(true);setNotice("");try{await f();await load();setNotice("Readiness updated. This does not activate media.")}catch(e){setNotice(errorMessage(e));await load().catch(()=>{})}finally{setBusy(false)}}
 const plan=view?.plan,live=view?.environment==="live";
 return <><section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold">Classroom readiness</h2><p className="text-sm">{live?"Teacher and board capture only. Readiness is not permission to broadcast or record.":"Synthetic school pilot. Teacher and board capture only; no live video, recordings, viewer links or attendance are created here."}</p>{notice&&<p role="status">{notice}</p>}{!view?.ready?<p>Readiness is unavailable for this session.</p>:<>
 <p>Readiness: {plan?.status??"Not approved"}</p>{plan&&<p>Capture setup: {plan.captureMode.replaceAll("_"," ")}</p>}
 {view.owner&&<><label>Verified session teacher<select className="w-full rounded-xl border p-3" value={role} onChange={e=>setRole(e.target.value)}><option value="">Choose teacher</option>{view.teacherRoles.map(r=><option key={r.id} value={r.id}>{r.accountId}</option>)}</select></label>
 <label>Capture setup<select className="w-full rounded-xl border p-3" value={mode} onChange={e=>setMode(e.target.value as Mode)}>{["fixed_indoor","portable_indoor","portable_outdoor"].map(x=><option key={x} value={x}>{x.replaceAll("_"," ")}</option>)}</select></label>
 <button className="rounded-xl border p-3" disabled={busy||!role} onClick={()=>void act(()=>api.schoolProposeClassroom(sessionId,{teacherRoleId:role,captureMode:mode,revision:plan?.revision??0}))}>Assign readiness check</button>
 {plan?.status==="checked"&&<button className="rounded-xl bg-gold text-black p-3" disabled={busy} onClick={()=>void act(()=>api.schoolReviewClassroom(sessionId,plan.revision,true))}>Approve readiness</button>}
 {plan&&plan.status!=="withdrawn"&&<button className="rounded-xl border p-3" disabled={busy} onClick={()=>void act(()=>api.schoolReviewClassroom(sessionId,plan.revision,false))}>Withdraw readiness</button>}</>}
 {view.teacher&&plan?.status==="proposed"&&<><p>Confirm each check independently before submitting to the school owner.</p>{["Microphone and intelligible audio","Teacher / board camera framing","Backup power, network and local recording plan","Safeguarding, consent and privacy check"].map((label,i)=><label className="flex gap-2 items-center" key={label}><input type="checkbox" checked={checks[i]} onChange={e=>setChecks(old=>old.map((x,j)=>j===i?e.target.checked:x))}/>{label}</label>)}<button className="rounded-xl bg-gold text-black p-3" disabled={busy||checks.some(x=>!x)} onClick={()=>void act(()=>api.schoolCheckClassroom(sessionId,plan.revision))}>Submit readiness checks</button></>}
 {view.student&&<p>{plan?.status==="approved"?"The school has approved the classroom readiness checklist.":"Your school's classroom readiness is not approved."} {live?"Private media requires separate current approval.":"Media access remains disabled."}</p>}
 </>}</section><SchoolPrivateClassroomPanel sessionId={sessionId} api={api} blocked={blocked} errorMessage={errorMessage}/></>
}
