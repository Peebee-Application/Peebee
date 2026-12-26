"use client";

import { ClarionLink as Link, useClarionRouter as useRouter } from "../../lib/clarion-web-surface";
import { CLARION_DEFAULT_MILESTONES, type CauseView, type ClarionMilestones } from "@peebee/shared";
import { friendlyErrorMessage } from "@peebee/shared";
import { CalendarClock, Check, ChevronRight, HandCoins, ImagePlus, Megaphone, ShieldCheck, UsersRound } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { uploadPicture } from "../../lib/channels";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { isCustomerUiPractice } from "../../lib/practice/mode";
import { BottomDrawer } from "../BottomDrawer";
import { GoldBar } from "./ClarionCards";
import { ClarionMilestonesSetup } from "./ClarionMilestonesSetup";
import { ClarionUpdateComposer } from "./ClarionUpdateComposer";
import { ClarionUpdatesSheet, LatestUpdateCard, useUpdatesSheet } from "./ClarionUpdates";
import { PRACTICE_DEFAULT_MILESTONES } from "./clarion-updates-practice";
import type { ClarionCommentPolicy } from "@peebee/shared";
import { ClarionCommentRules } from "./ClarionEngagement";

export const CAMPAIGN_NEW = "/clarion/campaigns/new";
export const CAMPAIGN_MINE = "/clarion/campaigns/mine";
export const campaignManageHref = (id: string) => `${CAMPAIGN_MINE}/${encodeURIComponent(id)}`;

/** Which Clarion campaign workspace screen a path is, if any. */
export function campaignScreenForPath(pathname: string): { kind: "new" } | { kind: "mine" } | { kind: "manage"; id: string } | null {
  const path = pathname.replace(/\/+$/, "");
  if (path === CAMPAIGN_NEW) return { kind: "new" };
  if (path === CAMPAIGN_MINE) return { kind: "mine" };
  const match = /^\/clarion\/campaigns\/mine\/([^/]+)$/.exec(path);
  return match ? { kind: "manage", id: decodeURIComponent(match[1]) } : null;
}

const STATUS: Record<string, string> = { draft: "Draft", submitted: "Waiting for approval", live: "Live", rejected: "Needs changes", ended: "Ended", closed: "Closed", frozen: "On hold" };
const ugx = (n: number) => `UGX ${Math.round(n).toLocaleString("en-UG")}`;
const KEEP_CREATED = "clarion.campaign.created";

type Rules = { enabled?: boolean; requireApproval?: boolean; minGoalUgx?: number; maxGoalUgx?: number; minDays?: number; maxDays?: number; allowAllOrNothing?: boolean; defaultFundingMode?: "keep" | "all_or_nothing" } | undefined;
type ChannelState = { loading: boolean; channel: boolean; rules: Rules; signedOut: boolean };

function useMyChannelState(): ChannelState {
  const [state, setState] = useState<ChannelState>({ loading: true, channel: false, rules: undefined, signedOut: false });
  useEffect(() => {
    let active = true;
    api.myChannel()
      .then(r => { if (active) setState({ loading: false, channel: !!r.channel, rules: r.config?.causes as Rules, signedOut: false }); })
      .catch((err: unknown) => { if (active) setState({ loading: false, channel: false, rules: undefined, signedOut: /401|sign in|unauthori[sz]ed/i.test(String((err as Error)?.message ?? err)) }); });
    return () => { active = false; };
  }, []);
  return state;
}

function ChannelGate({ state }: { state: ChannelState }) {
  if (state.loading) return <p role="status" className="clr-empty">Loading…</p>;
  if (state.signedOut) return <p className="clr-empty clr-empty--card"><span className="ph-icon-chip"><Megaphone size={24} aria-hidden /></span>Sign in to start a call</p>;
  if (state.rules && state.rules.enabled === false) return <p className="clr-empty clr-empty--card">Clarion calls aren’t available yet</p>;
  return null;
}

const DAY_CHOICES = [14, 30, 60, 90];

/** Start a Campaign: the whole form lives in the Clarion workspace and saves through the same causes API the studio used. */
export function ClarionCampaignCreate() {
  const router = useRouter();
  const state = useMyChannelState();
  const rules = state.rules;
  const form = useRef<HTMLFormElement>(null);
  const [title, setTitle] = useState("");
  const [story, setStory] = useState("");
  const [beneficiary, setBeneficiary] = useState("");
  const [goal, setGoal] = useState("");
  const [days, setDays] = useState(30);
  const [mode, setMode] = useState<"keep" | "all_or_nothing">(rules?.defaultFundingMode ?? "keep");
  const [commentPolicy, setCommentPolicy] = useState<ClarionCommentPolicy>("public");
  const [cover, setCover] = useState<{ path: string; url: string } | null>(null);
  const [milestones, setMilestones] = useState<ClarionMilestones>(() => (isCustomerUiPractice() ? PRACTICE_DEFAULT_MILESTONES : CLARION_DEFAULT_MILESTONES));
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = !state.loading && !state.signedOut && rules?.enabled !== false;
  const dayChoices = DAY_CHOICES.filter(d => (!rules?.minDays || d >= rules.minDays) && (!rules?.maxDays || d <= rules.maxDays));

  async function pickCover(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const uploaded = await uploadPicture(file);
      // Practice keeps pictures in memory as blob: URLs, which the API does not store.
      setCover(isCustomerUiPractice() ? { path: "", url: uploaded.url } : uploaded);
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setUploading(false);
    }
  }

  async function publish(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const created = await api.createCause({ title: title.trim(), story: story.trim(), beneficiary: beneficiary.trim() || undefined, goalUgx: Number(goal), days, fundingMode: mode, commentPolicy, milestones: milestones.percents.length || milestones.amounts.length ? milestones : null, ...(cover?.path ? { coverPath: cover.path } : {}) });
      let cause = created.cause;
      try { cause = (await api.submitCause(cause.id)).cause; } catch { /* stays a draft; the campaign screen offers to send it */ }
      if (cover && !cover.path) { try { sessionStorage.setItem(`${KEEP_CREATED}:${cause.id}`, cover.url); } catch { /* preview only */ } }
      router.replace(campaignManageHref(cause.id));
    } catch (err) {
      setError(friendlyErrorMessage(err));
      setBusy(false);
    }
  }

  useRegisterNavPrimaryAction(ready ? { tone: "gold", label: busy ? "Submitting…" : isCustomerUiPractice() || rules?.requireApproval === false ? "Publish campaign" : "Send for approval", icon: Megaphone, disabled: busy || uploading, onClick: () => form.current?.requestSubmit() } : null);

  const gate = <ChannelGate state={state} />;
  if (!ready) return <section className="clr-campaign-form" aria-label="Start a Campaign">{gate}</section>;

  return (
    <form ref={form} onSubmit={publish} className="clr-campaign-form" aria-label="Start a Campaign">
      <label className={`clr-cover-pick${cover ? " has-cover" : ""}`}>
        {cover
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={cover.url} alt="Cover" />
          : <span><ImagePlus size={28} aria-hidden />{uploading ? "Uploading…" : "Add a cover picture"}</span>}
        <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={e => void pickCover(e.target.files?.[0])} />
      </label>

      <div className="clr-panel space-y-4">
        <label className="clr-label">Title<input className="clr-field" value={title} onChange={e => setTitle(e.target.value)} maxLength={100} required placeholder="Clean up Kigungu beach" /></label>
        <label className="clr-label">Your story<textarea className="clr-field clr-textarea" value={story} onChange={e => setStory(e.target.value)} rows={5} maxLength={5000} required placeholder="What is it for, and how will the money be used?" /></label>
        <label className="clr-label"><span>Who is it for? <small>optional</small></span><input className="clr-field" value={beneficiary} onChange={e => setBeneficiary(e.target.value)} maxLength={120} /></label>
        <label className="clr-label">Goal (UGX)<input className="clr-field" type="number" inputMode="numeric" value={goal} onChange={e => setGoal(e.target.value)} min={rules?.minGoalUgx} max={rules?.maxGoalUgx} required placeholder={String(rules?.minGoalUgx ? Math.max(rules.minGoalUgx, 500_000) : 500_000)} /></label>
      </div>

      <div className="clr-panel space-y-3">
        <p className="clr-label-text"><CalendarClock size={18} aria-hidden /> How many days?</p>
        <div className="clr-amounts" role="group" aria-label="How many days" style={{ gridTemplateColumns: `repeat(${Math.max(1, dayChoices.length)}, minmax(0, 1fr))` }}>
          {(dayChoices.length ? dayChoices : [days]).map(d => <button key={d} type="button" aria-pressed={d === days} onClick={() => setDays(d)}>{d}</button>)}
        </div>
      </div>

      <ClarionMilestonesSetup value={milestones} onChange={setMilestones} goal={Number(goal) || 0} />

      {rules?.allowAllOrNothing && (
        <div className="clr-panel space-y-3">
          <p className="clr-label-text">If the goal is not reached</p>
          <div className="clr-amounts" role="group" aria-label="If the goal is not reached" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
            <button type="button" aria-pressed={mode === "keep"} onClick={() => setMode("keep")}>Keep what is raised</button>
            <button type="button" aria-pressed={mode === "all_or_nothing"} onClick={() => setMode("all_or_nothing")}>Refund everyone</button>
          </div>
        </div>
      )}
      <ClarionCommentRules kind="campaign" value={commentPolicy} onChange={setCommentPolicy} />
      <p className="clr-note"><ShieldCheck size={16} aria-hidden /> {isCustomerUiPractice() ? "This simulated campaign becomes available in Practice only." : rules?.requireApproval === false ? "Your call goes live immediately." : "Your call stays private until staff approve it."} Full verification (ID/NIN, registered phone, proof of address, and bank or mobile money) is required before withdrawing funds.</p>
      {error && <p role="alert" className="clr-note clr-note--error">{error}</p>}
    </form>
  );
}

function useMyCauses() {
  const [causes, setCauses] = useState<CauseView[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    api.myCauses().then(r => { setCauses(r.causes); setFailed(false); }).catch(() => setFailed(true));
  }, []);
  useEffect(() => { load(); }, [load]);
  return { causes, failed, load };
}

function previewCover(cause: CauseView) {
  if (cause.coverUrl) return cause.coverUrl;
  try { return sessionStorage.getItem(`${KEEP_CREATED}:${cause.id}`); } catch { return null; }
}

function CampaignRow({ cause }: { cause: CauseView }) {
  const cover = previewCover(cause);
  return (
    <Link href={campaignManageHref(cause.id)} className="clr-mine-row">
      <span className="clr-mine-thumb">{cover
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={cover} alt="" />
        : <Megaphone size={22} aria-hidden />}</span>
      <span className="clr-mine-copy"><b>{cause.title}</b><small>{ugx(cause.raisedUgx)} of {ugx(cause.goalUgx)}</small></span>
      <span className="clr-status-chip">{STATUS[cause.status] ?? cause.status}</span>
      <ChevronRight size={18} aria-hidden />
    </Link>
  );
}

/** The signed-in person's own campaigns, inside Clarion. */
export function ClarionMyCampaigns() {
  const { causes, failed } = useMyCauses();
  const router = useRouter();
  useRegisterNavPrimaryAction({ tone: "gold", label: "Start a Campaign", icon: Megaphone, onClick: () => router.push(CAMPAIGN_NEW) });
  return (
    <section className="clr-mine" aria-label="My campaigns">
      <h2 className="clr-h2">My campaigns</h2>
      {failed && <p role="status" className="clr-empty">Your campaigns couldn’t load.</p>}
      {!failed && causes === null && <p role="status" className="clr-empty">Loading…</p>}
      {causes?.length === 0 && <p className="clr-empty clr-empty--card"><span className="ph-icon-chip"><Megaphone size={24} aria-hidden /></span>No campaigns yet</p>}
      {causes && causes.length > 0 && <ul className="clr-mine-list">{causes.map(c => <li key={c.id}><CampaignRow cause={c} /></li>)}</ul>}
    </section>
  );
}

/** One of the person's campaigns: status, approval, updates, moving money out and the ID check for withdrawals. */
export function ClarionManageCampaign({ id }: { id: string }) {
  const router = useRouter();
  const { causes, failed, load } = useMyCauses();
  const cause = causes?.find(c => c.id === id || c.slug === id) ?? null;
  const [coverBroken, setCoverBroken] = useState(false);
  const cover = cause ? previewCover(cause) : null;
  const [update, setUpdate] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [editing, setEditing] = useState(false);
  const [closing, setClosing] = useState(false);
  const sheet = useUpdatesSheet();
  const [updatesVersion, setUpdatesVersion] = useState(0);

  async function run(fn: () => Promise<string>) {
    setBusy(true);
    setMsg(null);
    try { setMsg({ ok: true, text: await fn() }); load(); }
    catch (err) { setMsg({ ok: false, text: friendlyErrorMessage(err) }); }
    finally { setBusy(false); }
  }

  const draft = !!cause && ["draft", "rejected"].includes(cause.status);
  useRegisterNavBack(editing, () => setEditing(false), 6);
  useRegisterNavPrimaryAction(editing ? null : draft
    ? { tone: "gold", label: "Send for approval", icon: Check, disabled: busy, onClick: () => cause && void run(async () => (await api.submitCause(cause.id)).cause.status === "live" ? "Your campaign is live." : "Sent for approval.") }
    : cause && ["live", "ended", "closed"].includes(cause.status)
      ? { tone: "gold", label: "Move to my earnings", icon: HandCoins, disabled: busy || (cause.releasableUgx ?? 0) <= 0, onClick: () => void run(async () => `${ugx((await api.releaseCause(cause.id)).releasedUgx)} moved to your earnings.`) }
      : { tone: "gold", label: "My campaigns", icon: Megaphone, onClick: () => router.push(CAMPAIGN_MINE) }, 2);

  if (failed) return <p role="status" className="clr-empty">This campaign couldn’t load.</p>;
  if (causes === null) return <p role="status" className="clr-empty">Loading…</p>;
  if (!cause) return <p className="clr-empty clr-empty--card">Campaign not found</p>;
  if (editing) return <EditCampaign cause={cause} onDone={() => { setEditing(false); load(); }} />;

  const money = ["live", "ended", "closed"].includes(cause.status);
  return (
    <article className="clr-detail clr-manage" aria-labelledby="clr-manage-title">
      <div className="clr-detail-cover">{cover && !coverBroken
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={cover} alt="" onError={() => setCoverBroken(true)} />
        : <span className="clr-cover-fallback"><Megaphone size={40} aria-hidden /></span>}<span className="clr-glass-chip">{STATUS[cause.status] ?? cause.status}</span></div>
      <h2 id="clr-manage-title" className="clr-detail-title">{cause.title}</h2>
      {cause.beneficiary && <p className="clr-meta"><UsersRound aria-hidden />{cause.beneficiary}</p>}
      <div className="clr-stat">
        <p className="clr-stat-big"><b>{ugx(cause.raisedUgx)}</b><span>of {ugx(cause.goalUgx)}</span></p>
        <GoldBar value={cause.percent} label="Funding progress" />
        <p className="clr-stat-row"><span><UsersRound aria-hidden />{cause.donorCount} contributions</span><span><CalendarClock aria-hidden />{cause.daysLeft} days left</span></p>
      </div>
      {msg && <p role="status" className={`clr-note${msg.ok ? "" : " clr-note--error"}`}>{msg.text}</p>}
      {cause.rejectionReason && <p className="clr-note clr-note--error">Needs changes: {cause.rejectionReason}</p>}
      {cause.status === "submitted" && <p className="clr-note"><ShieldCheck size={16} aria-hidden /> Waiting for approval.</p>}
      {cause.status === "frozen" && <p className="clr-note">On hold while Peebee looks into it.</p>}
      {cause.refundUnderReview && <p className="clr-note">Refund review is active. {cause.refundPendingCount ?? 0} unresolved refund(s); only confirmed refunds have been returned.</p>}
      <p className="clr-summary">{cause.story}</p>

      {money && (
        <div className="clr-panel space-y-2">
          <p className="clr-stat-row"><span>Ready to take out</span><b>{ugx(cause.releasableUgx ?? 0)}</b></p>
          <p className="clr-stat-row"><span>Already taken out</span><b>{ugx(cause.releasedUgx ?? 0)}</b></p>
          <Link href="/studio/withdraw" className="clr-link-row"><ShieldCheck size={18} aria-hidden /> Verify and withdraw <ChevronRight size={18} aria-hidden /></Link>
        </div>
      )}

      {["live", "ended", "closed"].includes(cause.status) && (
        <>
          <LatestUpdateCard image={cover} text={cause.updates[0]?.body ?? "See every update, milestone and gallery"} onOpen={sheet.show} />
          <ClarionUpdatesSheet key={updatesVersion} open={sheet.open} onClose={sheet.hide} title={cause.title} source={{ mode: "live", entityType: "cause", id: cause.id }} />
        </>
      )}
      {cause.status === "live" && (
        <ClarionUpdateComposer causeId={cause.id} legacyText={update} setLegacyText={setUpdate}
          onPosted={() => { setMsg({ ok: true, text: "Update posted." }); setUpdatesVersion(v => v + 1); load(); }} />
      )}

      <div className="clr-secondary">
        {["draft", "rejected", "live", "submitted"].includes(cause.status) && <button type="button" onClick={() => setEditing(true)}>Edit</button>}
        {cause.status === "live" && <Link href={`/give/${cause.slug}`}>View public page</Link>}
        {cause.status === "live" && <button type="button" onClick={() => setClosing(true)}>Close campaign</button>}
      </div>

      <BottomDrawer isOpen={closing} onClose={() => setClosing(false)} title="Close this campaign?">
        <div className="clr-sheet-actions">
          <button type="button" className="clr-btn" onClick={() => setClosing(false)}>Keep it open</button>
          <button type="button" className="clr-btn clr-btn--danger" disabled={busy} onClick={() => { setClosing(false); void run(async () => { await api.closeCause(cause.id); return "Campaign closed."; }); }}>Close campaign</button>
        </div>
      </BottomDrawer>
    </article>
  );
}

function EditCampaign({ cause, onDone }: { cause: CauseView; onDone: () => void }) {
  const form = useRef<HTMLFormElement>(null);
  const [title, setTitle] = useState(cause.title);
  const [story, setStory] = useState(cause.story);
  const [beneficiary, setBeneficiary] = useState(cause.beneficiary ?? "");
  const [goal, setGoal] = useState(cause.goalUgx);
  const [commentPolicy, setCommentPolicy] = useState<ClarionCommentPolicy>(cause.commentPolicy ?? "public");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try { await api.updateCause(cause.id, { title: title.trim(), story: story.trim(), beneficiary: beneficiary.trim() || undefined, goalUgx: goal, commentPolicy }); onDone(); }
    catch (err) { setError(friendlyErrorMessage(err)); setBusy(false); }
  }
  useRegisterNavPrimaryAction({ tone: "gold", label: busy ? "Saving…" : "Save", disabled: busy, onClick: () => form.current?.requestSubmit() }, 3);
  return (
    <form ref={form} onSubmit={save} className="clr-campaign-form" aria-label="Edit campaign">
      <h2 className="clr-h2">Edit campaign</h2>
      <div className="clr-panel space-y-4">
        <label className="clr-label">Title<input className="clr-field" value={title} onChange={e => setTitle(e.target.value)} maxLength={100} required /></label>
        <label className="clr-label">Your story<textarea className="clr-field clr-textarea" value={story} onChange={e => setStory(e.target.value)} rows={5} maxLength={5000} required /></label>
        <label className="clr-label"><span>Who is it for? <small>optional</small></span><input className="clr-field" value={beneficiary} onChange={e => setBeneficiary(e.target.value)} maxLength={120} /></label>
        <label className="clr-label">Goal (UGX)<input className="clr-field" type="number" inputMode="numeric" value={goal} onChange={e => setGoal(Number(e.target.value))} required /></label>
      </div>
      <ClarionCommentRules kind="campaign" value={commentPolicy} onChange={setCommentPolicy} />
      {cause.status === "live" && <p className="clr-note"><ShieldCheck size={16} aria-hidden /> Changes go back for approval before they show again.</p>}
      {error && <p role="alert" className="clr-note clr-note--error">{error}</p>}
    </form>
  );
}
