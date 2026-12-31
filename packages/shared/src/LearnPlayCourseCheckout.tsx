"use client";

import {useEffect,useRef,useState} from "react";
import {
  getLearnPlayBridge,
  openPlayPurchase,
  playQuote,
  playReceipts,
  samePlayCourseConfig,
  validPlayCourseConfig,
  type PlayCourseConfig,
  type PlayQuote,
} from "./learn-play-bridge.js";
import {isPracticeMode} from "./practice-runtime.js";

export type CoursePlayApi = {
  learnStudioCoursePlayConfig: (courseId: string) => Promise<PlayCourseConfig>;
  learnStudioVerifyCoursePlay: (courseId: string, purchaseToken: string) => Promise<{state:"pending"|"active";message?:string}>;
};

function bridge(){
  if(typeof window==="undefined")return null;
  const native=window as unknown as {Capacitor?:Parameters<typeof getLearnPlayBridge>[0];__peebeePracticeSession?:unknown};
  return getLearnPlayBridge(native.Capacitor,isPracticeMode()||!!native.__peebeePracticeSession||new URLSearchParams(window.location.search).get("practice")==="ui");
}

/** Native Google Play Billing checkout for an individual Learn course.
 * Never displays wallet/MoMo fallbacks or external checkout links inside Play Android builds. */
export function LearnPlayCourseCheckout({courseId,api,onEnrolled}:{courseId:string;api:CoursePlayApi;onEnrolled:()=>void}){
  const [config,setConfig]=useState<PlayCourseConfig|null>(null);
  const [loaded,setLoaded]=useState(false);
  const [quote,setQuote]=useState<PlayQuote|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [checkoutOpen,setCheckoutOpen]=useState(false);
  const run=useRef(false);
  const live=useRef(true);
  const enrolled=useRef(onEnrolled);enrolled.current=onEnrolled;

  useEffect(()=>{
    live.current=true;
    const b=bridge();
    if(!b){setLoaded(true);return;}
    let current=true;
    api.learnStudioCoursePlayConfig(courseId).then(async c=>{
      if(!current||!bridge())return;
      if(!validPlayCourseConfig(c)){setConfig(null);setLoaded(true);return;}
      setConfig(c);
      if(c.alreadyEnrolled){enrolled.current();setLoaded(true);return;}
      if(c.purchaseAvailable){
        try{
          const existing=await playReceipts(b,c);
          if(!current||!bridge())return;
          if(existing.length){
            setQuote(null);
            setMessage(existing.some(r=>r.state==="pending")?"Google Play payment is pending. Check its status before buying again.":"A Play purchase is waiting for verification. Restore it instead.");
          }else{
            const q=await playQuote(b,c);
            if(current&&bridge())setQuote(q);
          }
        }catch{
          if(current)setMessage("Google Play price or receipt check is unavailable. You can still restore a previous purchase.");
        }
      }
      if(current)setLoaded(true);
    }).catch(()=>{if(current)setLoaded(true);});
    return()=>{current=false;live.current=false;};
  },[api,courseId]);

  const restore=async()=>{
    if(run.current||!validPlayCourseConfig(config))return;
    const b=bridge();if(!b)return;
    run.current=true;setBusy(true);
    try{
      const c=await api.learnStudioCoursePlayConfig(courseId);
      if(!bridge()||!samePlayCourseConfig(config,c))throw new Error("Learn account or Play configuration changed.");
      const receipts=await playReceipts(b,c);
      if(!bridge())return;
      const purchased=receipts.filter(r=>r.state==="purchased");
      if(purchased.length>1){setMessage("Multiple purchases need support review. Do not purchase again.");return;}
      if(purchased.length===1&&purchased[0].state==="purchased"){
        if(!samePlayCourseConfig(c,await api.learnStudioCoursePlayConfig(courseId))||!bridge())throw new Error("Learn account changed.");
        const result=await api.learnStudioVerifyCoursePlay(courseId,purchased[0].purchaseToken);
        if(!live.current||!bridge())return;
        if(result.state==="active"){setMessage("Course unlocked via Google Play.");setCheckoutOpen(false);setQuote(null);enrolled.current();}
        else setMessage("Receipt confirmation is pending. Do not purchase again; retry verification.");
      }else if(receipts.some(r=>r.state==="pending"))setMessage("Google Play payment is pending. Access becomes available after verification.");
      else{setCheckoutOpen(false);setQuote(null);setMessage("No unverified Play purchase found. If you were charged, refresh or contact support before buying again.");}
      const latest=await api.learnStudioCoursePlayConfig(courseId);
      if(live.current)setConfig(latest);
    }catch{if(live.current)setMessage("Unable to verify the Play receipt yet. If you were charged, restore again; do not repurchase.");}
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
    if(run.current||!config||!quote||checkoutOpen)return;
    const b=bridge();if(!b)return;
    run.current=true;setBusy(true);setMessage("");
    try{
      const current=await api.learnStudioCoursePlayConfig(courseId);
      if(!bridge()||!live.current)return;
      await openPlayPurchase(b,config,current,quote,true);
      if(live.current){setCheckoutOpen(true);setMessage("Complete or cancel in Google Play. Access unlocks after server verification.");}
    }catch{if(live.current){setQuote(null);setMessage("Checkout could not start safely. Check existing purchases or refresh the Play price before trying again.");}}
    finally{run.current=false;if(live.current)setBusy(false);}
  };

  const refresh=async()=>{
    if(run.current||!config)return;
    const b=bridge();if(!b)return;
    run.current=true;setBusy(true);
    try{
      const c=await api.learnStudioCoursePlayConfig(courseId);
      if(!samePlayCourseConfig(config,c)||!bridge())return;
      setConfig(c);
      if((await playReceipts(b,c)).length){setQuote(null);setMessage("An existing Play purchase needs verification. Restore it before buying again.");return;}
      setQuote(c.purchaseAvailable?await playQuote(b,c):null);
    }catch{setMessage("Google Play price is unavailable.");}
    finally{run.current=false;if(live.current)setBusy(false);}
  };

  if(!loaded)return <p className="text-xs text-ink-500">Checking Google Play availability…</p>;
  if(!validPlayCourseConfig(config)||!bridge()){
    return (
      <div className="rounded-2xl bg-[rgb(var(--surface-muted))] p-4 text-sm text-ink-500">
        Already enrolled? Sign in with the account that owns this course to start learning.
      </div>
    );
  }
  return (
    <section className="space-y-2 rounded-2xl border border-[var(--border-faint)] p-3">
      <p className="text-sm font-bold text-ink">Google Play · One-time course purchase</p>
      <p className="text-xs text-ink-500">One-time purchase, no automatic renewal. Course unlocks as soon as Peebee verifies your Play receipt.</p>
      {config.purchaseAvailable&&!checkoutOpen&&quote&&(
        <button type="button" disabled={busy} onClick={()=>void buy()} className="ph-primary disabled:opacity-50">
          {busy?"Opening Google Play…":`Buy via Google Play · ${quote.formattedPrice}`}
        </button>
      )}
      {config.purchaseAvailable&&!checkoutOpen&&!quote&&(
        <button type="button" disabled={busy} onClick={()=>void refresh()} className="ph-secondary !min-h-[44px] !text-sm disabled:opacity-50">
          Check Play price
        </button>
      )}
      <button type="button" disabled={busy} onClick={()=>void restore()} className="ph-secondary !min-h-[44px] !text-sm disabled:opacity-50">
        {busy?"Checking…":"Restore / verify Play purchase"}
      </button>
      {message&&<p role="status" className="text-xs text-ink-500">{message}</p>}
    </section>
  );
}
