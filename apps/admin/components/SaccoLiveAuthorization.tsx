"use client";

import { useEffect, useState } from "react";
import { api,errorMessage } from "../lib/api";
import { useAuth } from "../lib/auth-context";

const fields=[
 ["operatingAuthorization","Operating authorization"],
 ["providerSafeguards","Provider verification and reconciliation"],
 ["custodySeparation","Cash and digital custody separation"],
 ["sandboxAcceptance","Sandbox acceptance evidence"],
 ["productionSchema","Production schema verification"],
 ["recoveryProcedure","Recovery and incident procedure"],
] as const;
type Product="circle_finance"|"circle_cash"|"stage_digital";

export function SaccoLiveAuthorization() {
 const {user}=useAuth();
 const [config,setConfig]=useState<Awaited<ReturnType<typeof api.adminSaccoLiveAuthorizations>>|null>(null);
 const [product,setProduct]=useState<Product>("circle_finance");
 const [evidence,setEvidence]=useState<Record<string,string>>({});
 const [error,setError]=useState("");
 const [busy,setBusy]=useState(false);
 useEffect(()=>{
   if(user?.adminRole==="super_admin")void api.adminSaccoLiveAuthorizations().then(setConfig).catch(e=>setError(errorMessage(e)));
 },[user?.adminRole]);
 async function run(action:()=>Promise<unknown>){
   setBusy(true);setError("");
   try{await action();setConfig(await api.adminSaccoLiveAuthorizations());setEvidence({});}
   catch(e){setError(errorMessage(e));}finally{setBusy(false);}
 }
 if(user?.adminRole!=="super_admin")return null;
 return <section className="space-y-3 rounded-xl border border-ink-200 p-4">
   <h2 className="font-bold">Live financial authorization</h2>
   <p className="text-sm">Record references to independently verified evidence. A second Super Admin must approve. Approval never switches payments on. Do not enter credentials or customer data.</p>
   {config&&!config.ready&&<p>Apply migration 0339 before recording authorization.</p>}
   {config?.ready&&<>
    <label className="block">Product<select className="block w-full rounded border p-2" value={product} onChange={e=>setProduct(e.target.value as Product)}>
     <option value="circle_finance">Circle finance</option><option value="circle_cash">Circle cash records</option><option value="stage_digital">Rider digital</option>
    </select></label>
    {fields.map(([key,label])=><label className="block text-sm" key={key}>{label} reference
      <input className="block w-full rounded border p-2" value={evidence[key]??""} onChange={e=>setEvidence(v=>({...v,[key]:e.target.value}))}/>
    </label>)}
    <button className="rounded border px-3 py-2" disabled={busy||fields.some(([k])=>(evidence[k]??"").trim().length<5)}
      onClick={()=>void run(()=>api.adminProposeSaccoLive({product,evidence}))}>Propose authorization</button>
    {config.records.map(r=><article className="space-y-2 rounded border p-3" key={r.id}>
      <p className="font-semibold">{r.product} · {r.status}</p>
      <p className="text-xs">Proposed by {r.proposed_by}</p>
      {fields.map(([k,label])=><p className="break-words text-xs" key={k}>{label} · {JSON.parse(r.evidence)[k]}</p>)}
      {r.status==="proposed"&&r.proposed_by!==user.id&&<button disabled={busy} className="rounded border px-3 py-2" onClick={()=>void run(()=>api.adminDecideSaccoLive(r.id,"approve"))}>Approve verified evidence</button>}
      {r.status!=="revoked"&&<button disabled={busy} className="rounded border px-3 py-2" onClick={()=>void run(()=>api.adminDecideSaccoLive(r.id,"revoke"))}>Revoke</button>}
    </article>)}
   </>}
   {error&&<p role="alert">{error}</p>}
 </section>;
}
