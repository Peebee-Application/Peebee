"use client";
import { useEffect,useState } from "react";
import { isPracticeMode } from "@peebee/shared";
import { isCustomerUiPractice } from "../../lib/practice/mode";
import { api,errorMessage } from "../../lib/api";
import { CodeQr } from "../CodeQr";
import { Share2 } from "lucide-react";
import Link from "next/link";
import { useHeaderDrawerOptional } from "../../lib/header-drawer";
const inPractice = () => isCustomerUiPractice() || isPracticeMode();

export function InviteFriendsCard({ownerId}:{ownerId?:string}){
  const [practice,setPractice]=useState<boolean|null>(null);
  useEffect(()=>{queueMicrotask(()=>setPractice(inPractice()));},[]);
  if(practice===null)return null;
  return practice?<PracticeInviteFriendsCard/>:ownerId?<LiveInviteFriendsCard/>:null;
}

function PracticeInviteFriendsCard(){
  const [notice,setNotice]=useState("");
  return <section role="region" aria-label="Practice invitations" data-testid="practice-invite-friends" className="home-card space-y-3">
    <h2 className="text-lg font-bold flex gap-2 items-center"><Share2 size={20} aria-hidden/>Invite Friends</h2>
    <p className="text-sm text-ink-500">Practice only · Example referral rewards. No real invitations or earnings.</p>
    <div className="grid grid-cols-2 gap-2 text-sm">{[[3,"Friends joined"],[5,"Conditional signup points"],[20,"Points under review"],[40,"Points released"]].map(([value,label])=><div key={label} className="rounded-xl border border-[var(--border-faint)] p-3"><p className="text-xl font-bold text-ink tabular-nums">{value}</p><p className="text-xs text-ink-500">{label}</p></div>)}</div>
    <p className="text-sm">Sample code: <strong>DEMO</strong> · 1 point = UGX 100</p>
    <div className="flex flex-wrap gap-2">{["WhatsApp","Email","Copy link"].map(channel=><button key={channel} type="button" className="rounded-full border px-4 py-2" onClick={()=>setNotice(`Simulated ${channel} invitation. Nothing was sent or copied.`)}>Simulate {channel}</button>)}</div>
    {notice&&<p role="status">{notice}</p>}
  </section>;
}

function LiveInviteFriendsCard(){
  const drawer=useHeaderDrawerOptional();
  const [data,setData]=useState<Awaited<ReturnType<typeof api.getReferral>>|null>(null);
  const [code,setCode]=useState("");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const [canShare,setCanShare]=useState(false);
  useEffect(()=>{if(inPractice())return;let alive=true;queueMicrotask(()=>{if(alive)setCanShare(!!navigator.share);});void api.getReferral().then(r=>{if(alive)setData(r);}).catch(()=>{if(alive)setNotice("Invitation service unavailable.");});try{const item=JSON.parse(sessionStorage.getItem("peebee_invite_pending")??"null");if(item&&typeof item.code==="string"&&Number(item.exp)>Date.now())queueMicrotask(()=>{if(alive)setCode(item.code);});}catch{}return()=>{alive=false;};},[]);
  const url=data?.code?"https://app.peebee.online/guest/invite?ref="+encodeURIComponent(data.code):"";
  const message="Join me on Peebee: "+url;
  async function apply(){if(busy||inPractice())return;setBusy(true);try{await api.applyReferral(code.trim());setCode("");sessionStorage.removeItem("peebee_invite_pending");setNotice("Invitation recorded.");}catch(e){setNotice(errorMessage(e));}finally{setBusy(false);}}
  return <section className="home-card space-y-3"><h2 className="text-lg font-bold flex gap-2 items-center"><Share2 size={20} aria-hidden/>Invite Friends</h2>
  {!data?<p>Loading invitations…</p>:!data.enabled||!url?<p>Invitations are unavailable.</p>:<>
  <p>{data.rewardsEnabled?"Eligible rewards remain pending for review.":"New rewards are currently off. You can still invite friends and use credit already released."}</p>
  <div className="grid grid-cols-2 gap-2 text-sm">
    {[[data.invited??0,"Friends joined"],[data.signupPoints??0,"Conditional signup points"],[data.pendingPoints??0,"Points under review"],[data.earnedPoints??0,"Points released"]].map(([value,label])=><div key={label} className="rounded-xl border border-[var(--border-faint)] p-3"><p className="text-xl font-bold text-ink tabular-nums">{value}</p><p className="text-xs text-ink-500">{label}</p></div>)}
  </div>
  {data.rewardsEnabled&&!!data.pointValueUgx&&<p className="text-sm text-ink-500">Current reward rate: <strong className="text-ink">1 point = UGX {data.pointValueUgx.toLocaleString("en-UG")}</strong>. Signup points only qualify after an eligible paid transaction. Approved points become non-withdrawable bonus credit for eligible Peebee Checkout purchases.</p>}
  <Link href="/wallet" onClick={()=>drawer?.close()} className="text-sm font-semibold text-ink underline underline-offset-4">View released credit in Wallet</Link>
  <div className="flex justify-center"><CodeQr value={url} size={144}/></div>
  <p className="font-mono break-all">{data.code}</p><div className="flex flex-wrap gap-2"><button type="button" className="rounded-full bg-gold px-4 py-2" onClick={()=>{if(!inPractice())void navigator.clipboard.writeText(url).then(()=>setNotice("Link copied.")).catch(()=>setNotice("Copy unavailable."));}}>Copy link</button>
  {canShare&&<button type="button" className="rounded-full border px-4 py-2" onClick={()=>{if(!inPractice())void navigator.share({title:"Invite to Peebee",text:"Join me on Peebee",url}).catch(()=>{});}}>Share</button>}
  <a className="rounded-full border px-4 py-2" href={"https://wa.me/?text="+encodeURIComponent(message)} onClick={e=>{if(inPractice())e.preventDefault();}} target="_blank" rel="noreferrer">WhatsApp</a>
  <a className="rounded-full border px-4 py-2" href={"mailto:?subject="+encodeURIComponent("Join me on Peebee")+"&body="+encodeURIComponent(message)} onClick={e=>{if(inPractice())e.preventDefault();}}>Email</a></div><p className="text-xs text-ink-500">You choose who receives your invitation. Nothing is sent automatically.</p></>}
  <label className="block">Friend’s invitation code<input className="w-full rounded-xl border px-3 py-2" value={code} maxLength={12} onChange={e=>setCode(e.target.value.toUpperCase())}/></label><button type="button" disabled={busy||code.trim().length<4} onClick={()=>void apply()} className="rounded-full bg-gold px-4 py-2 disabled:opacity-50">Use invitation</button>{notice&&<p role="status">{notice}</p>}</section>;
}
