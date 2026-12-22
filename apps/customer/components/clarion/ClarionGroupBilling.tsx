"use client";
import { useCallback,useEffect,useState } from "react";
import { ApiError } from "@peebee/shared";
import { api,errorMessage } from "../../lib/api";
import { CHECKOUT_METHODS, CheckoutMethodCards,type CheckoutMethod } from "../CheckoutMethodCards";
type Tier="standard"|"vip";
type Plan={tier:Tier;enabled:number;price_ugx:number;period_days:number;benefits:string};
type Receipt={id:string;tier:Tier;price_ugx:number;period_days:number;starts_at:string;current_period_end:string;cancelled_at:string|null;refund_status?:string;is_active:number};
type Billing={ready:boolean;recipientName:string|null;owner:boolean;plans:Plan[];receipts:Receipt[];limits:{maxPriceUgx:number;minPeriodDays:number;maxPeriodDays:number}};
type Review={tier:Tier;amount:number;periodDays:number;reference:string;attempted:boolean;receipt?:{membershipId:string;amountUgx:number;currentPeriodEnd:string}};
const fmt=(n:number)=>"UGX "+n.toLocaleString("en-UG");
const title=(t:Tier)=>t==="vip"?"VIP":"Standard";
function PlanEditor({tier,plan,ready,limits,save,busy}:{tier:Tier;plan?:Plan;ready:boolean;limits:Billing["limits"];save:(body:unknown)=>Promise<void>;busy:boolean}){
 return <form className="clr-inset space-y-2" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void save({tier,enabled:f.has("enabled"),priceUgx:Number(f.get("price")),periodDays:Number(f.get("days")),benefits:String(f.get("benefits")??"")});}}>
   <h3 className="clr-h3">{title(tier)} membership</h3>
   <label className="block">Price per period (UGX)<input className="clr-field w-full" type="number" name="price" min={1} max={limits.maxPriceUgx} defaultValue={plan?.price_ugx??10000} required/></label>
   <label className="block">Days of access<input className="clr-field w-full" type="number" name="days" min={limits.minPeriodDays} max={Math.max(limits.minPeriodDays,limits.maxPeriodDays)} defaultValue={plan?.period_days??Math.max(limits.minPeriodDays,Math.min(30,limits.maxPeriodDays))} required/></label>
   <label className="block">What members receive<textarea className="clr-field w-full" name="benefits" defaultValue={plan?.benefits??""} maxLength={600}/></label>
   <label className="flex items-center gap-2"><input type="checkbox" name="enabled" defaultChecked={!!plan?.enabled} disabled={!ready&&!plan?.enabled}/>Accept membership payments</label>
   <p className="clr-meta">Prepaid access only. No automatic renewal or hidden fees.</p>
   <button type="submit" className="clr-btn clr-btn--gold" disabled={busy}>Save {title(tier)} plan</button>
 </form>;
}
export function ClarionGroupBilling({groupId,userId,refresh}:{groupId:string;userId:string;refresh:()=>Promise<void>}){
 const path="/"+encodeURIComponent(groupId)+"/billing",storageKey="peebee-group-checkout:"+userId+":"+groupId;
 const [billing,setBilling]=useState<Billing|null>(null),[review,setReview]=useState<Review|null>(null),[method,setMethod]=useState<CheckoutMethod>("wallet"),[card,setCard]=useState(false),[balance,setBalance]=useState<number|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const load=useCallback(async()=>setBilling(await api.clarionGroups<Billing>(path)),[path]);
 const wallet=useCallback(async()=>{const [w,opts]=await Promise.all([api.getWallet(),api.getPaymentOptions().catch(()=>({card:{available:false}}))]);setBalance(w.balance);setCard(!!opts.card?.available);},[]);
 useEffect(()=>{let active=true;void api.clarionGroups<Billing>(path).then(r=>{if(active)setBilling(r);}).catch(e=>{if(active)setError(errorMessage(e));});void Promise.resolve().then(()=>{try{const raw=sessionStorage.getItem(storageKey);if(raw){const r=JSON.parse(raw) as Review;if(active&&/^gmem_[a-zA-Z0-9_-]{12,64}$/.test(r.reference)&&Number.isSafeInteger(r.amount)&&r.amount>0)setReview(r);}}catch{if(active)setError("The last checkout could not be restored. Check Wallet activity before sending again.");}});return()=>{active=false;};},[path,storageKey]);
 useEffect(()=>{if(review&&!review.receipt)void Promise.resolve().then(wallet).catch(e=>setError(errorMessage(e)));},[wallet,review]);
 function store(next:Review|null){if(next)sessionStorage.setItem(storageKey,JSON.stringify(next));else sessionStorage.removeItem(storageKey);setReview(next);}
 async function run(fn:()=>Promise<void>){setBusy(true);setError("");try{await fn();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}
 function begin(p:Plan){try{store({tier:p.tier,amount:p.price_ugx,periodDays:p.period_days,reference:"gmem_"+crypto.randomUUID().replace(/-/g,""),attempted:false});setMethod("wallet");}catch{setError("Checkout could not be saved securely.");}}
 async function pay(){if(!review||review.receipt||busy)return;await run(async()=>{const submitted={...review,attempted:true};store(submitted);let result;try{result=await api.payClarionGroupMembership({amount:submitted.amount,idempotencyKey:submitted.reference,groupMembership:{groupId,tier:submitted.tier,periodDays:submitted.periodDays}});}catch(e){if(e instanceof ApiError&&e.code==="membership_price_changed"){store(null);await load();}throw e;}store({...submitted,receipt:result});await load();await refresh();});}
 async function save(body:unknown){await run(async()=>{await api.clarionGroups(path+"/plan","POST",body);await load();await refresh();});}
 const activeReceipt=billing?.receipts.find(x=>!!x.is_active);
 return <div className="space-y-3">
   {!billing&&!error&&<p role="status">Loading membership…</p>}
   {billing&&<><section className="clr-inset space-y-1"><h3 className="clr-h3">Free membership</h3><p>Approved free members can always chat and participate in free posts. Paid tiers only unlock additional content and benefits.</p></section>
   {!billing.ready&&<p className="clr-meta">Paid checkout is disabled until the operator enables it. Existing prepaid periods remain valid.</p>}
   {billing.owner?<>{(["standard","vip"] as Tier[]).map(t=><PlanEditor key={t+":"+billing.plans.find(p=>p.tier===t)?.price_ugx+":"+billing.plans.find(p=>p.tier===t)?.enabled} tier={t} plan={billing.plans.find(p=>p.tier===t)} ready={billing.ready} limits={billing.limits} save={save} busy={busy}/>)}</>:<>
     {!review&&billing.plans.map(p=><article className="clr-card p-3 space-y-2" key={p.tier}><h3 className="clr-h3">{title(p.tier)} membership</h3><strong>{fmt(p.price_ugx)} · {p.period_days} days</strong><p>{p.benefits||"Access to posts reserved for this membership tier."}</p><button className="clr-btn clr-btn--gold" disabled={busy||!billing.ready||!!activeReceipt} onClick={()=>begin(p)}>{activeReceipt?"Current period still active":"Review membership checkout"}</button></article>)}
     {review&&<section aria-label="Membership checkout" className="clr-inset space-y-3">
       {review.receipt?<><h3 role="status" className="clr-h3">Membership paid</h3><p>{fmt(review.receipt.amountUgx)} · {title(review.tier)}</p><p>Access until {new Date(review.receipt.currentPeriodEnd).toLocaleDateString("en-UG")}.</p><p className="clr-meta">Receipt {review.receipt.membershipId}</p><button type="button" className="clr-btn" onClick={()=>store(null)}>Done</button></>:<>
         <h3 className="clr-h3">Confirm {title(review.tier)} membership</h3>
         <p>Pay {fmt(review.amount)} to {billing.recipientName??"the group owner"} for {review.periodDays} days. No recurring charge. Cancellation keeps access until expiry; a refund is not automatic. Billing disputes can be filed through <a href="/help" className="font-semibold underline">Peebee Help &amp; Support</a>.</p>
         <p className="clr-meta">Wallet balance: {balance===null?"Unknown":fmt(balance)}</p>
         {<CheckoutMethodCards methods={CHECKOUT_METHODS.filter(x=>x.id==="wallet"||x.id==="mobile_money"||(x.id==="card"&&card))} method={method} onChange={setMethod}/>}
         {balance!==null&&balance<review.amount&&method!=="wallet"&&<a className="clr-btn clr-btn--gold block text-center" target="_blank" rel="noreferrer" href={"/wallet?"+new URLSearchParams({tab:"topup",amount:String(review.amount-balance),method,gift:"1"})}>Continue to {method==="card"?"card":"Mobile Money"} checkout</a>}
         {balance!==null&&balance<review.amount&&<p>Add the difference in Peebee Wallet, then refresh and confirm the membership. Opening checkout does not charge you.</p>}
         <button type="button" className="clr-btn" disabled={busy} onClick={()=>run(wallet)}>Refresh balance</button>
         <button type="button" className="clr-btn clr-btn--gold" disabled={busy||(!review.attempted&&(!billing.ready||balance===null||balance<review.amount))} onClick={pay}>{review.attempted?"Check / retry same payment":"Confirm payment"}</button>
         {!review.attempted&&<button type="button" className="clr-btn" onClick={()=>store(null)}>Cancel checkout</button>}
         {review.attempted&&<p className="clr-meta">Retry this same reference after a lost response. It can never record a second debit.</p>}
       </>}
     </section>}
     {billing.receipts.length>0&&<section className="space-y-2"><h3 className="clr-h3">Your membership receipts</h3>{billing.receipts.map(r=><article className="clr-inset space-y-1" key={r.id}><strong>{title(r.tier)} · {fmt(r.price_ugx)}</strong><p>Access through {new Date(r.current_period_end).toLocaleDateString("en-UG")}</p><p className="clr-meta">Receipt {r.id} · {r.refund_status==="refunded"?"Refunded":r.cancelled_at?"Return to free tier after expiry":!!r.is_active?"Active prepaid period":"Expired"}</p>{!r.cancelled_at&&!!r.is_active&&<button type="button" className="clr-btn" disabled={busy} onClick={()=>run(async()=>{await api.clarionGroups(path+"/"+encodeURIComponent(r.id)+"/cancel","POST");await load();})}>Keep free after expiry</button>}</article>)}</section>}
   </>}
   </>}
   {error&&<p role="alert" className="clr-inset">{error}</p>}
 </div>;
}

type RefundRow={membership_id:string;status:string;price_ugx:number;reason:string;viewerRole:"payer"|"beneficiary";refunded_at:string|null};
export function ClarionGroupReceiptHistory(){
 const [receipts,setReceipts]=useState<(Receipt&{group_id:string})[]|null>(null),[refunds,setRefunds]=useState<RefundRow[]>([]),[enabled,setEnabled]=useState(false),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const load=useCallback(async()=>{const r=await api.clarionGroups<{receipts:(Receipt&{group_id:string})[];refundsEnabled?:boolean}>("/receipts");setReceipts(r.receipts);setEnabled(!!r.refundsEnabled);if(r.refundsEnabled)setRefunds((await api.clarionGroups<{refunds:RefundRow[]}>("/refunds")).refunds);},[]);
 useEffect(()=>{void Promise.resolve().then(load).catch(e=>setError(errorMessage(e)));},[load]);
 async function action(id:string,path:string,body:unknown){setBusy(true);setError("");try{await api.clarionGroups("/refunds/"+encodeURIComponent(id)+path,"POST",body);await load();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}
 return <div className="space-y-3">
   <p>These are your own membership payments, even after leaving a group. For billing disputes, use <a href="/help" className="font-semibold underline">Peebee Help &amp; Support</a> and include the receipt number. Refunds require the original recipient&apos;s consent, staff approval and sufficient available balance.</p>
   {!receipts&&!error&&<p role="status">Loading receipts…</p>}{error&&<p role="alert">{error}</p>}{receipts?.length===0&&<p>No membership payments yet.</p>}
   {receipts?.map(r=><article className="clr-inset space-y-1" key={r.id}><strong>{title(r.tier)} · {fmt(r.price_ugx)}</strong><p>Paid {new Date(r.starts_at).toLocaleDateString("en-UG")} · through {new Date(r.current_period_end).toLocaleDateString("en-UG")}</p><p className="break-all">Receipt {r.id}</p><p className="clr-meta break-all">Group reference {r.group_id}</p>{r.refund_status?<p>Refund: {r.refund_status}</p>:enabled&&<form onSubmit={e=>{e.preventDefault();const reason=String(new FormData(e.currentTarget).get("reason"));void action(r.id,"/request",{reason});}}><label>Refund reason<textarea className="clr-field w-full" name="reason" required minLength={8} maxLength={600}/></label><button className="clr-btn" disabled={busy}>Request full refund</button></form>}</article>)}
   {refunds.filter(r=>r.viewerRole==="beneficiary").map(r=><article className="clr-inset space-y-2" key={r.membership_id}><strong>Refund request · {fmt(r.price_ugx)}</strong><p>{r.reason}</p><p>{r.status} · {r.membership_id}</p>{r.status==="requested"&&<form onSubmit={e=>{e.preventDefault();void action(r.membership_id,"/consent",{amountUgx:r.price_ugx,confirm:true});}} className="space-y-2"><label className="flex items-start gap-2"><input type="checkbox" required/>I authorize a full {fmt(r.price_ugx)} debit from my wallet if Peebee staff approve this refund.</label><button className="clr-btn" disabled={busy}>Authorize refund debit</button></form>}</article>)}
 </div>;
}
