"use client";

import { ACADEMIC_SCHOOL_STAGES, SCHOOL_DELIVERY_MODELS, SCHOOL_BILLING_MODES, SCHOOL_CLASSROOM_DELIVERY_PROVIDERS, SCHOOL_CLASSROOM_PROVIDER_LABELS, estimateSchoolSubscription, hasPermission,
  type SchoolSubscriptionPlan, type SchoolSubscriptionAdminView, type SchoolSubscriptionPolicy, type AcademicSchoolStage,
  type SchoolDeliveryModel } from "@peebee/shared";
import { useEffect, useState } from "react";
import { SchoolEstimateBreakdown } from "@peebee/shared/school-estimate-breakdown";
import { SchoolTimetableCapacity } from "./SchoolTimetableCapacity";
import { SchoolCyclePreviews } from "./SchoolCyclePreviews";
import { SchoolCalendarPolicy } from "./SchoolCalendarPolicy";
import { SchoolClassroomCommissioning } from "./SchoolClassroomCommissioning";
import { SchoolLiveAuthorizations } from "./SchoolLiveAuthorizations";
import { SchoolMediaProviders } from "./SchoolMediaProviders";
import { SchoolReadiness } from "./SchoolReadiness";
import { SproutsCustodyReview } from "./SproutsCustodyReview";
import { SproutsSafety } from "./SproutsSafety";
import { adminRequest, requestErrorMessage } from "../../../lib/admin-request";
import { useAuth } from "../../../lib/auth-context";

const numberFields = [
  ["periodDays", "Billing period (days)"], ["trialDays", "Trial days"], ["graceDays", "Grace days"],
  ["baseUgx", "Institution charge (UGX)"], ["perStudentUgx", "Price per student (UGX)"],
  ["includedStudents", "Included students"], ["minimumUgx", "Minimum charge (UGX)"],
  ["maxStudents", "Maximum students"],
] as const;
const nameFor = (v: string) => ({ compass: "Campus", foundations: "Foundations / Basics", per_student: "Per student", institution: "Institution-wide", rotating_hybrid: "Rotating hybrid" } as Record<string,string>)[v] ?? v.replaceAll("_", " ");
const fmt = (n: number) => "UGX " + n.toLocaleString("en-UG");
const emptyPlan = (id: string): SchoolSubscriptionPlan => ({
  id, name: "New school plan", stages: [...ACADEMIC_SCHOOL_STAGES], deliveryModels: [...SCHOOL_DELIVERY_MODELS],
  mode: "institution", periodDays: 30, trialDays: 0, graceDays: 0, baseUgx: 0, perStudentUgx: 0, includedStudents: 0,
  minimumUgx: 0, maximumUgx: null, maxStudents: 1000, enabled: false,
});

function Terms({ plan, onChange, disabled, lockId = false }: { plan: SchoolSubscriptionPlan; onChange: (p: SchoolSubscriptionPlan) => void; disabled: boolean; lockId?: boolean }) {
  const update = <K extends keyof SchoolSubscriptionPlan>(k: K,v: SchoolSubscriptionPlan[K]) => onChange({ ...plan, [k]: v });
  return <div className="grid gap-4 md:grid-cols-2">
    <label className="text-sm font-semibold">Plan ID<input disabled={disabled || lockId} value={plan.id} onChange={e => update("id", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] px-3 py-2" /></label>
    <label className="text-sm font-semibold">Plan name<input disabled={disabled} value={plan.name} onChange={e => update("name", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] px-3 py-2" /></label>
    <label className="text-sm font-semibold">Planned restricted classroom delivery<select disabled={disabled} value={plan.classroomProvider??"interactive_only"} onChange={e=>onChange({...plan,classroomProvider:e.target.value as SchoolSubscriptionPlan["classroomProvider"],...(e.target.value==="private_cloudflare"?{classroomRecordingRetentionDays:plan.classroomRecordingRetentionDays??30}:{classroomRecordingRetentionDays:undefined})})} className="mt-1 w-full rounded-xl border border-[var(--border)] px-3 py-2">{SCHOOL_CLASSROOM_DELIVERY_PROVIDERS.map(m=><option key={m} value={m}>{SCHOOL_CLASSROOM_PROVIDER_LABELS[m]}</option>)}</select><span className="block font-normal text-xs mt-1">Planning only. Private media needs separate provider verification and activation. Standard public YouTube is not a restricted classroom route.</span></label>
    {plan.classroomProvider==="private_cloudflare"&&<label className="text-sm font-semibold">Planned cloud recording retention (days)<input type="number" min={30} max={1096} disabled={disabled} value={plan.classroomRecordingRetentionDays??30} onChange={e=>update("classroomRecordingRetentionDays",Number(e.target.value))} className="mt-1 w-full rounded-xl border border-[var(--border)] px-3 py-2"/><span className="block text-xs font-normal">Cloudflare HLS needs recording mode; consent, privacy and actual provider scheduling require separate approval.</span></label>}
    <label className="text-sm font-semibold">Billing model<select disabled={disabled} value={plan.mode} onChange={e => { const mode = e.target.value as SchoolSubscriptionPlan["mode"]; onChange({ ...plan, mode, ...(mode === "institution" ? { perStudentUgx: 0, includedStudents: 0 } : mode === "per_student" ? { baseUgx: 0 } : {}) }); }} className="mt-1 w-full rounded-xl border border-[var(--border)] px-3 py-2">{SCHOOL_BILLING_MODES.map(m => <option key={m} value={m}>{nameFor(m)}</option>)}</select></label>
    <label className="flex items-center gap-2 self-end py-2"><input type="checkbox" disabled={disabled} checked={plan.enabled} onChange={e => update("enabled", e.target.checked)} />Available for proposals</label>
    {numberFields.map(([key,label]) => <label className="text-sm font-semibold" key={key}>{label}<input type="number" min={0} step={1} disabled={disabled || (plan.mode === "institution" && (key === "perStudentUgx" || key === "includedStudents")) || (plan.mode === "per_student" && key === "baseUgx")} value={plan[key]} onChange={e => update(key, Number(e.target.value))} className="mt-1 w-full rounded-xl border border-[var(--border)] px-3 py-2" /></label>)}
    <label className="text-sm font-semibold">Maximum charge (blank = none)<input type="number" min={0} step={1} disabled={disabled} value={plan.maximumUgx ?? ""} onChange={e => update("maximumUgx", e.target.value === "" ? null : Number(e.target.value))} className="mt-1 w-full rounded-xl border border-[var(--border)] px-3 py-2" /></label>
    <fieldset className="md:col-span-2"><legend className="font-semibold text-sm">Academic stages</legend><div className="flex flex-wrap gap-4">{ACADEMIC_SCHOOL_STAGES.map(s => <label className="flex gap-2 items-center" key={s}><input type="checkbox" disabled={disabled} checked={plan.stages.includes(s)} onChange={e => update("stages",e.target.checked ? [...plan.stages,s] : plan.stages.filter(x=>x!==s))}/>{nameFor(s)}</label>)}</div></fieldset>
    <fieldset className="md:col-span-2"><legend className="font-semibold text-sm">Delivery models</legend><div className="flex flex-wrap gap-4">{SCHOOL_DELIVERY_MODELS.map(s => <label className="flex gap-2 items-center" key={s}><input type="checkbox" disabled={disabled} checked={plan.deliveryModels.includes(s)} onChange={e => update("deliveryModels",e.target.checked ? [...plan.deliveryModels,s] : plan.deliveryModels.filter(x=>x!==s))}/>{nameFor(s)}</label>)}</div></fieldset>
  </div>;
}

export default function SchoolSubscriptionsPage() {
  const { user } = useAuth();
  const permitted = hasPermission(user?.adminRole ?? null,"settings.manage");
  const [view,setView] = useState<SchoolSubscriptionAdminView|null>(null);
  const [policy,setPolicy] = useState<SchoolSubscriptionPolicy|null>(null);
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const [schoolId,setSchoolId] = useState("");
  const [stage,setStage] = useState<AcademicSchoolStage>("sprouts");
  const [deliveryModel,setDelivery] = useState<SchoolDeliveryModel>("physical");
  const [planId,setPlanId] = useState("");
  const [count,setCount] = useState(0);
  const [countBasis,setCountBasis] = useState<"planned"|"sandbox_roster">("planned");
  const [custom,setCustom] = useState<SchoolSubscriptionPlan|null>(null);
  const [notice,setNotice] = useState("");

  async function load() {
    const next = await adminRequest<SchoolSubscriptionAdminView>("/admin/school-subscriptions");
    setView(next); setPolicy(next.policy); setCustom(null);
  }
  useEffect(() => { void load().catch(e=>setError(requestErrorMessage(e))); },[]);
  const canEdit = permitted && view?.ready && (view.environment === "sandbox" || view.environment === "live") && !busy;
  const isSuperAdmin = user?.adminRole === "super_admin";
  const savedPlans = (view?.policy.plans ?? []).filter(p=>p.enabled && p.stages.includes(stage) && p.deliveryModels.includes(deliveryModel));
  const base = savedPlans.find(p=>p.id===planId);
  const current = view?.offers.find(o=>o.schoolId===schoolId);
  const school = view?.schools.find(s=>s.id===schoolId);
  let estimate: ReturnType<typeof estimateSchoolSubscription>|null = null;
  if (base) { try { estimate=estimateSchoolSubscription(custom ?? base,countBasis==="sandbox_roster"?(school?.rosterStudents??0):count); } catch { /* invalid estimate */ } }

  async function save() {
    if (!policy) return;
    setBusy(true);setError("");setNotice("");
    try {
      await adminRequest("/admin/school-subscriptions/policy",{method:"PUT",body:policy});
      await load();setNotice("Sandbox policy saved.");
    } catch(e) { setError(requestErrorMessage(e)); } finally { setBusy(false); }
  }
  async function propose() {
    if (!view || !base || !school || !estimate) return;
    setBusy(true);setError("");setNotice("");
    try {
      await adminRequest("/admin/school-subscriptions/offers",{method:"POST",body:{
        schoolId,stage,deliveryModel,planId,countBasis,estimatedStudents:countBasis==="sandbox_roster"?(school.rosterStudents??0):count,policyRevision:view.policy.revision,
        expectedOfferRevision:current?.revision ?? 0,...(custom ? { custom } : {}),
      }});
      await load();setNotice("Sandbox proposal saved. No payment or activation.");
    } catch(e) { setError(requestErrorMessage(e)); } finally { setBusy(false); }
  }
  return <main className="mx-auto max-w-6xl space-y-5 px-4 pb-12 pt-3 lg:px-8">
    <header><h1 className="admin-title">School subscriptions</h1><p className="text-ink-500 mt-1">Institutional platform fees only. Separate from tuition, course purchases, and Classroom Connect.</p></header>
    {error && <p role="alert" className="rounded-xl border p-3 text-red-600">{error}</p>}
    {notice && <p role="status" className="rounded-xl border p-3">{notice}</p>}
    {!view || !policy ? <p>Loading school subscription policy…</p> : <>
      <section className="rounded-2xl border border-[var(--border)] bg-surface p-4 space-y-3">
        <h2 className="font-bold text-lg">Environment &amp; operational policy ({view.environment})</h2>
        <p>{view.environment === "live" ? "Live mode: real school operations remain off by default per institution and capability scope until verified evidence and independent two-person Super Admin authorization are active." : !view.ready ? "Migration required before school planning." : "Sandbox: forecast and optional test-wallet settlement. Isolated from live schools."}</p>
        <label className="flex gap-2"><input type="checkbox" checked={policy.enabled} disabled={!canEdit} onChange={e=>setPolicy({...policy,enabled:e.target.checked})}/>Enable sandbox school proposals</label>
        <label className="flex gap-2"><input type="checkbox" checked={policy.allowSchoolProgression===true} disabled={!canEdit} onChange={e=>setPolicy({...policy,allowSchoolProgression:e.target.checked,requireCampusProgramme:e.target.checked?policy.requireCampusProgramme:false})}/>Enable formal school progression review (Sandbox only)</label>
        <label className="flex gap-2"><input type="checkbox" checked={policy.allowSchoolAcademicStatements===true} disabled={!canEdit} onChange={e=>setPolicy({...policy,allowSchoolAcademicStatements:e.target.checked})}/>Enable independently reviewed academic statements (Sandbox only)</label>
        <label className="flex gap-2"><input type="checkbox" checked={policy.allowSchoolTuition===true} disabled={!canEdit} onChange={e=>setPolicy({...policy,allowSchoolTuition:e.target.checked,allowSchoolTuitionSettlement:e.target.checked?policy.allowSchoolTuitionSettlement:false})}/>Enable internal school tuition obligations (Sandbox only, no money)</label>
        <label className="flex gap-2"><input type="checkbox" checked={policy.allowSchoolTuitionSettlement===true} disabled={!canEdit||!policy.allowSchoolTuition} onChange={e=>setPolicy({...policy,allowSchoolTuitionSettlement:e.target.checked})}/>Enable explicit fictional tuition wallet payments (Sandbox only)</label>
        <label>Maximum tuition installments before final balance is required<input type="number" min={1} max={100} disabled={!canEdit} value={policy.schoolTuitionMaxInstallments??12} onChange={e=>setPolicy({...policy,schoolTuitionMaxInstallments:Number(e.target.value)})}/></label>
        <label>Maximum gross amount per obligation (UGX)<input type="number" min={1} max={1000000000} disabled={!canEdit} value={policy.schoolTuitionMaxGrossUgx??10000000} onChange={e=>setPolicy({...policy,schoolTuitionMaxGrossUgx:Number(e.target.value)})}/></label>
        <label className="flex gap-2"><input type="checkbox" checked={policy.allowCampusProgrammes===true} disabled={!canEdit} onChange={e=>setPolicy({...policy,allowCampusProgrammes:e.target.checked,requireCampusProgramme:e.target.checked?policy.requireCampusProgramme:false})}/>Enable Campus programme planning (Sandbox only)</label>
        <label className="flex gap-2"><input type="checkbox" checked={policy.allowCampusResearch===true} disabled={!canEdit} onChange={e=>setPolicy({...policy,allowCampusResearch:e.target.checked})}/>Enable Campus research and dissertation workspace (Sandbox only; requires Campus programmes and staff desks)</label>
        <label>Maximum research milestones<input type="number" min={1} max={20} className="w-full rounded-xl border p-3" disabled={!canEdit} value={policy.campusResearchMaxMilestones??10} onChange={e=>setPolicy({...policy,campusResearchMaxMilestones:Number(e.target.value)})}/></label>
        <label>Maximum attempts per research milestone<input type="number" min={1} max={50} className="w-full rounded-xl border p-3" disabled={!canEdit} value={policy.campusResearchMaxAttempts??10} onChange={e=>setPolicy({...policy,campusResearchMaxAttempts:Number(e.target.value)})}/></label>
        <label className="flex gap-2"><input type="checkbox" checked={policy.requireCampusProgramme===true} disabled={!canEdit||!policy.allowCampusProgrammes||!policy.allowStaffDesks||!policy.allowSchoolProgression} onChange={e=>setPolicy({...policy,requireCampusProgramme:e.target.checked})}/>Require verified Campus programme registration before enrolment and completion (Sandbox only)</label>
        <label className="flex gap-2"><input type="checkbox" checked={policy.allowSchoolGuardianAccess===true} disabled={!canEdit} onChange={e=>setPolicy({...policy,allowSchoolGuardianAccess:e.target.checked})}/>Enable independently verified academic guardians (Sandbox only)</label>
        <label className="flex gap-2"><input type="checkbox" checked={policy.allowSproutsCarePlans===true} disabled={!canEdit} onChange={e=>setPolicy({...policy,allowSproutsCarePlans:e.target.checked})}/>Enable individual Sprouts care plans (Sandbox only)</label>
        <label className="flex gap-2"><input type="checkbox" checked={policy.allowSproutsLearning===true} disabled={!canEdit} onChange={e=>setPolicy({...policy,allowSproutsLearning:e.target.checked})}/>Enable individual Sprouts developmental learning plans (Sandbox only)</label>
        <label className="flex gap-2"><input type="checkbox" checked={policy.allowSproutsCustomTemplates===true} disabled={!canEdit} onChange={e=>setPolicy({...policy,allowSproutsCustomTemplates:e.target.checked})}/>Enable school-specific Sprouts activity authors and independent review (Sandbox only; requires developmental learning)</label>
        <label>Maximum lifetime activity versions per school<input type="number" min={1} max={500} className="w-full rounded-xl border p-2" value={policy.sproutsCustomTemplateLimit??100} disabled={!canEdit} onChange={e=>setPolicy({...policy,sproutsCustomTemplateLimit:Number(e.target.value)})}/></label>
        <label>Sprouts planning horizon (days)<input type="number" min={1} max={90} className="w-full rounded-xl border p-2" value={policy.sproutsLearningPlanDaysAhead??30} disabled={!canEdit} onChange={e=>setPolicy({...policy,sproutsLearningPlanDaysAhead:Number(e.target.value)})}/></label>
        <label className="flex gap-2"><input type="checkbox" checked={policy.allowSproutsTransport===true} disabled={!canEdit} onChange={e=>setPolicy({...policy,allowSproutsTransport:e.target.checked})}/>Enable school-supervised Sprouts group transport (Sandbox only)</label>
        <label className="flex gap-2"><input type="checkbox" checked={policy.allowSproutsHomeTransport===true} disabled={!canEdit} onChange={e=>setPolicy({...policy,allowSproutsHomeTransport:e.target.checked})}/>Enable Sprouts school-to-home transport rehearsal (Sandbox only)</label>
        <label className="flex gap-2"><input type="checkbox" checked={policy.allowPrivateSchoolClassroom===true} disabled={!canEdit} onChange={e=>setPolicy({...policy,allowPrivateSchoolClassroom:e.target.checked})}/>Enable restricted school classroom interactions (Sandbox only)</label>
        <label className="flex gap-2"><input type="checkbox" checked={policy.requireSchoolClassroomCommissioning===true} disabled={!canEdit} onChange={e=>setPolicy({...policy,requireSchoolClassroomCommissioning:e.target.checked})}/>Require current school commissioning for sandbox classroom interactions</label>
        <label>Commissioning review validity (days)<input type="number" min={1} max={365} className="w-full rounded-xl border p-3" disabled={!canEdit} value={policy.schoolClassroomCommissioningValidityDays??90} onChange={e=>setPolicy({...policy,schoolClassroomCommissioningValidityDays:Number(e.target.value)})}/></label>
        <label>Classroom early entry (minutes)<input type="number" min={0} max={60} className="w-full rounded-xl border p-3" disabled={!canEdit} value={policy.schoolClassroomEarlyMinutes??10} onChange={e=>setPolicy({...policy,schoolClassroomEarlyMinutes:Number(e.target.value)})}/></label>
        <label>Classroom refresh interval (seconds)<input type="number" min={2} max={30} className="w-full rounded-xl border p-3" disabled={!canEdit} value={policy.schoolClassroomRefreshSeconds??5} onChange={e=>setPolicy({...policy,schoolClassroomRefreshSeconds:Number(e.target.value)})}/></label>
        <label>Maximum scheduled online learners (pilot capacity)<input type="number" min={1} max={1000000} className="w-full rounded-xl border p-3" disabled={!canEdit} value={policy.schoolClassroomMaxParticipants??1000} onChange={e=>setPolicy({...policy,schoolClassroomMaxParticipants:Number(e.target.value)})}/></label>
        <label>Questions per learner per classroom<input type="number" min={1} max={25} className="w-full rounded-xl border p-3" disabled={!canEdit} value={policy.schoolClassroomQuestionLimit??5} onChange={e=>setPolicy({...policy,schoolClassroomQuestionLimit:Number(e.target.value)})}/></label>
        <label>Polls per classroom<input type="number" min={1} max={100} className="w-full rounded-xl border p-3" disabled={!canEdit} value={policy.schoolClassroomPollLimit??20} onChange={e=>setPolicy({...policy,schoolClassroomPollLimit:Number(e.target.value)})}/></label>
        <label>Maximum children per fictional transport manifest<input type="number" min={1} max={40} className="w-full rounded-xl border p-3" disabled={!canEdit} value={policy.sproutsTransportMaxChildren??12} onChange={e=>setPolicy({...policy,sproutsTransportMaxChildren:Number(e.target.value)})}/></label>
        <label className="flex gap-2"><input type="checkbox" checked={policy.allowSchoolLessonWorkspace===true} disabled={!canEdit} onChange={e=>setPolicy({...policy,allowSchoolLessonWorkspace:e.target.checked})}/>Enable school-authored lesson workspaces (Sandbox only)</label>
        <label className="flex gap-2"><input type="checkbox" checked={policy.allowStaffDesks===true} disabled={!canEdit} onChange={e=>setPolicy({...policy,allowStaffDesks:e.target.checked,requireCampusProgramme:e.target.checked?policy.requireCampusProgramme:false})}/>Enable verified school staff desks (registrar, coordinator, examiner and bursar; Sandbox only)</label>
        <label className="flex gap-2"><input type="checkbox" checked={policy.allowSandboxSettlement===true} disabled={!canEdit||!policy.enabled} onChange={e=>setPolicy({...policy,allowSandboxSettlement:e.target.checked})}/>Allow explicit sandbox-wallet settlement after forecast acknowledgement (never live money or school activation)</label>
        <label className="flex gap-2"><input type="checkbox" checked={policy.allowSchoolOverrides} disabled={!canEdit} onChange={e=>setPolicy({...policy,allowSchoolOverrides:e.target.checked})}/>Permit customized school-specific terms</label>
      </section>
      <section className="space-y-4">
        <div className="flex justify-between items-center"><h2 className="font-bold text-lg">Reusable plans</h2><button disabled={!canEdit || policy.plans.length>=50} className="rounded-xl border px-4 py-2" onClick={()=>setPolicy({...policy,plans:[...policy.plans,emptyPlan("plan-"+crypto.randomUUID().slice(0,8))]})}>Add plan</button></div>
        {policy.plans.map((p,i)=><div key={i} className="space-y-4 rounded-2xl border border-[var(--border)] p-4">
          <Terms plan={p} disabled={!canEdit} onChange={v=>setPolicy({...policy,plans:policy.plans.map((o,k)=>k===i?v:o)})}/>
          <button className="text-sm text-red-600" disabled={!canEdit} onClick={()=>setPolicy({...policy,plans:policy.plans.filter((_,k)=>k!==i)})}>Remove from future proposals</button>
        </div>)}
        <button disabled={!canEdit} className="rounded-xl bg-gold px-5 py-3 font-semibold text-black disabled:opacity-50" onClick={()=>void save()}>Save policy</button>
      </section>
      <SchoolLiveAuthorizations canManage={permitted} isSuperAdmin={isSuperAdmin} />
      <SchoolMediaProviders canManage={permitted} isSuperAdmin={isSuperAdmin} />
      {view.ready && <section className="rounded-2xl border border-[var(--border)] p-4 space-y-4">
        <h2 className="font-bold text-lg">School-specific proposal</h2>
        <p className="text-sm text-ink-500">Uses the last saved policy. Estimated headcount is not billable enrolment. A school owner can acknowledge the exact terms; optional sandbox settlement is separate; no live billing or activation.</p>
        <div className="grid gap-4 md:grid-cols-2">
          <label>School<select value={schoolId} disabled={!canEdit} onChange={e=>{ const s=view.schools.find(x=>x.id===e.target.value);setSchoolId(e.target.value);setCountBasis("planned");setStage(s?.stages[0]??"sprouts");setPlanId("");setCustom(null); }} className="w-full rounded-xl border px-3 py-2"><option value="">Select school</option>{view.schools.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label>Stage<select value={stage} disabled={!canEdit} onChange={e=>{setStage(e.target.value as AcademicSchoolStage);setPlanId("");setCustom(null)}} className="w-full rounded-xl border px-3 py-2">{(school?.stages??ACADEMIC_SCHOOL_STAGES).map(s=><option key={s} value={s}>{nameFor(s)}</option>)}</select></label>
          <label>Delivery<select value={deliveryModel} disabled={!canEdit} onChange={e=>{setDelivery(e.target.value as SchoolDeliveryModel);setPlanId("");setCustom(null)}} className="w-full rounded-xl border px-3 py-2">{SCHOOL_DELIVERY_MODELS.map(m=><option key={m} value={m}>{nameFor(m)}</option>)}</select></label>
          <label>Plan<select value={planId} disabled={!canEdit} onChange={e=>{setPlanId(e.target.value);setCustom(null)}} className="w-full rounded-xl border px-3 py-2"><option value="">Select saved plan</option>{savedPlans.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label>Student count basis<select value={countBasis} disabled={!canEdit} onChange={e=>setCountBasis(e.target.value as typeof countBasis)} className="w-full rounded-xl border px-3 py-2"><option value="planned">Planned estimate</option>{school?.rosterStudents!==undefined&&<option value="sandbox_roster">Active sandbox academic roster</option>}</select></label>
          <label>{countBasis==="sandbox_roster"?"Active sandbox students":"Estimated students"}<input type="number" min={0} step={1} value={countBasis==="sandbox_roster"?(school?.rosterStudents??0):count} disabled={!canEdit||countBasis==="sandbox_roster"} onChange={e=>setCount(Number(e.target.value))} className="w-full rounded-xl border px-3 py-2"/></label>
        </div>
        {base && view.policy.allowSchoolOverrides && <label className="flex items-center gap-2"><input type="checkbox" checked={!!custom} disabled={!canEdit} onChange={e=>setCustom(e.target.checked?{...base}:null)}/>Customize school terms</label>}
        {custom && <Terms plan={custom} lockId disabled={!canEdit} onChange={setCustom}/>}
        {estimate && <p className="font-bold text-lg">{fmt(estimate.totalUgx)} per {estimate.periodDays} days • estimated {estimate.billableStudents} billable students</p>}
        {estimate && <SchoolEstimateBreakdown estimate={estimate} bounds={custom ?? base ?? undefined} />}
        {current && <p className="text-sm">Current proposal revision {current.revision}: {current.status}; {fmt(current.estimate.totalUgx)}. A new proposal does not rewrite its history.</p>}
        <button disabled={!canEdit || !view.policy.enabled || !estimate || !school} onClick={()=>void propose()} className="rounded-xl bg-gold px-5 py-3 font-semibold text-black disabled:opacity-50">Create proposal</button>
      </section>}
      {view.ready && <><SproutsSafety canManage={!!canEdit} /><SproutsCustodyReview canManage={!!canEdit} /></>}
      {school && view.ready && <><SchoolClassroomCommissioning key={"commissioning-"+school.id} schoolId={school.id} schoolName={school.name} canManage={!!canEdit}/><SchoolReadiness key={school.id} school={school} canManage={!!canEdit} onSaved={load} /><SchoolCalendarPolicy key={"calendar-"+school.id} schoolId={school.id} canManage={!!canEdit} /><SchoolCyclePreviews key={"cycles-"+school.id} schoolId={school.id} canManage={!!canEdit} policyRevision={view.policy.revision}/>{school.stages.some(s=>s!=="sprouts")&&<SchoolTimetableCapacity key={"capacity-"+school.id} schoolId={school.id} canManage={!!canEdit}/>}</>}
      {!!view.offers.length && <section className="space-y-3"><h2 className="font-bold text-lg">Current {view.environment} proposals</h2>{view.offers.map(o=><div key={o.id} className="rounded-xl border p-3"><p className="font-semibold">{o.schoolName} · {o.plan.name}</p><p>{nameFor(o.stage)} · {nameFor(o.deliveryModel)} · {nameFor(o.plan.mode)} · revision {o.revision} · {o.status}</p><p>{fmt(o.estimate.totalUgx)} / {o.estimate.periodDays} days (estimate)</p><SchoolEstimateBreakdown estimate={o.estimate} bounds={o.plan} /><p>Planned classroom delivery: {SCHOOL_CLASSROOM_PROVIDER_LABELS[o.plan.classroomProvider??"interactive_only"]}</p></div>)}</section>}
    </>}
  </main>;
}
