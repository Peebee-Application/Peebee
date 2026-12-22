"use client";
import {useEffect,useState} from "react";
import {api,errorMessage} from "../../lib/api";
import {Switch} from "../ui/Switch";
import type {StageInstallmentFlags} from "@peebee/shared";
export function StageInstallmentSettings(){
 const [flags,setFlags]=useState<StageInstallmentFlags>({schedule:false,reminders:false}),[ready,setReady]=useState(false),[available,setAvailable]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");
 useEffect(()=>{let active=true;api.adminGetStageInstallmentSettings().then(v=>{if(active){setFlags(v.flags);setAvailable(v.available&&v.sandbox);setReady(true);}}).catch(e=>{if(active)setNotice(errorMessage(e));});return()=>{active=false;};},[]);
 async function save(){setBusy(true);try{const v=await api.adminSetStageInstallmentSettings(flags);setFlags(v.flags);setNotice("Saved optional installment controls.");}catch(e){setNotice(errorMessage(e));}finally{setBusy(false);}}
 return <section className="mt-5 space-y-3 rounded-2xl bg-[rgb(var(--surface-card))] p-4"><h2 className="text-sm font-bold">Rider installments and reminder preview</h2><p className="text-xs">Both default off. Existing loans and agreed schedules are unchanged. Sandbox only.</p><label className="flex gap-2 text-sm"><Switch checked={flags.schedule} disabled={!ready||busy||(!flags.schedule&&!available)} onChange={e=>{const schedule=e.target.checked;setFlags(v=>({...v,schedule}));}}/>New member-consented installment schedules</label><label className="flex gap-2 text-sm"><Switch checked={flags.reminders} disabled={!ready||busy||(!flags.reminders&&!available)} onChange={e=>{const reminders=e.target.checked;setFlags(v=>({...v,reminders}));}}/>Private in-app reminder previews (no message delivery)</label><button type="button" disabled={!ready||busy} className="w-full rounded-full bg-gold p-2 text-sm font-bold" onClick={()=>void save()}>Save installment settings</button>{notice&&<p role="status" className="text-xs">{notice}</p>}</section>;
}
