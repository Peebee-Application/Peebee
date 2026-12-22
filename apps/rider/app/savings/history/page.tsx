"use client";
import { useEffect,useState } from "react";
import Link from "next/link";
import { api,errorMessage } from "../../../lib/api";
import { formatUgx } from "../../../lib/order-display";

type History=Awaited<ReturnType<typeof api.getMyStageFinanceHistory>>;
export default function MySavingsHistory(){
 const [data,setData]=useState<History|null>(null);
 const [error,setError]=useState<string|null>(null);
 useEffect(()=>{api.getMyStageFinanceHistory().then(setData).catch(e=>setError(errorMessage(e)));},[]);
 return <main className="space-y-4 px-4 pb-6 pt-4">
  <h1 className="text-xl font-bold text-ink">My savings history</h1>
  <p className="text-sm text-ink-500">Your own outside-app records, including former stage memberships. Pending records are not confirmed money.</p>
  {error&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
  {!data&&!error&&<p>Loading…</p>}
  {data&&<>
   <section className="space-y-2"><h2 className="text-sm font-bold">Contributions</h2>
    {!data.contributions.length&&<p className="text-sm text-ink-500">No contributions.</p>}
    {data.contributions.map(c=><article className="home-card" key={c.id}><p className="font-bold">{c.stage_name} · {formatUgx(c.amount)}</p><p className="text-sm capitalize text-ink-500">{c.status} · {c.method==="cash"?"Cash":"External mobile money"}</p><Link href={`/savings/${c.stage_id}/closeout`} className="text-xs font-bold text-gold">View my share-out</Link></article>)}
   </section>
   <section className="space-y-2"><h2 className="text-sm font-bold">Loans</h2>
    {!data.loans.length&&<p className="text-sm text-ink-500">No loans.</p>}
    {data.loans.map(l=><article className="home-card space-y-2" key={l.id}><p className="font-bold">{l.stage_name} · {formatUgx(l.amount)}</p><p className="text-sm capitalize text-ink-500">{l.status}</p>{["disbursed","defaulted"].includes(l.status)&&<><p className="text-sm">Remaining {formatUgx(l.remaining)}</p><Link href={`/savings/${l.stage_id}/loan/${l.id}/repay`} className="block rounded-full bg-gold py-2 text-center text-sm font-bold text-ink-gold">Record repayment</Link></>}</article>)}
   </section>
   <section className="space-y-2"><h2 className="text-sm font-bold">Repayments</h2>
    {!data.repayments.length&&<p className="text-sm text-ink-500">No repayments.</p>}
    {data.repayments.map(r=><article className="home-card" key={r.id}><p className="font-bold">{r.stage_name} · {formatUgx(r.amount)}</p><p className="text-sm capitalize text-ink-500">{r.status}</p></article>)}
   </section>
  </>}
 </main>;
}
