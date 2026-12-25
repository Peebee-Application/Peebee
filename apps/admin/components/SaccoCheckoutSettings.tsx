"use client";

import { useEffect, useState } from "react";
import { hasPermission } from "@peebee/shared";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../lib/auth-context";

type Product="circle"|"stage";
type Mode="off"|"cash"|"digital"|"both";
type Config=Awaited<ReturnType<typeof api.adminSaccoCheckoutConfig>>;

export function SaccoCheckoutSettings({product}:{product:Product}) {
  const {user}=useAuth();
  const canEdit=hasPermission(user?.adminRole??null,"settings.manage");
  const [config,setConfig]=useState<Config|null>(null);
  const [scope,setScope]=useState("*");
  const [mode,setMode]=useState<Mode|"" >("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  useEffect(()=>{
    let active=true;
    void api.adminSaccoCheckoutConfig(product).then(c=>{if(active){setConfig(c);setMode(c.policies.find(p=>p.scope_id==="*")?.mode??"");}}).catch(e=>{if(active)setError(errorMessage(e));});
    return()=>{active=false;};
  },[product]);
  function selectScope(value:string) {
    setScope(value);
    setMode(config?.policies.find(p=>p.scope_id===value)?.mode??"");
  }
  async function save() {
    setBusy(true);setError("");
    try {
      await api.adminSaveSaccoCheckoutConfig(product,scope,mode||null);
      setConfig(await api.adminSaccoCheckoutConfig(product));
    } catch(e){setError(errorMessage(e));} finally{setBusy(false);}
  }
  return <section className="space-y-3 rounded-xl border border-ink-200 p-4">
    <h2 className="font-bold">Checkout transaction policy</h2>
    <p className="text-sm">Sandbox only. Set a product-wide limit and narrower group or cycle permissions. A narrower scope cannot expand a global limit. Changes apply to new contributions. Existing obligations retain their settlement workflow.</p>
    {config&&!config.ready&&<p>Apply migration 0337 before configuring policies.</p>}
    {config?.ready&&config.environment!=="sandbox"&&<p>Switch to Sandbox to edit checkout policies.</p>}
    {config?.ready&&config.environment==="sandbox"&&<>
      <label className="block text-sm">Scope
        <select className="block w-full rounded border p-2" value={scope} onChange={e=>selectScope(e.target.value)}>
          <option value="*">All {product==="circle"?"Circles":"Rider RSLA groups"}</option>
          {config.groups.map(g=><option key={g.id} value={g.id}>{g.name} · {g.id}</option>)}
        </select>
      </label>
      <label className="block text-sm">Permitted new contributions
        <select className="block w-full rounded border p-2" value={mode} onChange={e=>setMode(e.target.value as Mode|"")}>
          <option value="">{scope==="*"?"Existing behavior":"Inherit global policy"}</option>
          {config.supported.map(m=><option key={m} value={m}>{m==="off"?"Pause new contributions":m==="cash"?(product==="stage"?"External cash and MoMo records":"Physical cash claims only"):m==="digital"?"Verified digital shares only":"Physical cash claims and verified digital shares"}</option>)}
        </select>
      </label>
      {product==="stage"&&<p className="text-sm">External cash and external MoMo are records only; neither is verified Peebee money. Digital Rider settlement is unavailable until its custody and provider integration is implemented.</p>}
      {product==="circle"&&<p className="text-sm">Cash uses the separate sandbox cash review workflow. Cash reviews do not settle digital loans or increase the digital pool.</p>}
      <button type="button" className="rounded border px-3 py-2" disabled={!canEdit||busy} onClick={()=>void save()}>Save policy</button>
    </>}
    {error&&<p role="alert">{error}</p>}
  </section>;
}
