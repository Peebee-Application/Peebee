"use client";

import {
  guideForTalentCategory,
  HIRE_SITE_PERKS,
  type TalentJobInput,
  type TalentJobType,
  type TalentPaymentMode,
} from "@peebee/shared";
import { ArrowRight, Rocket, ShieldCheck, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/api";
import { DatePicker } from "@peebee/shared/date-time-picker";
import { dayKey, parsePlan, planEnd } from "../../lib/hire-home";
import { BusyButton, Chip, cardClass, FailureNote, Field, JobsPage, primaryBtn, secondaryBtn, Spinner, Unavailable } from "./JobsUI";
import { EMPLOYMENT, fieldClass, formatUgx, JOB_TYPE, jobsFailure, newKey, type JobsFailure } from "./jobs-utils";
import { useJobsConfig } from "./useJobsConfig";
import { Select } from "@peebee/shared/select";

const PAYMENT: Record<TalentPaymentMode, { label: string; blurb: string }> = {
  escrow: { label: "Pay through Peebee (protected)", blurb: "We hold your money and release it when you confirm the work is done. Safest for both sides." },
  direct: { label: "Pay the worker directly", blurb: "You pay the worker yourself, in cash or mobile money. Peebee collects only its small fee." },
};

export function PostJob() {
  const { config, failure: configFailure } = useJobsConfig({ needMe: false });
  const router = useRouter();
  const params = useSearchParams();
  const invite = params.get("invite");
  const key = useRef(newKey());

  const [step, setStep] = useState(0);
  const [type, setType] = useState<TalentJobType>("gig");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [startsAt, setStartsAt] = useState(() => parsePlan(params.toString())?.start ?? "");
  const [plannedEndDay, setPlannedEndDay] = useState(() => { const plan = parsePlan(params.toString()); return plan ? dayKey(planEnd(plan)) : ""; });
  const [deadline, setDeadline] = useState("");
  type Invitation = { jobId: string; needsReview: boolean; outcome: "sent" | "waiting" | "failed"; autoInvited?: number; autoInviteIncomplete?: boolean };
  const invitationKey = invite ? `peebee_hire_invitation_result_${invite}` : null;
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  useEffect(() => {
    if (invitationKey) {
      try {
        const saved = sessionStorage.getItem(invitationKey);
        if (saved) setInvitation(JSON.parse(saved) as Invitation);
      } catch { /* storage can be disabled */ }
    }
  }, [invitationKey]);
  function rememberInvitation(value: Invitation) {
    setInvitation(value);
    if (invitationKey) {
      try { sessionStorage.setItem(invitationKey, JSON.stringify(value)); } catch { /* same-page retry still works */ }
    }
  }
  const [categoryId, setCategoryId] = useState("");
  const [perks, setPerks] = useState<string[]>([]);
  const [daysCount, setDaysCount] = useState(1);
  const [boostNow, setBoostNow] = useState(false);
  const [postOutcome, setPostOutcome] = useState<{ id: string; needsReview: boolean; invited: number; incomplete: boolean } | null>(null);
  const [autoInviteTop, setAutoInviteTop] = useState(false);
  const [area, setArea] = useState("");
  const [remote, setRemote] = useState(false);
  const [budget, setBudget] = useState("");
  const [budgetMin, setBudgetMin] = useState("");
  const [employment, setEmployment] = useState<NonNullable<TalentJobInput["employmentType"]>>("full_time");
  const [workers, setWorkers] = useState("1");
  const [payment, setPayment] = useState<TalentPaymentMode | "">("");
  const [skills, setSkills] = useState("");
  const [rules, setRules] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<JobsFailure | null>(null);
  const [locating, setLocating] = useState(false);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);

  const types = config?.jobTypes ?? [];
  const effectiveType = types.includes(type) ? type : types[0];
  const payModes = config?.paymentModes ?? ["escrow"];
  const pay = (payment || config?.defaultPaymentMode || "escrow") as TalentPaymentMode;
  const budgetNum = Number(budget.replace(/\D/g, "")) || 0;
  const workersCount = Math.max(1, Number(workers) || 1);
  const fee = useMemo(() => config?.fees.find((f) => f.kind === "listing" && (f.jobType === effectiveType || f.jobType === "")), [config, effectiveType]);
  const boostFee = useMemo(() => config?.fees.find((f) => f.kind === "boost" && (f.jobType === effectiveType || f.jobType === "")), [config, effectiveType]);
  const cats = config?.categories ?? [];
  const roleGuide = useMemo(() => guideForTalentCategory(categoryId, config?.roleGuides), [categoryId, config?.roleGuides]);

  if (configFailure) {
    return <JobsPage eyebrow="Peebee Hire" title="Post a job" backHref="/services/hire" backLabel="Back to Hire"><Unavailable failure={configFailure} /></JobsPage>;
  }
  if (!config || !effectiveType) return <JobsPage eyebrow="Peebee Hire" title="Post a job" backHref="/services/hire" backLabel="Back to Hire"><Spinner label="Loading" /></JobsPage>;

  function locate() {
    if (!navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition((p) => { setCoords({ lat: p.coords.latitude, lng: p.coords.longitude }); setLocating(false); }, () => setLocating(false), { timeout: 8000 });
  }

  function chooseCategory(nextId: string) {
    setCategoryId(nextId);
    const nextGuide = guideForTalentCategory(nextId, config?.roleGuides);
    if (nextGuide && perks.length === 0) {
      setPerks(nextGuide.defaultPerks.filter((p) => (HIRE_SITE_PERKS as readonly string[]).includes(p)));
    }
  }

  function toggleScopeChip(chip: string) {
    if (description.includes(chip)) return;
    const sep = description.trim().length > 0 ? (description.trim().endsWith(".") ? " " : " · ") : "";
    setDescription(`${description.trim()}${sep}${chip}`);
  }

  function togglePerk(perk: string) {
    setPerks((cur) => (cur.includes(perk) ? cur.filter((p) => p !== perk) : [...cur, perk]));
  }

  const canNext0 = Boolean(effectiveType);
  const datesOk = (!plannedEndDay || Boolean(startsAt && startsAt <= plannedEndDay)) && (effectiveType === "hiring" || !startsAt || !deadline || startsAt <= deadline);
  const canNext1 = datesOk && title.trim().length >= 3 && description.trim().length >= 10 && Boolean(categoryId) && (remote || area.trim().length >= 2);
  const money = effectiveType === "hiring" || budgetNum > 0;

  async function submit() {
    if (!datesOk) return;
    setBusy(true);
    setFailure(null);
    try {
      const input: TalentJobInput = {
        type: effectiveType!,
        title: title.trim(),
        description: description.trim(),
        categoryId,
        remote,
        area: area.trim() || undefined,
        startsAt: startsAt || undefined,
        plannedEndDay: plannedEndDay || undefined,
        deadline: deadline || undefined,
        lat: coords?.lat,
        lng: coords?.lng,
        skills: skills.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 20),
        ...(perks.length > 0 ? { perks } : {}),
        ...(boostNow ? { boostNow: true } : {}),
        ...(autoInviteTop && (remote || coords) ? { autoInviteTop: true } : {}),
        idempotencyKey: key.current,
        acceptRules: true,
        ...(effectiveType === "hiring"
          ? { employmentType: employment, budgetMaxUgx: budgetNum, workersNeeded: workersCount }
          : effectiveType === "project"
            ? { budgetMinUgx: Number(budgetMin.replace(/\D/g, "")) || 0, budgetMaxUgx: budgetNum, paymentMode: pay, workersNeeded: workersCount }
            : { budgetMaxUgx: budgetNum, paymentMode: pay, workersNeeded: workersCount }),
      };
      const r = await api.talentPostJob(input);
      if (invite) {
        const autoResult = input.autoInviteTop ? { autoInvited: r.autoInvited ?? 0, autoInviteIncomplete: r.autoInviteIncomplete ?? false } : {};
        if (r.needsReview) {
          rememberInvitation({ jobId: r.job.id, needsReview: true, outcome: "waiting", ...autoResult });
        } else {
          try {
            await api.talentInvite(r.job.id, invite);
            rememberInvitation({ jobId: r.job.id, needsReview: false, outcome: "sent", ...autoResult });
          } catch (error) {
            setFailure(jobsFailure(error));
            rememberInvitation({ jobId: r.job.id, needsReview: false, outcome: "failed", ...autoResult });
          }
        }
        setBusy(false);
        return;
      }
      if (input.autoInviteTop) {
        setPostOutcome({ id: r.job.id, needsReview: r.needsReview, invited: r.autoInvited ?? 0, incomplete: r.autoInviteIncomplete ?? false });
        setBusy(false);
      } else router.replace(`/services/hire/${encodeURIComponent(r.job.id)}${r.needsReview ? "?review=1" : ""}`);
    } catch (err) {
      setFailure(jobsFailure(err));
      setBusy(false);
    }
  }

  if (postOutcome) return (
    <JobsPage eyebrow="Peebee Hire" title={postOutcome.needsReview ? "Job awaiting review" : "Job posted"} backHref="/services/hire" backLabel="Back to Hire">
      <p role="status">{postOutcome.needsReview ? "No auto-invitations were sent while the job is under review."
        : `${postOutcome.invited} matching worker${postOutcome.invited === 1 ? "" : "s"} invited.`}
      </p>
      {postOutcome.incomplete ? <p role="alert">Some invitations could not be saved. The job is posted. You can invite more workers from the job page.</p> : null}
      <Link className={primaryBtn} href={`/services/hire/${encodeURIComponent(postOutcome.id)}${postOutcome.needsReview ? "?review=1" : ""}`}>View job</Link>
    </JobsPage>
  );

  if (invitation) return (
    <JobsPage eyebrow="Peebee Hire" title={invitation.needsReview ? "Job awaiting review" : "Job posted"} backHref="/services/hire" backLabel="Back to Hire">
      <p role="status">{invitation.outcome === "sent" ? "Your selected worker was invited."
        : invitation.outcome === "waiting" ? "Invitation not sent. The job has to clear review first."
        : "Invitation not sent. Your job is already posted."}</p>
      {invitation.autoInvited != null ? <p role="status">{invitation.needsReview
        ? "No auto-invitations were sent while the job is under review."
        : `${invitation.autoInvited} matching worker${invitation.autoInvited === 1 ? "" : "s"} auto-invited.`}</p> : null}
      {invitation.autoInviteIncomplete ? <p role="alert">Some auto-invitations could not be saved. You can invite more workers from the job page.</p> : null}
      <FailureNote failure={failure} />
      {invitation.outcome !== "sent" && invite ? <BusyButton busy={busy} className={secondaryBtn} onClick={async () => {
        setBusy(true);
        setFailure(null);
        try {
          await api.talentInvite(invitation.jobId, invite);
          rememberInvitation({ ...invitation, needsReview: false, outcome: "sent" });
        } catch (error) { setFailure(jobsFailure(error)); }
        finally { setBusy(false); }
      }}>Retry invitation only</BusyButton> : null}
      <Link href={`/services/hire/${encodeURIComponent(invitation.jobId)}${invitation.needsReview ? "?review=1" : ""}`} className={primaryBtn} onClick={() => {
        if (invitationKey) { try { sessionStorage.removeItem(invitationKey); } catch { /* optional */ } }
      }}>View job</Link>
    </JobsPage>
  );

  return (
    <JobsPage eyebrow="Peebee Hire" title="Post a job" backHref="/services/hire" backLabel="Back to Hire">
      <ol className="flex gap-1.5" aria-label="Steps">
        {["Kind", "Details", "Pay & post"].map((s, i) => <li key={s} aria-current={i === step ? "step" : undefined} className={`h-1.5 flex-1 rounded-full ${i <= step ? "bg-gold" : "bg-[rgb(var(--surface-muted))]"}`} title={s} />)}
      </ol>

      {step === 0 ? (
        <section className="space-y-3">
          <h2 className="text-base font-bold">What kind of job is it?</h2>
          {types.map((t) => (
            <button key={t} type="button" onClick={() => setType(t)} aria-pressed={effectiveType === t} className={`${cardClass} block w-full space-y-1 text-left ${effectiveType === t ? "!border-gold ring-1 ring-gold" : ""}`}>
              <strong className="block">{JOB_TYPE[t].label}</strong>
              <span className="block text-xs text-ink-500">{JOB_TYPE[t].blurb}</span>
            </button>
          ))}
          <button type="button" disabled={!canNext0} onClick={() => setStep(1)} className={primaryBtn}>Continue<ArrowRight className="h-4 w-4" aria-hidden /></button>
        </section>
      ) : null}

      {step === 1 ? (
        <section className="space-y-4">
          <Field label="Kind of work">
            <Select sizing="stretch" value={categoryId} onValueChange={(v) => chooseCategory(v)} className={fieldClass}>
              <option value="">Choose…</option>
              {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="Title"><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder={effectiveType === "hiring" ? "e.g. Shop assistant" : "e.g. Experienced painter for 2-bedroom flat"} className={fieldClass} /></Field>
          {roleGuide && roleGuide.scopeChips.length > 0 ? (
            <div className="space-y-1.5">
              <p className="text-xs font-bold text-ink-500">Quick scope details (tap to add)</p>
              <div className="flex flex-wrap gap-1.5">
                {roleGuide.scopeChips.map((chip) => (
                  <Chip key={chip} on={description.includes(chip)} onClick={() => toggleScopeChip(chip)}>
                    + {chip}
                  </Chip>
                ))}
              </div>
            </div>
          ) : null}
          <Field label="What needs doing?" hint="Say what, where, shift hours, and anything the worker should bring. Only lawful work can be posted."><textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={5} maxLength={5000} className={fieldClass} /></Field>

          {!remote ? (
            <div className="space-y-1.5">
              <p className="text-xs font-bold text-ink-500">Site conditions & perks</p>
              <div className="flex flex-wrap gap-1.5">
                {HIRE_SITE_PERKS.map((perk) => (
                  <Chip key={perk} on={perks.includes(perk)} onClick={() => togglePerk(perk)}>
                    {perk}
                  </Chip>
                ))}
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2"><Chip on={remote} onClick={() => setRemote(!remote)}>Can be done remotely</Chip></div>
          {!remote ? (
            <Field label="Where?" hint={coords ? "Your location is attached so nearby workers are found." : undefined}>
              <input value={area} onChange={(e) => { setArea(e.target.value); setCoords(null); }} placeholder="Area, e.g. Kololo, Ntinda, Entebbe Rd" className={fieldClass} />
              <button type="button" onClick={locate} disabled={locating} className="mt-1 min-h-[40px] text-xs font-bold text-gold underline">{locating ? "Locating…" : coords ? "Location attached" : "Use my current location"}</button>
            </Field>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="First workday (optional)"><DatePicker aria-label="First workday" value={startsAt} onValueChange={setStartsAt} allowClear /></Field>
            <Field label="Planned last workday (optional)"><DatePicker aria-label="Planned last workday" value={plannedEndDay} onValueChange={setPlannedEndDay} min={startsAt || undefined} allowClear /></Field>
            <Field label={effectiveType === "hiring" ? "Applications close (optional)" : "Needed by (optional)"}><DatePicker aria-label="Deadline" value={deadline} onValueChange={setDeadline} allowClear /></Field>
          </div>
          {!datesOk ? <p role="alert" className="text-sm text-ink-500">Choose the first workday before the last workday or due date.</p> : null}
          <Field label="Skills wanted (optional)" hint="Separate with commas"><input value={skills} onChange={(e) => setSkills(e.target.value)} className={fieldClass} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" onClick={() => setStep(0)} className={secondaryBtn}>Back</button>
            <button type="button" disabled={!canNext1} onClick={() => setStep(2)} className={primaryBtn}>Continue</button>
          </div>
        </section>
      ) : null}

      {step === 2 ? (
        <section className="space-y-4">
          <Field label="How many people do you need?"><input inputMode="numeric" value={workers} onChange={(e) => setWorkers(e.target.value.replace(/\D/g, ""))} className={fieldClass} /></Field>

          {roleGuide ? (
            <div className={`${cardClass} space-y-3`}>
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-gold">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden />
                  Kampala market pay guide
                </p>
                <span className="text-[11px] text-ink-500">
                  {effectiveType === "hiring" ? "per month" : `${workersCount} worker${workersCount > 1 ? "s" : ""} × ${daysCount}d`}
                </span>
              </div>
              {effectiveType !== "hiring" ? (
                <div className="filter-bar flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Duration in days">
                  {[1, 2, 3, 5, 7].map((d) => (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={daysCount === d}
                      onClick={() => setDaysCount(d)}
                      className="min-h-8 rounded-full px-3 text-xs font-semibold"
                    >
                      {d} {d === 1 ? "day" : "days"}
                    </button>
                  ))}
                </div>
              ) : null}
              {effectiveType === "hiring" ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-ink-500">Typical Kampala monthly pay: <strong className="text-ink">{formatUgx(roleGuide.monthlyAvgUgx)}</strong></span>
                  <button
                    type="button"
                    onClick={() => setBudget(String(roleGuide.monthlyAvgUgx))}
                    className="rounded-full border border-gold/40 bg-gold/10 px-3 py-1.5 text-xs font-bold text-gold"
                  >
                    Use {formatUgx(roleGuide.monthlyAvgUgx)}
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ["Economy", roleGuide.dailyMinUgx * daysCount * workersCount],
                      ["Market Avg", roleGuide.dailyAvgUgx * daysCount * workersCount],
                      ["Experienced", roleGuide.dailyMaxUgx * daysCount * workersCount],
                    ] as const
                  ).map(([tierLabel, amt]) => (
                    <button
                      key={tierLabel}
                      type="button"
                      aria-pressed={budgetNum === amt}
                      onClick={() => {
                        setBudget(String(amt));
                        if (effectiveType === "project" && !budgetMin) {
                          setBudgetMin(String(roleGuide.dailyMinUgx * daysCount * workersCount));
                        }
                      }}
                      className={`rounded-2xl border p-2.5 text-left ${
                        budgetNum === amt ? "border-gold bg-gold/15" : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]"
                      }`}
                    >
                      <span className="block text-[10px] font-bold uppercase text-ink-500">{tierLabel}</span>
                      <span className="block text-xs font-bold text-gold">{formatUgx(amt)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          {effectiveType === "hiring" ? (
            <>
              <Field label="Type of role"><Select sizing="stretch" value={employment} onValueChange={(v) => setEmployment(v as NonNullable<TalentJobInput["employmentType"]>)} className={fieldClass}>{Object.entries(EMPLOYMENT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
              <Field label="Pay offered (UGX, optional)" hint="Per month, or leave blank to agree later"><input inputMode="numeric" value={budget} onChange={(e) => setBudget(e.target.value.replace(/\D/g, ""))} className={fieldClass} /></Field>
            </>
          ) : (
            <>
              {effectiveType === "project" ? (
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Budget from (UGX)"><input inputMode="numeric" value={budgetMin} onChange={(e) => setBudgetMin(e.target.value.replace(/\D/g, ""))} className={fieldClass} /></Field>
                  <Field label="Budget up to (UGX)"><input inputMode="numeric" value={budget} onChange={(e) => setBudget(e.target.value.replace(/\D/g, ""))} className={fieldClass} /></Field>
                </div>
              ) : (
                <Field label="Pay per worker (UGX)" hint={`Between ${formatUgx(config.limits.minJobUgx)} and ${formatUgx(config.limits.maxJobUgx)} per worker`}><input inputMode="numeric" value={budget} onChange={(e) => setBudget(e.target.value.replace(/\D/g, ""))} className={fieldClass} /></Field>
              )}
              {payModes.length > 1 ? (
                <fieldset className="space-y-2"><legend className="text-xs font-bold text-ink-500">How will you pay?</legend>
                  {payModes.map((m) => (
                    <button key={m} type="button" aria-pressed={pay === m} onClick={() => setPayment(m)} className={`${cardClass} block w-full space-y-1 text-left ${pay === m ? "!border-gold ring-1 ring-gold" : ""}`}>
                      <strong className="block text-sm">{PAYMENT[m].label}</strong><span className="block text-xs text-ink-500">{PAYMENT[m].blurb}</span>
                    </button>
                  ))}
                </fieldset>
              ) : <p className="rounded-2xl bg-[rgb(var(--surface-muted))] p-3 text-xs text-ink-500"><strong className="text-ink">{PAYMENT[payModes[0]].label}.</strong> {PAYMENT[payModes[0]].blurb}</p>}
            </>
          )}

          <div className={`${cardClass} space-y-2`}>
            <p className="flex items-center gap-1.5 text-sm font-bold">
              <Rocket className="h-4 w-4 text-gold" aria-hidden />
              Aided discovery & faster applicants
            </p>
            <label className="flex items-start gap-2.5 text-xs">
              <input
                type="checkbox"
                checked={boostNow}
                onChange={(e) => setBoostNow(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0"
              />
              <span>
                <strong className="text-ink">Feature at top of worker feed ({config.limits.boostDays} days)</strong>
                {!config.freeAccess && boostFee ? (
                  <span className="text-gold"> · +{boostFee.model === "flat" ? formatUgx(boostFee.flatUgx) : `${boostFee.percent}%`}</span>
                ) : (
                  <span className="text-gold"> · Free</span>
                )}
              </span>
            </label>
            <label className="flex items-start gap-2.5 text-xs">
              <input
                type="checkbox"
                checked={autoInviteTop && Boolean(remote || coords)}
                disabled={!remote && !coords}
                onChange={(e) => setAutoInviteTop(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0"
              />
              <span className="text-ink-500">
                <strong className="text-ink">Invite up to 5 ID-verified workers</strong> who are open to work and match this role {remote ? "remotely" : "near your confirmed location"}.
                {!remote && !coords ? " Set the job location before choosing nearby invitations." : ""}
              </span>
            </label>
          </div>

          {effectiveType === "gig" && budgetNum > 0 ? <p className="rounded-2xl border border-[var(--border-faint)] p-3 text-xs">
            Estimated team pay: <strong>{formatUgx(budgetNum * workersCount)}</strong> for {workersCount} worker{workersCount === 1 ? "" : "s"}. Listing fees are separate. {pay === "escrow" ? "Each accepted offer has its own payment hold; no team pay is held just for posting." : "You pay workers directly after agreeing their individual rates."}
          </p> : null}
          {startsAt || plannedEndDay || deadline ? (
            <p className="rounded-2xl border border-[var(--border-faint)] p-3 text-xs">
              Kampala dates: {[startsAt ? `first day ${startsAt}` : "", plannedEndDay ? `planned last day ${plannedEndDay}` : "", deadline ? `${effectiveType === "hiring" ? "applications close" : "needed by"} ${deadline}` : ""].filter(Boolean).join(" · ")}
              {" "}<button type="button" className="font-bold text-gold" onClick={() => setStep(1)}>Edit dates</button>
            </p>
          ) : null}
          {!config.freeAccess && fee ? <p className="rounded-2xl border border-gold/40 bg-gold/10 p-3 text-xs">Posting this costs {fee.model === "flat" ? formatUgx(fee.flatUgx) : `${fee.percent}% of the pay`}{fee.freeFirstN ? ` (your first ${fee.freeFirstN} each month are free)` : ""}.</p> : null}
          {config.freeAccess ? <p className="rounded-2xl border border-gold/40 bg-gold/10 p-3 text-xs">Posting is free right now.</p> : null}

          <label className="flex items-start gap-3 rounded-2xl border border-[var(--border-faint)] p-3 text-sm">
            <input type="checkbox" checked={rules} onChange={(e) => setRules(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0" />
            <span><ShieldCheck className="mr-1 inline h-4 w-4 text-gold" aria-hidden />I confirm this work is lawful. Peebee does not allow illegal or unconstitutional work, and posts that break this are removed.</span>
          </label>
          <FailureNote failure={failure} />
          <div className="grid grid-cols-2 gap-3">
            <button type="button" onClick={() => setStep(1)} className={secondaryBtn}>Back</button>
            <BusyButton busy={busy} disabled={!datesOk || !rules || !money || (effectiveType !== "hiring" && budgetNum <= 0)} onClick={submit} className={primaryBtn}>Post job</BusyButton>
          </div>
          <Link href="/services/hire" className="block text-center text-xs font-semibold text-ink-500 underline">Cancel</Link>
        </section>
      ) : null}
    </JobsPage>
  );
}
