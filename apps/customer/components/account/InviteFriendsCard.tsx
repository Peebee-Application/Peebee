"use client";
import { useEffect,useState } from "react";
import { api,errorMessage } from "../../lib/api";
import { CodeQr } from "../CodeQr";
import { Share2 } from "lucide-react";
import Link from "next/link";
export function InviteFriendsCard(){
  const [data,setData]=useState<Awaited<ReturnType<typeof api.getReferral>>|null>(null);
  const [code,setCode]=useState("");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const [canShare,setCanShare]=useState(false);
  useEffect(()=>{let alive=true;queueMicrotask(()=>{if(alive)setCanShare(!!navigator.share);});void api.getReferral().then(r=>{if(alive)setData(r);}).catch(()=>{if(alive)setNotice("Invitation service unavailable.");});try{const item=JSON.parse(sessionStorage.getItem("peebee_invite_pending")??"null");if(item&&typeof item.code==="string"&&Number(item.exp)>Date.now())queueMicrotask(()=>{if(alive)setCode(item.code);});}catch{}return()=>{alive=false;};},[]);
  const url=data?.code?"https://app.peebee.online/guest/invite?ref="+encodeURIComponent(data.code):"";
  const message="Join me on Peebee: "+url;
  async function apply(){if(busy)return;setBusy(true);try{await api.applyReferral(code.trim());setCode("");sessionStorage.removeItem("peebee_invite_pending");setNotice("Invitation recorded.");}catch(e){setNotice(errorMessage(e));}finally{setBusy(false);}}
  return <section className="home-card space-y-3"><h2 className="text-lg font-bold flex gap-2 items-center"><Share2 size={20} aria-hidden/>Invite Friends</h2>
  {!data?<p>Loading invitations…</p>:!data.enabled||!url?<p>Invitations are unavailable.</p>:<>
  <p>{data.rewardsEnabled?"Eligible rewards remain pending for review.":"New rewards are currently off. You can still invite friends and use credit already released."}</p>
  <div className="grid grid-cols-2 gap-2 text-sm">
    {[[data.invited??0,"Friends joined"],[data.signupPoints??0,"Conditional signup points"],[data.pendingPoints??0,"Points under review"],[data.earnedPoints??0,"Points released"]].map(([value,label])=><div key={label} className="rounded-xl border border-[var(--border-faint)] p-3"><p className="text-xl font-bold text-ink tabular-nums">{value}</p><p className="text-xs text-ink-500">{label}</p></div>)}
  </div>
  {data.rewardsEnabled&&!!data.pointValueUgx&&<p className="text-sm text-ink-500">Current reward rate: <strong className="text-ink">1 point = UGX {data.pointValueUgx.toLocaleString("en-UG")}</strong>. Signup points only qualify after an eligible paid transaction. Approved points become non-withdrawable bonus credit for eligible Peebee Checkout purchases.</p>}
  <Link href="/wallet" className="text-sm font-semibold text-ink underline underline-offset-4">View released credit in Wallet</Link>
  <div className="flex justify-center"><CodeQr value={url} size={144}/></div>
  <p className="font-mono break-all">{data.code}</p><div className="flex flex-wrap gap-2"><button type="button" className="rounded-full bg-gold px-4 py-2" onClick={()=>void navigator.clipboard.writeText(url).then(()=>setNotice("Link copied.")).catch(()=>setNotice("Copy unavailable."))}>Copy link</button>
  {canShare&&<button type="button" className="rounded-full border px-4 py-2" onClick={()=>void navigator.share({title:"Invite to Peebee",text:"Join me on Peebee",url}).catch(()=>{})}>Share</button>}
  <a className="rounded-full border px-4 py-2" href={"https://wa.me/?text="+encodeURIComponent(message)} target="_blank" rel="noreferrer">WhatsApp</a>
  <a className="rounded-full border px-4 py-2" href={"mailto:?subject="+encodeURIComponent("Join me on Peebee")+"&body="+encodeURIComponent(message)}>Email</a></div><p className="text-xs text-ink-500">You choose who receives your invitation. Nothing is sent automatically.</p></>}
  <label className="block">Friend’s invitation code<input className="w-full rounded-xl border px-3 py-2" value={code} maxLength={12} onChange={e=>setCode(e.target.value.toUpperCase())}/></label><button type="button" disabled={busy||code.trim().length<4} onClick={()=>void apply()} className="rounded-full bg-gold px-4 py-2 disabled:opacity-50">Use invitation</button>{notice&&<p role="status">{notice}</p>}</section>;
}
