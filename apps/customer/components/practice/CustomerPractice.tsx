"use client";

import { useEffect, useRef, useState } from "react";
import { CATEGORIES, JOURNEYS, type Category, type Journey } from "./catalog";
import styles from "./practice.module.css";

type Tab = "Home" | "Activity" | "Wallet" | "Messages" | "Account";
type Activity = { id: number; journey: Journey; status: "Completed" | "Cancelled"; details: Record<string, string> };
type View = { kind: "browse"; category?: Category } | { kind: "journey"; journey: Journey; step: number } | { kind: "activity" } | { kind: "receipt"; activity: Activity };
type Outcome = "success" | "empty" | "error";

export function CustomerPractice({ initialCategory }: { initialCategory?: Category }) {
  const [view, setView] = useState<View>({ kind: "browse", category: initialCategory });
  const [tab, setTab] = useState<Tab>("Home");
  const [search, setSearch] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [activities, setActivities] = useState<Activity[]>([]);
  const [outcome, setOutcome] = useState<Outcome>("success");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmReset, setConfirmReset] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const sequence = useRef(0);

  const journey = view.kind === "journey" ? view.journey : null;
  const screen = view.kind === "journey" ? view.journey.screens[view.step] : null;
  const title = view.kind === "journey" ? screen!.title : view.kind === "receipt" ? "Practice receipt" : view.kind === "activity" ? "Your practice activity" : view.category ?? "Explore Peebee";

  useEffect(() => {
    heading.current?.focus();
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [view]);

  function open(j: Journey) {
    setValues({}); setError(""); setNotice(""); setOutcome("success");
    setView({ kind: "journey", journey: j, step: 0 });
  }
  function navigate(next: View, nextTab = tab) {
    setView(next); setTab(nextTab); setError(""); setNotice(""); setSearch(""); setOutcome("success");
  }
  function chooseTab(next: Tab) {
    if (next === "Activity") navigate({ kind: "activity" }, next);
    else navigate({ kind: "browse", category: next === "Wallet" ? "Wallet" : next === "Account" ? "Account" : undefined }, next);
  }
  function finish(status: Activity["status"], details = values) {
    if (!journey) return;
    const activity: Activity = { id: ++sequence.current, journey, status, details };
    setActivities((previous) => [activity, ...previous]);
    navigate({ kind: "receipt", activity });
  }
  function advance(event: React.FormEvent) {
    event.preventDefault();
    if (view.kind !== "journey" || !screen) return;
    if (outcome === "error") { setError(screen.kind === "payment" ? "Sample payment declined. Choose another method or retry the successful outcome." : "This is a simulated error. Your sample details are preserved. Retry when you are ready."); return; }
    const current = Object.fromEntries((screen.fields ?? []).map((field) => [field.label, values[field.label] ?? field.value]));
    const nextValues = { ...values, ...current };
    setValues(nextValues);
    setError("");
    if (current.Confirmation === "Cancel") { finish("Cancelled", nextValues); return; }
    if (view.step === view.journey.screens.length - 1) { finish("Completed", nextValues); return; }
    setView({ ...view, step: view.step + 1 });
    setOutcome("success");
  }
  function reset() {
    setActivities([]); setValues({}); sequence.current = 0;
    setConfirmReset(false); navigate({ kind: "browse" }, "Home");
  }

  const filtered = JOURNEYS.filter((j) => {
    if (tab === "Messages" && j.id !== "chat") return false;
    if (view.kind === "browse" && view.category && j.category !== view.category) return false;
    return `${j.title} ${j.description}`.toLowerCase().includes(search.toLowerCase());
  });

  return <div className={styles.app} data-customer-practice>
    <header className={styles.header}>
      <div className={styles.brand}><span className={styles.mark} aria-hidden>P</span><div><strong>Peebee</strong><small>Customer practice</small></div></div>
      {/* Full document exit ensures no practice component/state survives in live. */}
      <a href="/account" className={styles.exit}>Exit practice</a>
    </header>
    <div className={styles.banner}><span aria-hidden>◇</span> UI simulation · Fictional people and money · Resets on refresh</div>
    <main className={styles.main}>
      <div className={styles.toolbar}>
        <button type="button" className={styles.textButton} disabled={view.kind === "browse" && !view.category && tab === "Home"} onClick={() => {
          if (view.kind === "journey" && view.step > 0) { setError(""); setOutcome("success"); setView({ ...view, step: view.step - 1 }); }
          else navigate({ kind: "browse" }, "Home");
        }}>← Back</button>
        <button type="button" className={styles.textButton} onClick={() => setConfirmReset(true)}>Restart practice</button>
      </div>
      <h1 tabIndex={-1} ref={heading} className={styles.title}>{title}</h1>
      {notice && <p role="status" className={styles.notice}>{notice}</p>}

      {view.kind === "browse" && <>
        <p className={styles.subtitle}>{tab === "Messages" ? "Open a sample conversation or explore call controls." : "Try the screens and controls at your own pace. Everything happens in this practice session."}</p>
        {!view.category && tab === "Home" && <>
          <section className={styles.welcome}><small>WELCOME, AMINA</small><h2>What would you like to try?</h2><p>Book a ride, build a basket or explore something new.</p></section>
          <div className={styles.categories} aria-label="Service categories">{CATEGORIES.map((category) => <button key={category} type="button" onClick={() => navigate({ kind: "browse", category })}>{category}<span aria-hidden>→</span></button>)}</div>
        </>}
        {view.category === "Wallet" && <section className={styles.welcome}><small>ILLUSTRATIVE BALANCE</small><h2>UGX 100,000</h2><p>Explore transaction forms and receipts using fictional funds.</p></section>}
        {view.category === "Account" && <section className={styles.profile}><strong>Amina · Practice customer</strong><p>Your real profile and preferences are never loaded here.</p></section>}
        <label className={styles.search}><span>Find a feature</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search rides, food, wallet…" /></label>
        <div className={styles.featureList}>{filtered.map((j) => <button type="button" key={j.id} onClick={() => open(j)} className={styles.feature} data-journey={j.id}>
          <span><small>{j.category}</small><strong>{j.title}</strong><span>{j.description}</span></span><span aria-hidden>→</span>
        </button>)}</div>
        {filtered.length === 0 && <section className={styles.panel}><h2>No matching features</h2><p>Try a different search.</p><button type="button" className={styles.secondary} onClick={() => setSearch("")}>Clear search</button></section>}
      </>}

      {view.kind === "journey" && screen && journey && <>
        <div className={styles.progress}><span>{journey.title}</span><span>Screen {view.step + 1} of {journey.screens.length}</span></div>
        <progress className={styles.progressBar} value={view.step + 1} max={journey.screens.length} aria-label="Journey progress" />
        <p className={styles.subtitle}>{screen.description}</p>
        <label className={styles.outcome}>Try a screen state<select value={outcome} onChange={(e) => { setOutcome(e.target.value as Outcome); setError(""); }}><option value="success">Normal experience</option><option value="empty">Nothing available</option><option value="error">Action fails</option></select></label>
        {outcome === "empty" ? <section className={styles.panel}><h2>Nothing available in this example</h2><p>This is how an empty result feels. Try the normal experience to continue.</p><button type="button" className={styles.primary} onClick={() => setOutcome("success")}>Show sample results</button></section> : <form onSubmit={advance} className={styles.panel}>
          {screen.kind === "tracking" && <div className={styles.map} aria-label="Illustrative route map"><span>Pickup</span><span className={styles.routeLine}>● ━ ━ ━ ●</span><span>Destination</span><small>Sample route · no live location</small></div>}
          {screen.kind === "chat" && <div className={styles.message}>Daniel: I am on my way to the pickup.</div>}
          {screen.kind === "lesson" && <div className={styles.message}>Example plan: review stock → serve customers → update your records.</div>}
          {screen.rows && <ul className={styles.rows}>{screen.rows.map((row) => <li key={row}>{row}</li>)}</ul>}
          {journey.amount && <div className={styles.amount}><span>Illustrative total</span><strong>{journey.amount}</strong></div>}
          {screen.fields?.map((field, index) => <div className={styles.field} key={field.label}><label htmlFor={`practice-field-${index}`}>{field.label}</label>
            {field.options ? <select id={`practice-field-${index}`} value={values[field.label] ?? field.value} onChange={(e) => setValues((previous) => ({ ...previous, [field.label]: e.target.value }))}>{field.options.map((option) => <option key={option}>{option}</option>)}</select>
              : field.multiline ? <textarea id={`practice-field-${index}`} required value={values[field.label] ?? field.value} onChange={(e) => setValues((previous) => ({ ...previous, [field.label]: e.target.value }))} rows={3} />
              : <input id={`practice-field-${index}`} required value={values[field.label] ?? field.value} onChange={(e) => setValues((previous) => ({ ...previous, [field.label]: e.target.value }))} />}
          </div>)}
          {Object.keys(values).length > 0 && <details className={styles.summary}><summary>Your sample selections</summary><dl>{Object.entries(values).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl></details>}
          {error && <div role="alert" className={styles.error}><p>{error}</p><button type="button" className={styles.secondary} onClick={() => { setOutcome("success"); setError(""); }}>Retry normal experience</button></div>}
          <button className={styles.primary} type="submit">{screen.action}</button>
        </form>}
        <div className={styles.journeyActions}>
          <button type="button" className={styles.textButton} onClick={() => { setNotice("Sample message from Daniel: Thank you for the update. I will meet you at the entrance."); }}>Message preview</button>
          <button type="button" className={styles.textButton} onClick={() => finish("Cancelled")}>Cancel sample activity</button>
        </div>
      </>}

      {view.kind === "activity" && <>
        <p className={styles.subtitle}>Completed and cancelled simulations from this session.</p>
        {activities.length === 0 ? <section className={styles.panel}><h2>No practice activity yet</h2><p>Try a feature to see its sample receipt here.</p><button className={styles.primary} type="button" onClick={() => chooseTab("Home")}>Explore features</button></section> : <div className={styles.featureList}>{activities.map((activity) => <button key={activity.id} type="button" className={styles.feature} onClick={() => navigate({ kind: "receipt", activity })}><span><strong>{activity.journey.title}</strong><span>{activity.status} · DEMO-{activity.id}</span></span><span aria-hidden>→</span></button>)}</div>}
      </>}

      {view.kind === "receipt" && <section className={styles.panel}>
        <div className={styles.receiptMark} aria-hidden>{view.activity.status === "Completed" ? "✓" : "×"}</div>
        <h2>{view.activity.journey.title} · {view.activity.status.toLowerCase()}</h2>
        <p>DEMO-{view.activity.id} · Practice only</p>
        <p>{view.activity.status === "Completed" ? "You have finished this sample journey." : "Your sample activity was cancelled. You can try it again any time."}</p>
        <dl className={styles.receiptDetails}>{Object.entries(view.activity.details).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
        <p className={styles.subtitle}>No real orders, payments, messages or account changes were made.</p>
        <button type="button" className={styles.primary} onClick={() => open(view.activity.journey)}>Try this again</button>
        <button type="button" className={styles.secondary} onClick={() => chooseTab("Activity")}>View practice activity</button>
        <button type="button" className={styles.textButton} onClick={() => chooseTab("Home")}>Explore another feature</button>
      </section>}
    </main>
    <nav className={styles.nav} aria-label="Practice navigation">{(["Home", "Activity", "Wallet", "Messages", "Account"] as Tab[]).map((item) => <button key={item} type="button" aria-current={tab === item ? "page" : undefined} onClick={() => chooseTab(item)}><span aria-hidden>{{ Home: "⌂", Activity: "≡", Wallet: "▣", Messages: "☏", Account: "○" }[item]}</span>{item}</button>)}</nav>
    {confirmReset && <ResetDialog onCancel={() => setConfirmReset(false)} onReset={reset} />}
  </div>;
}

function ResetDialog({ onCancel, onReset }: { onCancel: () => void; onReset: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} onCancel={onCancel} aria-labelledby="reset-title" className={styles.modal}>
    <h2 id="reset-title">Start a fresh practice session?</h2><p>Your sample activity and selections will be cleared.</p>
    <button type="button" autoFocus className={styles.secondary} onClick={onCancel}>Keep practising</button>
    <button type="button" className={styles.primary} onClick={onReset}>Clear and restart</button>
  </dialog>;
}
