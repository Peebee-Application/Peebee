"use client";

import {useEffect,useRef,useState} from "react";
import {getLearnPlayBridge,openPlayPurchase,playQuote,playReceipts,samePlayConfig,validPlayConfig,type PlayConfig,type PlayQuote} from "./learn-play-bridge.js";
import {isPracticeMode} from "./practice-runtime.js";
import type {learnStudioMethods} from "./learn-studio-client.js";

type LearnApi=ReturnType<typeof learnStudioMethods>;
function bridge(){
 if(typeof window==="undefined")return null;
 const native=window as unknown as {Capacitor?:Parameters<typeof getLearnPlayBridge>[0];__peebeePracticeSession?:unknown};
 return getLearnPlayBridge(native.Capacitor,isPracticeMode()||!!native.__peebeePracticeSession||new URLSearchParams(window.location.search).get("practice")==="ui");
}

export function LearnPlayPass({api,onVerified,active}:{api:LearnApi;onVerified:()=>void;active:boolean}){
 const [config,setConfig]=useState<PlayConfig|null>(null);
 const [quote,setQuote]=useState<PlayQuote|null>(null);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState("");
 const [checkoutOpen,setCheckoutOpen]=useState(false);
 const run=useRef(false);
 const live=useRef(true);
 const verified=useRef(onVerified);verified.current=onVerified;
 useEffect(()=>{
   live.current=true;
   const b=bridge();
   if(!b)return;
   let current=true;
   api.learnStudioDeepPlayConfig().then(async c=>{
     if(!current||!bridge()||!validPlayConfig(c))return;
     setConfig(c);
     if(c.purchaseAvailable&&!active){
       try{
         const existing=await playReceipts(b,c);
         if(!current||!bridge())return;
         if(existing.length){setQuote(null);setMessage(existing.some(r=>r.state==="pending")?"Google Play payment is pending. Check its status before buying again.":"A Play purchase is waiting for verification. Restore it instead.");return;}
         const q=await playQuote(b,c);if(current&&bridge())setQuote(q);
       }catch{if(current)setMessage("Google Play price or receipt check is unavailable. You can still restore a previous purchase.");}
     }
   }).catch(()=>undefined);
   return()=>{current=false;live.current=false;};
 },[api,active]);

 const restore=async()=>{
   if(run.current||!validPlayConfig(config))return;
   const b=bridge();if(!b)return;
   run.current=true;setBusy(true);
   try{
     const c=await api.learnStudioDeepPlayConfig();
     if(!bridge()||!samePlayConfig(config,c))throw new Error("Learn account or Play configuration changed.");
     const receipts=await playReceipts(b,c);
     if(!bridge())return;
     const purchased=receipts.filter(r=>r.state==="purchased");
     if(purchased.length>1){setMessage("Multiple purchases need support review. Do not purchase again.");return;}
     if(purchased.length===1&&purchased[0].state==="purchased"){
       // Recheck the account immediately before the token is sent.
       if(!samePlayConfig(c,await api.learnStudioDeepPlayConfig())||!bridge())throw new Error("Learn account changed.");
       const result=await api.learnStudioVerifyDeepPlay(purchased[0].purchaseToken);
       if(!live.current||!bridge())return;
       if(result.state==="active"){setMessage("Google Play receipt verified.");verified.current();setCheckoutOpen(false);setQuote(null);}
       else setMessage("Receipt confirmation is pending. Do not purchase again; retry verification.");
     }else if(receipts.some(r=>r.state==="pending"))setMessage("Google Play payment is pending. Access becomes available after verification.");
     else{setCheckoutOpen(false);setQuote(null);setMessage("No unverified Play purchase found. If charged, refresh your pass or contact support before buying again.");verified.current();}
     setConfig(await api.learnStudioDeepPlayConfig());
   }catch{if(live.current)setMessage("Unable to verify the Play receipt yet. If you were charged, restore again or contact support; do not repurchase.");}
   finally{run.current=false;if(live.current)setBusy(false);}
 };

 useEffect(()=>{
   if(!checkoutOpen)return;
   const focus=()=>{if(document.visibilityState==="visible")void restore();};
   const delay=window.setTimeout(focus,1500);
   const native=window as unknown as {Capacitor?:{Plugins?:{PeebeeLearnBilling?:{addListener?:(name:string,handler:()=>void)=>Promise<{remove:()=>Promise<void>}>}}}};
   let cancelled=false;let listener:{remove:()=>Promise<void>}|undefined;
   void native.Capacitor?.Plugins?.PeebeeLearnBilling?.addListener?.("purchaseChanged",focus)?.then(handle=>{if(cancelled)void handle.remove();else listener=handle;}).catch(()=>undefined);
   window.addEventListener("focus",focus);document.addEventListener("visibilitychange",focus);
   return()=>{cancelled=true;void listener?.remove();window.clearTimeout(delay);window.removeEventListener("focus",focus);document.removeEventListener("visibilitychange",focus);};
 },[checkoutOpen,config]);

 const buy=async()=>{
   if(run.current||!config||!quote||active||checkoutOpen)return;
   const b=bridge();if(!b)return;
   run.current=true;setBusy(true);setMessage("");
   try{
     const current=await api.learnStudioDeepPlayConfig();
     if(!bridge()||!live.current) return;
     await openPlayPurchase(b,config,current,quote,true);
     if(live.current){setCheckoutOpen(true);setMessage("Complete or cancel in Google Play. Access requires server-confirmed payment.");}
   }catch{if(live.current){setQuote(null);setMessage("Checkout could not start safely. Check existing purchases or refresh the Play price before trying again.");}}
   finally{run.current=false;if(live.current)setBusy(false);}
 };
 const refresh=async()=>{
   if(run.current||!config)return;
   const b=bridge();if(!b)return;
   run.current=true;setBusy(true);
   try{const c=await api.learnStudioDeepPlayConfig();if(!samePlayConfig(config,c)||!bridge())return;setConfig(c);if((await playReceipts(b,c)).length){setQuote(null);setMessage("An existing Play purchase needs verification. Restore it before buying again.");return;}setQuote(c.purchaseAvailable?await playQuote(b,c):null);}
   catch{setMessage("Google Play price is unavailable.");}
   finally{run.current=false;setBusy(false);}
 };
 if(!validPlayConfig(config)||!bridge())return null;
 return <section className="rounded-2xl border border-[var(--border-faint)] p-3 space-y-2">
   <p className="text-sm font-bold">Google Play · Deep Learn pass</p>
   <p className="text-xs text-ink-500">{config.durationDays} days. One-time purchase, no automatic renewal. No access until Peebee verifies payment.</p>
   {!active&&config.purchaseAvailable&&!checkoutOpen&&quote&&<button type="button" disabled={busy} onClick={()=>void buy()} className="rounded-xl bg-gold px-3 py-2 font-bold text-ink-gold">Continue to Google Play · {quote.formattedPrice}</button>}
   {!active&&config.purchaseAvailable&&!checkoutOpen&&!quote&&<button type="button" disabled={busy} onClick={()=>void refresh()} className="rounded-xl border px-3 py-2 text-sm">Check Play price</button>}
   <button type="button" disabled={busy} onClick={()=>void restore()} className="rounded-xl border px-3 py-2 text-sm">{busy?"Checking…":"Restore / verify Play purchase"}</button>
   {message&&<p role="status" className="text-xs text-ink-500">{message}</p>}
 </section>;
}
