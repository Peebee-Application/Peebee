"use client";
import { useEffect,useState } from "react";
import type { StageOfflineFlags,StageOfflineKind } from "@peebee/shared";
import { api,errorMessage } from "../../lib/api";
import { Switch } from "../ui/Switch";
const choices:{key:StageOfflineKind;label:string;detail:string}[]=[
 {key:"cash_contribution",label:"Offline cash contributions",detail:"Queue an actual physical handover declaration; online sync creates a pending record."},
 {key:"cash_repayment",label:"Offline cash repayments",detail:"Queue a claim against the rider’s own unpaid loan. No repayment is confirmed offline."},
 {key:"enrollment",label:"Offline prospective rider enrollment",detail:"Save a shared Peebee account code; independent officer review and the rider’s online stage acceptance are required."},
];
export function StageOfflineSettings(){
 const [flags,setFlags]=useState<StageOfflineFlags>({cash_contribution:false,cash_repayment:false,enrollment:false});
 const [available,setAvailable]=useState(false),[sandbox,setSandbox]=useState(false),[loaded,setLoaded]=useState(false);
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState<string|null>(null),[error,setError]=useState<string|null>(null);
 useEffect(()=>{let active=true;api.adminGetStageOfflineSettings().then(v=>{if(active){setFlags(v.flags);setAvailable(v.available);setSandbox(v.sandbox);setLoaded(true);}}).catch(e=>{if(active){setError(errorMessage(e));setLoaded(true);}});return()=>{active=false;};},[]);
 async function save(){setBusy(true);setError(null);setNotice(null);try{const v=await api.adminSetStageOfflineSettings(flags);setFlags(v.flags);setAvailable(v.available);setSandbox(v.sandbox);setNotice("Offline stage settings saved.");}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}
 return <section className="mt-5 space-y-3 rounded-2xl bg-[rgb(var(--surface-card))] p-4">
  <h2 className="text-sm font-bold text-ink">Rider offline requests</h2>
  <p className="text-xs text-ink-500">Three independent default-off Sandbox options. Mandatory officer checks and existing online workflows do not change.</p>
  {(!available||!sandbox)&&<p className="text-xs text-ink-500">To enable, enter actual Sandbox after migration. Existing Sandbox requests can still be reviewed when a switch is off.</p>}
  {choices.map(choice=><label key={choice.key} className="flex items-start gap-2.5"><Switch checked={flags[choice.key]} disabled={!loaded||busy||(!flags[choice.key]&&(!available||!sandbox))} onChange={e=>{const checked=e.target.checked;setFlags(v=>({...v,[choice.key]:checked}));}}/><span><span className="block text-sm font-semibold text-ink">{choice.label}</span><span className="block text-xs text-ink-500">{choice.detail}</span></span></label>)}
  <button type="button" disabled={busy||!loaded} onClick={save} className="min-h-11 w-full rounded-full bg-gold text-sm font-bold text-ink-gold disabled:opacity-50">Save offline settings</button>
  {notice&&<p role="status" className="text-xs text-ink-500">{notice}</p>}{error&&<p role="alert" className="text-xs text-red-700">{error}</p>}
 </section>;
}
