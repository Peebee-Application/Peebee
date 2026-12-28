"use client";
import {SCHOOL_CLASSROOM_PROVIDER_LABELS} from "@peebee/shared";
import { SchoolEstimateBreakdown } from "@peebee/shared/school-estimate-breakdown";
import { useEffect, useState } from "react";
import {isPracticeMode,type SchoolSubscriptionOwnerView } from "@peebee/shared";
import { SchoolSubscriptionCycles } from "./SchoolSubscriptionCycles";
import { api, errorMessage } from "../../lib/api";

export function SchoolSubscription({ schoolId }: { schoolId: string }) {
  const [view,setView] = useState<SchoolSubscriptionOwnerView|null>(null);
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  useEffect(()=>{
    if(isPracticeMode())return;
    let active=true;
    setView(null); setError("");
    api.schoolSubscription(schoolId).then(v=>{if(active)setView(v)}).catch(()=>{/* Not available on legacy or Practice routes yet */});
    return ()=>{active=false};
  },[schoolId]);
  if (!view?.ready) return null;
  if (!view.offer) return <SchoolSubscriptionCycles schoolId={schoolId}/>;
  const offer=view.offer;
  async function accept() {
    if (isPracticeMode() || !offer || busy) return;
    setBusy(true);setError("");
    try { const v=await api.acceptSchoolSubscription(schoolId,offer.id);setView(p=>p&&{...p,offer:v.offer}); }
    catch(e){setError(errorMessage(e));}finally{setBusy(false);}
  }
  return <><section className="rounded-2xl border border-[var(--border)] p-4 space-y-3">
    <h3 className="font-bold text-lg">School platform subscription</h3>
    <p className="text-sm text-ink-500">Sandbox proposal • Not tuition • No payment or activation.</p>
    <p className="font-semibold">{offer.plan.name} · {offer.plan.mode.replaceAll("_"," ")}</p>
    <p>Planned classroom delivery: {SCHOOL_CLASSROOM_PROVIDER_LABELS[offer.plan.classroomProvider??"interactive_only"]}. No media service activated.{offer.plan.classroomProvider==="private_cloudflare"&&offer.plan.classroomRecordingRetentionDays?` Planned cloud recording retention: ${offer.plan.classroomRecordingRetentionDays} days; recording consent required.`:""}</p>
    <p>{offer.estimate.studentCount.toLocaleString()} {offer.countBasis === "sandbox_roster" ? "active sandbox students" : "estimated students"} · UGX {offer.estimate.totalUgx.toLocaleString()} per {offer.plan.periodDays} days</p>
    <SchoolEstimateBreakdown estimate={offer.estimate} bounds={offer.plan} />
    <p className="text-sm">Trial: {offer.plan.trialDays} days · Grace: {offer.plan.graceDays} days · Revision {offer.revision}</p>
    {error && <p role="alert" className="text-red-600">{error}</p>}
    {offer.status==="proposed" && <button type="button" disabled={busy||!view.enabled} className="rounded-xl bg-gold text-black font-semibold px-4 py-3 disabled:opacity-50" onClick={()=>void accept()}>{busy?"Saving…":"Acknowledge sandbox proposal"}</button>}
    {offer.status==="accepted" && <p role="status" className="font-semibold">Acknowledged. Accepting the proposal does not move funds.</p>}
  </section><SchoolSubscriptionCycles schoolId={schoolId} offer={offer}/></>;
}
