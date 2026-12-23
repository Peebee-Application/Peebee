"use client";
import { useCallback,useEffect,useState } from "react";
import { api,errorMessage } from "../../lib/api";
import { CcNativeCheckbox, CcNativeSelect } from "./circles/native";
/** This is an in-app private invitation: no public link or phone is exposed. */
export function CircleInvitationInbox({onAccepted}:{onAccepted:(circleId:string)=>void}){
 const [data,setData]=useState<Awaited<ReturnType<typeof api.circleInvitationInbox>>|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [consent,setConsent]=useState<Record<string,boolean>>({});
 const load=useCallback(()=>api.circleInvitationInbox().then(setData).catch(()=>setData(null)),[]);
 useEffect(()=>{void load();},[load]);
 if(!data?.enabled||!data.invitations.length)return null;
 async function respond(id:string,accept:boolean){setBusy(true);setError("");try{const result=await api.circleInvitationRespond(id,accept,consent[id]);await load();if(result.circleId)onAccepted(result.circleId);}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}
 return <section className="clm-panel" aria-label="Private Circle invitations"><strong>Circle invitations</strong>{error&&<p role="alert">{error}</p>}{data.invitations.map(i=><div className="clm-agenda-card" key={i.id}><strong>{i.circle_name}</strong><span>Invited by {i.inviter_name} as {i.role==="admin"?"finance officer":"member"}.</span>{i.role==="admin"&&<small>Officers independently review financial decisions. An invitation is not permission to move money.</small>}{i.enrollmentRules&&<div className="clm-stack"><strong>Prospective offline enrollment · identity reviewed online</strong><span>{i.enrollmentRules.name}: UGX {i.enrollmentRules.sharePrice} per share, loans up to {i.enrollmentRules.maxLoanMultiple}× paid shares, reserve UGX {i.enrollmentRules.reserveAmount}, {i.enrollmentRules.interestBps/100}% one-time interest, {i.enrollmentRules.loanTermDays} days to repay, {i.enrollmentRules.approvalCount} independent loan approvals{i.enrollmentRules.requireLeadership?", including an elected leadership or treasury officer with a finance mandate":""}. Up to {i.enrollmentRules.maxInstallments??1} repayment installments; no automatic penalties. Share-out follows confirmed holdings at closure. {(i.enrollmentRules.fineRules??[]).length?"Optional assessed fines: "+i.enrollmentRules.fineRules!.map(r=>r.label+" UGX "+r.amount_ugx).join("; ")+". Two independent approvals; net confirmed income enters proportional share-out, not new shares.":"No agreed fines."}</span>{i.enrollmentRules.available?<label><CcNativeCheckbox checked={!!consent[i.id]} onChange={e=>setConsent(v=>({...v,[i.id]:e.target.checked}))}/> I willingly join this private Circle and accept these cycle rules.</label>:<small>These cycle rules are no longer open. Decline or request a fresh invitation.</small>}</div>}<div className="clm-hero-row"><button className="clr-btn" disabled={busy||!!i.enrollmentRules&&(!i.enrollmentRules.available||!consent[i.id])} onClick={()=>void respond(i.id,true)}>Accept invitation</button><button className="clr-btn" disabled={busy} onClick={()=>void respond(i.id,false)}>Decline</button></div></div>)}</section>;
}
export function CircleInviteManager({circleId}:{circleId:string}){
 const [data,setData]=useState<Awaited<ReturnType<typeof api.circleInvitations>>|null>(null);
 const [accountCode,setAccountCode]=useState("");
 const [role,setRole]=useState<"member"|"admin">("member");
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const load=useCallback(()=>api.circleInvitations(circleId).then(setData).catch(()=>setData(null)),[circleId]);
 useEffect(()=>{void load();},[load]);
 if(!data)return null;
 async function run(fn:()=>Promise<unknown>,message:string){setBusy(true);setError("");try{await fn();setNotice(message);await load();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}
 return <section className="clm-panel" aria-label="Manage private invitations"><strong>Invite members</strong><p>Ask the person for their Peebee account code. They must accept in their own account.</p>
 {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
 <form className="clm-stack" onSubmit={e=>{e.preventDefault();void run(async()=>{await api.circleInvite(circleId,{accountCode,role});setAccountCode("");},"Private invitation created.");}}>
 <label>Peebee account code<input required placeholder="PB-…" value={accountCode} onChange={e=>setAccountCode(e.target.value)}/></label>
 <label>Access<CcNativeSelect value={role} onChange={e=>setRole(e.target.value==="admin"?"admin":"member")}><option value="member">Member</option>{data.officer&&<option value="admin">Finance officer (requires mandate)</option>}</CcNativeSelect></label><button className="ph-primary" disabled={busy}>Send in-app invitation</button></form>
 {data.invitations.map(i=><div className="clm-agenda-card" key={i.id}><strong>{i.target_name} · {i.role==="admin"?"Finance officer":"Member"}</strong><small>{i.status}{i.role==="admin"?" · "+i.approvals+" officer approvals":""}</small>{i.status==="pending"&&<div className="clm-hero-row">{i.role==="admin"&&data.officer&&<button className="clr-btn" disabled={busy} onClick={()=>void run(()=>api.circleInviteApprove(circleId,i.id),"Mandate approval recorded.")}>Approve mandate</button>}<button className="clr-btn" disabled={busy} onClick={()=>void run(()=>api.circleInviteRevoke(circleId,i.id),"Invitation revoked.")}>Revoke invitation</button></div>}</div>)}</section>;
}
