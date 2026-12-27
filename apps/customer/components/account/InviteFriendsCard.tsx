"use client";
import { useEffect, useState } from "react";
import { isPracticeMode } from "@peebee/shared";
import { isCustomerUiPractice } from "../../lib/practice/mode";
import { api, errorMessage } from "../../lib/api";
import { CodeQr } from "../CodeQr";
import { ChevronDown, ChevronRight, Copy, Gift, Hourglass, Mail, MessageCircle, Share2, Sparkles, Ticket, Users } from "lucide-react";
import Link from "next/link";
import { useHeaderDrawerOptional } from "../../lib/header-drawer";
import { AccountSheet } from "../header-drawer/AccountSheet";
const inPractice = () => isCustomerUiPractice() || isPracticeMode();

export function InviteFriendsCard({ownerId}:{ownerId?:string}){
  const [practice,setPractice]=useState<boolean|null>(null);
  useEffect(()=>{queueMicrotask(()=>setPractice(inPractice()));},[]);
  if(practice===null)return null;
  return practice?<PracticeInviteFriendsCard/>:ownerId?<LiveInviteFriendsCard/>:null;
}

function InviteRow({ joined, points, onOpen }: { joined?: number; points?: number; onOpen: () => void }) {
  return (
    <button type="button" className="a-invite d-card" onClick={onOpen} aria-haspopup="dialog">
      <span className="a-chip is-gold"><Gift size={20} strokeWidth={2} aria-hidden /></span>
      <span className="a-invite-text">
        <span className="a-tile-title">Invite friends</span>
        {joined != null && <span className="a-tile-sub">{joined} joined</span>}
      </span>
      {points != null && <span className="a-invite-tag">{points} pts</span>}
      <ChevronRight className="d-chev" size={20} strokeWidth={2} aria-hidden />
    </button>
  );
}

function CodeCard({ code, qr, rate }: { code: string; qr?: string; rate?: string }) {
  return (
    <div className="a-code">
      {qr && <span className="a-code-qr"><CodeQr value={qr} size={112} /></span>}
      <span className="a-code-text">
        <span className="a-code-label">Your code</span>
        <span className="a-code-value">{code}</span>
        {rate && <span className="a-code-rate">{rate}</span>}
      </span>
    </div>
  );
}

function StatRows({ rows }: { rows: [string, number, typeof Users, boolean?][] }) {
  return (
    <div className="d-card a-rows">
      {rows.map(([label, value, Icon, gold]) => (
        <div key={label} className="d-row a-stat">
          <span className="a-chip a-chip-sm"><Icon size={16} strokeWidth={2} aria-hidden /></span>
          <span className="d-row-title a-grow a-ellipsis">{label}</span>
          <span className={`a-amt${gold ? " is-gold" : ""}`}>{value}</span>
        </div>
      ))}
    </div>
  );
}

function PracticeInviteFriendsCard(){
  const [notice,setNotice]=useState("");
  const [open,setOpen]=useState(false);
  return <>
  <InviteRow joined={3} points={40} onOpen={()=>setOpen(true)} />
  {open && <AccountSheet title="Invite friends" onClose={()=>setOpen(false)}>
  <section role="region" aria-label="Practice invitations" data-testid="practice-invite-friends" className="a-sheet-stack">
    <CodeCard code="DEMO" qr="DEMO" rate="1 point = UGX 100" />
    <div className="a-share">{([["WhatsApp",MessageCircle,true],["Email",Mail,false],["Copy link",Copy,false]] as const).map(([channel,Icon,gold])=><button key={channel} type="button" className="a-share-btn d-card" aria-label={`Simulate ${channel}`} onClick={()=>setNotice(`Simulated ${channel} invitation. Nothing was sent or copied.`)}><span className={`a-chip${gold?" is-gold":""}`}><Icon size={20} strokeWidth={2} aria-hidden /></span>{channel}</button>)}
      <button type="button" className="a-share-btn d-card" aria-label="Simulate Share" onClick={()=>setNotice("Simulated Share invitation. Nothing was sent or copied.")}><span className="a-chip"><Share2 size={20} strokeWidth={2} aria-hidden /></span>Share</button>
    </div>
    {notice&&<p role="status" className="a-notice">{notice}</p>}
    <StatRows rows={[["Friends joined",3,Users],["Signup points",5,Sparkles],["Under review",20,Hourglass],["Released",40,Gift,true]]} />
    <p className="a-practice-note">Practice only · Example referral rewards. No real invitations or earnings.</p>
  </section>
  </AccountSheet>}
  </>;
}

function LiveInviteFriendsCard(){
  const drawer=useHeaderDrawerOptional();
  const [open,setOpen]=useState(false);
  const [friendOpen,setFriendOpen]=useState(false);
  const [data,setData]=useState<Awaited<ReturnType<typeof api.getReferral>>|null>(null);
  const [code,setCode]=useState("");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const [canShare,setCanShare]=useState(false);
  useEffect(()=>{if(inPractice())return;let alive=true;queueMicrotask(()=>{if(alive)setCanShare(!!navigator.share);});void api.getReferral().then(r=>{if(alive)setData(r);}).catch(()=>{if(alive)setNotice("Invitation service unavailable.");});try{const item=JSON.parse(sessionStorage.getItem("peebee_invite_pending")??"null");if(item&&typeof item.code==="string"&&Number(item.exp)>Date.now())queueMicrotask(()=>{if(alive)setCode(item.code);});}catch{}return()=>{alive=false;};},[]);
  const url=data?.code?"https://app.peebee.online/guest/invite?ref="+encodeURIComponent(data.code):"";
  const message="Join me on Peebee: "+url;
  const ready=!!data&&data.enabled&&!!url;
  async function apply(){if(busy||inPractice())return;setBusy(true);try{await api.applyReferral(code.trim());setCode("");sessionStorage.removeItem("peebee_invite_pending");setNotice("Invitation recorded.");}catch(e){setNotice(errorMessage(e));}finally{setBusy(false);}}
  return <>
  <InviteRow joined={data?.invited??undefined} points={data?.earnedPoints??undefined} onOpen={()=>setOpen(true)} />
  {open && <AccountSheet title="Invite friends" onClose={()=>setOpen(false)}>
  <section className="a-sheet-stack">
  {!data?<p>Loading invitations…</p>:!ready?<p>Invitations are unavailable.</p>:<>
  <CodeCard code={data.code??""} qr={url} rate={data.rewardsEnabled&&data.pointValueUgx?`1 point = UGX ${data.pointValueUgx.toLocaleString("en-UG")}`:undefined} />
  <div className="a-share">
  <a className="a-share-btn d-card" href={"https://wa.me/?text="+encodeURIComponent(message)} onClick={e=>{if(inPractice())e.preventDefault();}} target="_blank" rel="noreferrer"><span className="a-chip is-gold"><MessageCircle size={20} strokeWidth={2} aria-hidden /></span>WhatsApp</a>
  <a className="a-share-btn d-card" href={"mailto:?subject="+encodeURIComponent("Join me on Peebee")+"&body="+encodeURIComponent(message)} onClick={e=>{if(inPractice())e.preventDefault();}}><span className="a-chip"><Mail size={20} strokeWidth={2} aria-hidden /></span>Email</a>
  <button type="button" className="a-share-btn d-card" onClick={()=>{if(!inPractice())void navigator.clipboard.writeText(url).then(()=>setNotice("Link copied.")).catch(()=>setNotice("Copy unavailable."));}}><span className="a-chip"><Copy size={20} strokeWidth={2} aria-hidden /></span>Copy link</button>
  {canShare&&<button type="button" className="a-share-btn d-card" onClick={()=>{if(!inPractice())void navigator.share({title:"Invite to Peebee",text:"Join me on Peebee",url}).catch(()=>{});}}><span className="a-chip"><Share2 size={20} strokeWidth={2} aria-hidden /></span>Share</button>}
  </div>
  <StatRows rows={[["Friends joined",data.invited??0,Users],["Signup points",data.signupPoints??0,Sparkles],["Under review",data.pendingPoints??0,Hourglass],["Released",data.earnedPoints??0,Gift,true]]} />
  {!data.rewardsEnabled&&<p className="a-practice-note">New rewards are currently off. You can still invite friends and use credit already released.</p>}
  </>}
  <div className="d-card a-rows">
    <button type="button" className="d-row" aria-expanded={friendOpen} onClick={()=>setFriendOpen(v=>!v)}>
      <span className="a-chip"><Ticket size={20} strokeWidth={2} aria-hidden /></span>
      <span className="d-row-title a-grow">Have a friend’s code?</span>
      <ChevronDown className="d-chev" size={20} strokeWidth={2} aria-hidden style={friendOpen?{transform:"rotate(180deg)"}:undefined} />
    </button>
    {friendOpen&&<div className="a-friend">
      <label className="block">Friend’s invitation code<input className="d-field" value={code} maxLength={12} onChange={e=>setCode(e.target.value.toUpperCase())}/></label>
      <button type="button" disabled={busy||code.trim().length<4} onClick={()=>void apply()} className="d-btn d-btn-gold disabled:opacity-50">Use invitation</button>
    </div>}
    {ready&&<Link href="/wallet" onClick={()=>drawer?.close()} className="d-row">
      <span className="a-chip"><Gift size={20} strokeWidth={2} aria-hidden /></span>
      <span className="d-row-title a-grow">Released credit</span>
      <ChevronRight className="d-chev" size={20} strokeWidth={2} aria-hidden />
    </Link>}
  </div>
  {notice&&<p role="status" className="a-notice">{notice}</p>}
  </section>
  </AccountSheet>}
  </>;
}
