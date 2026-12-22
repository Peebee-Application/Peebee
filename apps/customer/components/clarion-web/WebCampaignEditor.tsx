"use client";

import type { CauseView } from "@peebee/shared";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { uploadPicture, useChannelsConfig } from "../../lib/channels";
import { isCustomerUiPractice } from "../../lib/practice/mode";
import { rememberReturnTo } from "../../lib/return-to";

const status = (value: string) => ({ draft:"Draft",submitted:"Waiting for approval",live:"Published",rejected:"Needs changes",closed:"Closed",ended:"Ended",frozen:"On hold" }[value] ?? value);

export function WebCampaignEditor({ view }: { view: "new" | "mine" }) {
  const { user, ready } = useAuth();
  const { config } = useChannelsConfig();
  const practice = isCustomerUiPractice();
  const suffix = practice ? "?practice=ui" : "";
  const signedIn = Boolean(user || practice);
  const rules = config?.causes;
  const [records, setRecords] = useState<CauseView[] | null>(null);
  const [draft, saveDraft] = useState<CauseView | null>(null);
  const [form, setForm] = useState<{ title: string; story: string; beneficiary: string; goal: string; days: string; mode: "" | "keep" | "all_or_nothing" }>({ title:"",story:"",beneficiary:"",goal:"",days:"",mode:"" });
  const [step, setStep] = useState(0);
  const preview = step === 2;
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const value = (key: "title" | "story" | "beneficiary" | "goal" | "days", v: string) => setForm(f => ({ ...f,[key]:v }));
  const duration = Math.min(rules?.maxDays ?? 90, Math.max(rules?.minDays ?? 1, 30));
  const mode = rules?.allowAllOrNothing ? form.mode || rules.defaultFundingMode || "keep" : "keep";

  useEffect(() => {
    if (view !== "mine" || !ready || !signedIn) return;
    let current = true;
    api.myCauses().then(result => { if(current) setRecords(result.causes); }, err => { if(current) setError(errorMessage(err)); });
    return () => { current = false; };
  }, [ready, signedIn, view]);

  async function work(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(""); setNotice("");
    try { await action(); } catch(err) { setError(errorMessage(err)); }
    finally { lock.current = false;setBusy(false); }
  }
  async function create() {
    if (draft || !rules?.enabled) return;
    const cover = file && !practice ? await uploadPicture(file) : null;
    const result = await api.createCause({ title:form.title.trim(),story:form.story.trim(),beneficiary:form.beneficiary.trim() || undefined,goalUgx:Number(form.goal),days:Number(form.days || duration),fundingMode:mode,...(cover ? {coverPath:cover.path} : {}) });
    saveDraft(result.cause);setNotice("Draft saved. It has not been submitted.");
  }
  async function submit(cause: CauseView) {
    const result = await api.submitCause(cause.id);
    saveDraft(result.cause);
    setRecords(previous => previous?.map(item => item.id === cause.id ? result.cause : item) ?? null);
    setNotice(result.cause.status === "live" ? "Campaign published." : "Campaign sent for approval.");
  }
  const title = view === "new" ? "Start a campaign" : "My campaigns";
  const publicLink = (cause: CauseView) => "/clarion-web/campaigns/" + encodeURIComponent(cause.slug) + suffix;
  return <>
    <h1 className="page-title">{title}</h1>
    {!ready ? <p role="status" className="cw-empty">Loading your account…</p>
      : !signedIn ? <section className="cw-empty"><h2>Sign in to manage campaigns</h2><p>Creating a campaign needs a Peebee account. You can browse public campaigns without signing in.</p><Link className="cw-button" href="/login" onClick={() => rememberReturnTo("/clarion-web/campaigns/" + view)}>Sign in and return</Link><a href={"/clarion-web/campaigns/" + view + "?practice=ui"}>Try in Practice</a></section>
      : view === "mine" ? <section className="cw-story cw-editor-list">
        <Link className="cw-button" href={"/clarion-web/campaigns/new" + suffix}>Start a campaign</Link>
        {!records && !error && <p role="status">Loading your campaigns…</p>}
        {records?.length === 0 && <p>No campaigns yet.</p>}
        {records?.map(cause => <section key={cause.id}><h2>{cause.title}</h2><p>{status(cause.status)}</p>{cause.status === "live" && <Link className="cw-secondary" href={publicLink(cause)}>View campaign</Link>}{(cause.status === "draft" || cause.status === "rejected") && <button className="cw-secondary" type="button" disabled={busy} onClick={() => void work(() => submit(cause))}>Send for approval</button>}</section>)}
      </section>
      : !config ? <p role="status" className="cw-empty">Loading campaign settings…</p>
      : !config.enabled || !rules?.enabled ? <p className="cw-empty">Campaign creation isn’t available right now.</p>
      : <div className="cw-detail-columns cw-editor-grid"><div className="cw-story">
        {draft ? <section><span className="cw-kicker">{status(draft.status)}</span><h2>{draft.title}</h2><p>{draft.story}</p><div className="cw-actions">
          {draft.status === "draft" && <button type="button" className="cw-button" disabled={busy} onClick={() => void work(() => submit(draft))}>Send for approval</button>}
          {draft.status === "live" && <Link className="cw-button" href={publicLink(draft)}>View campaign</Link>}
          <Link className="cw-secondary" href={"/clarion-web/campaigns/mine" + suffix}>My campaigns</Link>
        </div></section> : <section>
          <ol className="cw-steps" aria-label="Campaign creation steps">{["Story","Funding","Preview"].map((label,index) => <li key={label} aria-current={step === index ? "step" : undefined}><span>{index+1}</span>{label}</li>)}</ol>
          <h2>{step === 0 ? "Tell your story" : step === 1 ? "Set the funding details" : "Review before you save"}</h2>
          {step < 2 ? <form className="cw-editor" onSubmit={event => {
            event.preventDefault();
            if (step === 0 && (!form.title.trim() || !form.story.trim())) { setError("Enter a title and story."); return; }
            setError("");setStep(s => s+1);
          }}>
            {step === 0 ? <>
              <label>Campaign title<input required maxLength={100} value={form.title} onChange={e => value("title",e.target.value)} placeholder="Clean up Kigungu beach" /></label>
              <label>What is it for?<textarea required rows={5} maxLength={5000} value={form.story} onChange={e => value("story",e.target.value)} placeholder="Explain the goal and how the money will be used." /></label>
              <label>Beneficiary (optional)<input maxLength={120} value={form.beneficiary} onChange={e => value("beneficiary",e.target.value)} /></label>
            </> : <>
              <div className="cw-editor-pair"><label>Goal (UGX)<input required type="number" min={rules.minGoalUgx} max={rules.maxGoalUgx} inputMode="numeric" value={form.goal} onChange={e => value("goal",e.target.value)} /></label>
              <label>Duration (days)<input required type="number" min={rules.minDays} max={rules.maxDays} value={form.days || duration} onChange={e => value("days",e.target.value)} /></label></div>
              {rules.allowAllOrNothing && <label>Funding if the goal is missed<select value={mode} onChange={e => setForm(f => ({ ...f,mode:e.target.value === "all_or_nothing" ? "all_or_nothing" : "keep" }))}><option value="keep">Keep what is raised</option><option value="all_or_nothing">Refund everyone</option></select></label>}
              {!practice && <label>Cover photo (optional)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => setFile(e.target.files?.[0] ?? null)} /></label>}
            </>}
            <div className="cw-actions">{step === 1 && <button type="button" className="cw-secondary" onClick={() => setStep(0)}>Back to story</button>}<button className="cw-button" type="submit">{step === 0 ? "Continue to funding" : "Preview campaign"}</button></div>
          </form> : <>
            <p>This isn’t public. Review your campaign before saving the draft, then choose whether to submit it.</p>
            <div className="cw-actions"><button className="cw-secondary" type="button" onClick={() => setStep(0)}>Edit story</button><button className="cw-secondary" type="button" onClick={() => setStep(1)}>Edit funding</button></div>
          </>}
        </section>}
      </div><aside className="cw-actionbox" aria-label="Campaign preview"><span className="cw-kicker">Organizer workspace</span><h2>{preview ? form.title : "Before you publish"}</h2><p className="cw-storycopy">{preview ? form.story : "Explain what the money will do and who benefits. You can preview and save a draft before sending it for approval."}</p>{preview && <><p>Goal: UGX {Number(form.goal).toLocaleString("en-UG")}</p>{form.beneficiary && <p>Beneficiary: {form.beneficiary}</p>}{!draft && <button type="button" className="cw-button" disabled={busy} onClick={() => void work(create)}>{busy ? "Saving…" : "Save draft"}</button>}</>}</aside></div>}
    {notice && <p className="cw-empty" role="status">{notice}</p>}
    {error && <p className="cw-empty" role="alert">{error}</p>}
  </>;
}
