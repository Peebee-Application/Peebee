"use client";
import {useState} from "react";
import type {SchoolTuitionRecord} from "@peebee/shared";
import {api} from "../../lib/api";
const money=(n:number)=>"UGX "+n.toLocaleString("en-UG");
export function SchoolTuitionReceipts({schoolId,record,owner,bursar,busy,act,environment}:{schoolId:string;environment?:"live"|"sandbox";record:SchoolTuitionRecord;owner:boolean;bursar:boolean;busy:boolean;act:(fn:()=>Promise<unknown>)=>Promise<void>}){
 const [reasons,setReasons]=useState<Record<string,string>>({}),[checks,setChecks]=useState<Record<string,boolean>>({});
 if(!record.settlementReady||!environment)return null;
 const live=environment==="live";
 return <section className="border-t pt-2 space-y-2"><h4 className="font-semibold">{live?"Tuition receipt ledger":"Fictional receipt ledger"}</h4><p>Outstanding {money(record.balanceUgx??record.netUgx)}. {live?"Verified collection records; no school payout is implied.":"No school wallet payout or real funds."}</p>{(record.receipts??[]).map(r=><article key={r.id} className="rounded-xl border p-3 space-y-2"><p>{money(r.amountUgx)} · {r.paidAt} UTC</p><p className="break-all text-sm">Receipt {r.id}</p><p>{r.reconciled?(live?"Reconciled wallet debit":"Reconciled sandbox debit"):"Needs reconciliation — do not collect again"}</p>{r.refund&&<p>Reversal {r.refund.status} · {r.refund.reason}{r.refund.status==="approved"&&(r.refund.reconciled?" · reconciled":" · needs reconciliation")}</p>}
 {r.reconciled&&((bursar&&!r.refund)||(owner&&r.refund?.status==="proposed"))&&<><label>Reversal reason<input className="w-full rounded-xl border p-3" value={reasons[r.id]??""} onChange={e=>{setReasons({...reasons,[r.id]:e.target.value});setChecks({...checks,[r.id]:false})}}/></label><label className="flex gap-2"><input type="checkbox" checked={!!checks[r.id]} onChange={e=>setChecks({...checks,[r.id]:e.target.checked})}/>Confirm this exact {live?"wallet":"fictional"} receipt, {money(r.amountUgx)}.</label>
 {bursar&&!r.refund&&<button disabled={busy||!checks[r.id]||!reasons[r.id]?.trim()} className="rounded-xl border p-2" onClick={()=>void act(()=>live?api.schoolTuitionLiveRefund(schoolId,r.id,reasons[r.id]):api.schoolTuitionRefund(schoolId,record.id,r.id,reasons[r.id]))}>Propose receipt reversal</button>}
 {owner&&r.refund?.status==="proposed"&&[true,false].map(approve=><button key={String(approve)} disabled={busy||!checks[r.id]||!reasons[r.id]?.trim()} className="rounded-xl border p-2 mr-2" onClick={()=>void act(()=>live?api.schoolTuitionLiveRefundReview(schoolId,r.refund!.id,r.refund!.revision,approve,reasons[r.id]):api.schoolTuitionRefundReview(schoolId,record.id,r.refund!.id,r.refund!.revision,approve,reasons[r.id]))}>{approve?(live?"Approve wallet refund":"Approve fictional refund"):"Reject reversal"}</button>)}</>}
 </article>)}</section>
}
