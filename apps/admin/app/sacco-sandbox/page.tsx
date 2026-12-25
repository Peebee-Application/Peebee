"use client";
import { useEffect,useState } from "react";
import { api,errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";

const products={circle_finance:"Circle digital finance",circle_cash:"Circle cash records",stage_digital:"Rider digital finance"} as const;
type Product=keyof typeof products;
export default function SaccoSandboxPage(){
 const {user,logout}=useAuth();
 const [data,setData]=useState<Awaited<ReturnType<typeof api.saccoSandboxRecords>>|null>(null);
 const [product,setProduct]=useState<Product>("circle_finance");
 const [error,setError]=useState("");
 const [busy,setBusy]=useState(false);
 useEffect(()=>{void api.saccoSandboxRecords().then(setData).catch(e=>setError(errorMessage(e)));},[]);
 async function run(action:()=>Promise<unknown>){setBusy(true);setError("");try{await action();setData(await api.saccoSandboxRecords());}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}
 return <main className="space-y-4 px-4 py-6">
  <div className="flex items-center justify-between"><h1 className="text-xl font-bold">SACCO sandbox</h1><button onClick={logout} className="rounded-lg border px-3 py-2">Sign out</button></div>
  <section className="home-card space-y-2"><h2 className="font-semibold">{user?.name}</h2><p className="text-sm">Synthetic authorization rehearsal. Records on this page cannot authorize live payments or move money.</p></section>
  {data?.duty==="finance"&&<section className="home-card space-y-3">
   <label className="block text-sm">Product<select value={product} onChange={e=>setProduct(e.target.value as Product)} className="block w-full rounded-lg border p-2">{Object.entries(products).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
   <button disabled={busy} onClick={()=>void run(()=>api.saccoSandboxPropose(product))} className="rounded-full bg-gold px-4 py-2 font-bold text-ink-gold">Propose synthetic authorization</button>
  </section>}
  {error&&<p role="alert">{error}</p>}
  {data?.records.map(r=><article key={r.id} className="home-card space-y-2">
   <h2 className="font-semibold">{products[r.product as Product]??r.product}</h2>
   <p className="text-sm">{r.approved_at?"Approved · sandbox only":"Pending Accounting review"}</p>
   <p className="text-xs">{r.proposed_at}</p>
   {data.duty==="accounting"&&!r.approved_by&&<button disabled={busy} onClick={()=>void run(()=>api.saccoSandboxApprove(r.id))} className="rounded-full bg-gold px-4 py-2 font-bold text-ink-gold">Approve synthetic authorization</button>}
  </article>)}
 </main>;
}
