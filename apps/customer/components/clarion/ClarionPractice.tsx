"use client";

import { Building2, Check, ChevronRight, FlaskConical, HandHeart, MapPin, Megaphone, Plus, UsersRound } from "lucide-react";
import { useState } from "react";
import { DEMO_ACTIONS, DEMO_LISTINGS, DEMO_SECTIONS, DEMO_TEMPLATES, type DemoAction, type DemoListing, type DemoSection } from "./clarion-practice-data";

const AMOUNTS = [5_000, 10_000, 25_000];
const money = (amount: number) => `UGX ${amount.toLocaleString("en-UG")}`;
const icons = { Projects: HandHeart, Campaigns: Megaphone, Organizations: Building2 };
type Responses = Partial<Record<string, Partial<Record<DemoAction, number>>>>;

const card = "rounded-3xl bg-[rgb(var(--surface-card))] p-4 shadow-sm";
const chip = "rounded-full bg-[rgb(var(--surface-muted))] px-3 py-1 text-xs font-semibold text-ink";
const primary = "min-h-11 rounded-full bg-gold/20 px-4 py-2 text-sm font-bold text-ink";
const secondary = "min-h-11 rounded-full border border-[var(--border-faint)] px-4 py-2 text-sm font-semibold text-ink";

function ListingProgress({ listing, response }: { listing: DemoListing; response?: Responses[string] }) {
  const supporters = listing.supporters + Number(Boolean(response && Object.keys(response).length));
  if (listing.goal !== undefined) {
    const raised = (listing.raised ?? 0) + (response?.give ?? 0);
    const value = Math.min(100, Math.round((raised / listing.goal) * 100));
    return (
      <div className="space-y-2">
        <p className="text-sm text-ink"><strong>{money(raised)}</strong> <span className="text-ink-500">of {money(listing.goal)}</span></p>
        <div role="progressbar" aria-label="Practice funding progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} className="h-2 overflow-hidden rounded-full bg-[rgb(var(--surface-muted))]">
          <div className="h-full rounded-full bg-gold" style={{ width: `${value}%` }} />
        </div>
      </div>
    );
  }
  return <p className="flex items-center gap-2 text-sm text-ink-500"><UsersRound size={16} aria-hidden />{supporters} {listing.section === "Organizations" ? "members" : listing.actions.includes("sign") ? "signatures" : "supporters"}</p>;
}

export function ClarionPractice() {
  const [section, setSection] = useState<DemoSection>("Projects");
  const [opened, setOpened] = useState<DemoListing | null>(null);
  const [action, setAction] = useState<DemoAction | null>(null);
  const [amount, setAmount] = useState(10_000);
  const [responses, setResponses] = useState<Responses>({});
  const [feedback, setFeedback] = useState("");
  const [published, setPublished] = useState<DemoListing[]>([]);
  const [creating, setCreating] = useState(false);
  const [template, setTemplate] = useState<DemoListing | null>(null);

  function browse(next: DemoSection) {
    setSection(next); setOpened(null); setAction(null); setFeedback(""); setCreating(false); setTemplate(null);
  }

  function open(listing: DemoListing) {
    setOpened(listing); setAction(null); setAmount(10_000); setFeedback("");
  }

  function confirm() {
    if (!opened || !action || responses[opened.id]?.[action]) return;
    setResponses(current => {
      if (current[opened.id]?.[action]) return current;
      return { ...current, [opened.id]: { ...current[opened.id], [action]: action === "give" ? amount : 1 } };
    });
    setFeedback(DEMO_ACTIONS[action].done);
    setAction(null);
  }

  function publish() {
    if (!template || published.some(listing => listing.id === template.id)) return;
    const candidate = template;
    setPublished(current => current.some(listing => listing.id === candidate.id) ? current : [...current, candidate]);
    browse(candidate.section);
    open(candidate);
    setFeedback("Sample published in Practice only.");
  }

  const templates = DEMO_TEMPLATES.filter(option => !published.some(listing => listing.id === option.id));
  const listings = [...published, ...DEMO_LISTINGS].filter(listing => listing.section === section);
  const Icon = icons[section];

  return (
    <div className="space-y-4 px-5 pb-8 pt-6">
      <h1 className="page-title">PB Clarion</h1>
      <div className="flex items-start gap-3 rounded-3xl bg-[rgb(var(--surface-muted))] p-4 text-ink">
        <FlaskConical size={20} className="mt-0.5 shrink-0" aria-hidden />
        <div>
          <p className="text-sm font-bold">Clarion Practice</p>
          <p className="mt-0.5 text-sm text-ink-500">These examples are fictional. No money moves and nothing is sent. Changes reset when you reload this page.</p>
        </div>
      </div>

      <div className="filter-bar" role="group" aria-label="Clarion sections">
        {DEMO_SECTIONS.map(name => <button type="button" key={name} aria-pressed={section === name} onClick={() => browse(name)}>{name}</button>)}
      </div>

      {creating ? (
        <section className={`${card} space-y-3`} aria-labelledby="sample-create-title">
          <h2 id="sample-create-title" className="font-bold text-ink">Create a sample listing</h2>
          <p className="text-sm text-ink-500">Choose an example to preview it as the organizer. Nothing becomes public.</p>
          {template ? (
            <>
              <p className="text-base font-bold text-ink">{template.title}</p>
              <p className="text-sm text-ink-500">{template.summary}</p>
              <button type="button" className={primary} onClick={publish}>Publish practice sample</button>
              <button type="button" className={`${secondary} ml-2`} onClick={() => setTemplate(null)}>Change example</button>
            </>
          ) : (
            <div className="flex flex-wrap gap-2">
              {templates.map(option => <button key={option.id} type="button" className={secondary} onClick={() => setTemplate(option)}>Sample {option.section === "Projects" ? "project" : "campaign"}</button>)}
            </div>
          )}
          <button type="button" className="block py-2 text-sm font-semibold text-ink underline" onClick={() => browse(section)}>Back to examples</button>
        </section>
      ) : opened ? (
        <section className={`${card} space-y-4`} aria-labelledby="practice-listing-title">
          <button type="button" className="py-2 text-sm font-semibold text-ink underline" onClick={() => browse(section)}>Back to examples</button>
          <div>
            <span className={chip}>{opened.tag}</span>
            <h2 id="practice-listing-title" className="mt-2 text-xl font-bold text-ink">{opened.title}</h2>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-ink-500"><MapPin size={15} aria-hidden />{opened.area} · {opened.organizer}</p>
          </div>
          <ListingProgress listing={opened} response={responses[opened.id]} />
          <p className="text-sm leading-relaxed text-ink">{opened.summary}</p>
          <div className="rounded-2xl bg-[rgb(var(--surface-muted))] p-3 text-sm text-ink">
            <p className="mb-1 font-bold">Organizer update</p><p>{opened.update}</p>
          </div>
          {feedback && <p role="status" className="flex items-center gap-2 text-sm font-bold text-ink"><Check size={18} aria-hidden />{feedback}</p>}
          {action ? (
            <div className="space-y-3 rounded-2xl border border-[var(--border-faint)] p-3" aria-label="Practice confirmation">
              {action === "give" ? (
                <div className="filter-bar" role="group" aria-label="Example amount">
                  {AMOUNTS.map(value => <button key={value} type="button" aria-pressed={value === amount} onClick={() => setAmount(value)}>{money(value)}</button>)}
                </div>
              ) : <p className="text-sm text-ink-500">{action === "paid" ? "Example dues: UGX 10,000 per month. No payment or subscription is created." : "This uses a fictional participant. No name, contact details or invitation is sent."}</p>}
              <div className="flex flex-wrap gap-2">
                <button type="button" className={primary} onClick={confirm}>{DEMO_ACTIONS[action].confirm}</button>
                <button type="button" className={secondary} onClick={() => setAction(null)}>Cancel</button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {opened.actions.map(kind => responses[opened.id]?.[kind]
                ? <span key={kind} className={`inline-flex items-center gap-1 ${chip}`}><Check size={14} aria-hidden />{DEMO_ACTIONS[kind].selected}</span>
                : <button type="button" key={kind} className={primary} onClick={() => { setFeedback(""); setAction(kind); }}>{DEMO_ACTIONS[kind].label}</button>
              )}
            </div>
          )}
        </section>
      ) : (
        <section className="space-y-3" aria-labelledby="practice-clarion-section">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="practice-clarion-section" className="flex items-center gap-2 font-bold text-ink"><Icon size={18} aria-hidden />{section === "Organizations" ? "Organizations & movements" : section}</h2>
            {templates.length > 0 && <button type="button" className={`inline-flex items-center gap-1 ${secondary}`} onClick={() => setCreating(true)}><Plus size={16} aria-hidden />Create a sample</button>}
          </div>
          <ul className="space-y-3">
            {listings.map(listing => (
              <li key={listing.id}>
                <button type="button" className={`w-full text-left ${card}`} onClick={() => open(listing)}>
                  <span className="flex items-start justify-between gap-2">
                    <span><span className={chip}>{listing.tag}</span><span className="mt-2 block text-base font-bold text-ink">{listing.title}</span></span>
                    <ChevronRight size={18} className="mt-1 shrink-0 text-ink-500" aria-hidden />
                  </span>
                  <span className="my-2 block text-sm text-ink-500">{listing.area} · {listing.summary}</span>
                  <span className="block text-xs font-semibold text-ink">{listing.actions.map(kind => DEMO_ACTIONS[kind].label).join(" · ")}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
