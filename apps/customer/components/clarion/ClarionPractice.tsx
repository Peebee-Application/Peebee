"use client";

import { Check, ChevronRight, FlaskConical, MapPin, Plus, UsersRound } from "lucide-react";
import { useState, type Dispatch, type SetStateAction } from "react";
import { CLARION_SECTIONS, type ClarionSection } from "../../lib/clarion-nav";
import { useClarionPracticeReview } from "./ClarionPracticeReview";
import { DsLaPractice } from "./DsLaPractice";
import { initialGroups, type DsLaGroup } from "../../lib/dsla-practice";
import { DEMO_ACTIONS, DEMO_LISTINGS, DEMO_TEMPLATES, type DemoAction, type DemoListing } from "./clarion-practice-data";

const AMOUNTS = [5_000, 10_000, 25_000];
const money = (amount: number) => `UGX ${amount.toLocaleString("en-UG")}`;
const templateLabel = { projects: "project", campaigns: "campaign", petitions: "petition", groups: "group" };
type Responses = Partial<Record<string, Partial<Record<DemoAction, number>>>>;

const card = "rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-sm";
const chip = "rounded-full bg-[rgb(var(--surface-muted))] px-3 py-1 text-xs font-semibold text-ink";
const primary = "min-h-11 rounded-full bg-gold px-4 py-2 text-sm font-bold text-ink-gold";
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
  return <p className="flex items-center gap-2 text-sm text-ink-500"><UsersRound size={16} aria-hidden />{supporters} {listing.section === "groups" ? "members" : listing.actions.includes("sign") ? "signatures" : "supporters"}</p>;
}

export function ClarionPractice({ section }: { section: ClarionSection }) {
  const [responses, setResponses] = useState<Responses>({});
  const [published, setPublished] = useState<DemoListing[]>([]);
  const [groups, setGroups] = useState<DsLaGroup[]>(initialGroups);
  return (
    <>
      <div className="flex items-start gap-3 rounded-2xl bg-[rgb(var(--surface-muted))] p-4 text-ink">
        <FlaskConical size={20} className="mt-0.5 shrink-0" aria-hidden />
        <div>
          <p className="text-sm font-bold">Clarion Practice</p>
          <p className="mt-0.5 text-sm text-ink-500">These examples are fictional. No money moves and nothing is sent. Changes reset when you reload.</p>
        </div>
      </div>
      {section === "dsla"
        ? <DsLaPractice groups={groups} setGroups={setGroups} />
        : <PracticeSection key={section} {...{ section, responses, setResponses, published, setPublished }} />}
    </>
  );
}

function PracticeSection({ section, responses, setResponses, published, setPublished }: {
  section: Exclude<ClarionSection, "dsla">;
  responses: Responses;
  setResponses: Dispatch<SetStateAction<Responses>>;
  published: DemoListing[];
  setPublished: Dispatch<SetStateAction<DemoListing[]>>;
}) {
  const review = useClarionPracticeReview();
  const [opened, setOpened] = useState<DemoListing | null>(null);
  const [action, setAction] = useState<DemoAction | null>(null);
  const [amount, setAmount] = useState(10_000);
  const [feedback, setFeedback] = useState("");
  const [creating, setCreating] = useState(false);
  const [template, setTemplate] = useState<DemoListing | null>(null);

  function browse() {
    setOpened(null); setAction(null); setFeedback(""); setCreating(false); setTemplate(null);
  }

  function open(listing: DemoListing) {
    setOpened(listing); setAction(null); setAmount(10_000); setFeedback("");
  }

  function complete() {
    if (!opened || !action || responses[opened.id]?.[action]) return;
    setResponses(current => {
      if (current[opened.id]?.[action]) return current;
      return { ...current, [opened.id]: { ...current[opened.id], [action]: action === "give" ? amount : 1 } };
    });
    setFeedback(DEMO_ACTIONS[action].done);
    setAction(null);
  }

  function confirm() {
    if (!opened || !action || responses[opened.id]?.[action]) return;
    if (action === "give" || action === "paid") {
      review({
        type: "payment", name: opened.title,
        purpose: action === "paid" ? "First month of practice membership" : opened.section === "campaigns" ? "Campaign support" : "Project donation",
        amount: action === "paid" ? 10_000 : amount,
        onConfirm: complete,
      });
    } else if (action === "sign") {
      review({ type: "signature", name: opened.title, description: opened.summary, onConfirm: complete });
    } else complete();
  }

  function publish() {
    if (!template || published.some(listing => listing.id === template.id)) return;
    const candidate = template;
    setPublished(current => current.some(listing => listing.id === candidate.id) ? current : [...current, candidate]);
    browse();
    open(candidate);
    setFeedback("Sample published in Practice only.");
  }

  const templates = DEMO_TEMPLATES.filter(option => option.section === section && !published.some(listing => listing.id === option.id));
  const listings = [...published, ...DEMO_LISTINGS].filter(listing => listing.section === section);
  const { icon: Icon, label } = CLARION_SECTIONS.find(item => item.id === section)!;

  return (
    <>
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
              {templates.map(option => <button key={option.id} type="button" className={secondary} onClick={() => setTemplate(option)}>Sample {templateLabel[option.section]}</button>)}
            </div>
          )}
          <button type="button" className="block py-2 text-sm font-semibold text-ink underline" onClick={() => browse()}>Back to examples</button>
        </section>
      ) : opened ? (
        <section className={`${card} space-y-4`} aria-labelledby="practice-listing-title">
          <button type="button" className="py-2 text-sm font-semibold text-ink underline" onClick={() => browse()}>Back to examples</button>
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
                <button type="button" className={primary} onClick={confirm}>{action === "give" || action === "paid" ? "Continue to checkout" : action === "sign" ? "Review signature" : DEMO_ACTIONS[action].confirm}</button>
                <button type="button" className={secondary} onClick={() => setAction(null)}>Cancel</button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {opened.actions.map(kind => responses[opened.id]?.[kind]
                ? <span key={kind} className={`inline-flex items-center gap-1 ${chip}`}><Check size={14} aria-hidden />{DEMO_ACTIONS[kind].selected}</span>
                : <button type="button" key={kind} className={primary} onClick={() => { setFeedback(""); setAction(kind); }}>{kind === "give" && opened.section === "campaigns" ? "Support with a contribution" : DEMO_ACTIONS[kind].label}</button>
              )}
            </div>
          )}
        </section>
      ) : (
        <section className="space-y-3" aria-labelledby="practice-clarion-section">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="practice-clarion-section" className="flex items-center gap-2 font-bold text-ink"><Icon size={18} aria-hidden />{label} to try</h2>
            {templates.length > 0 && <button type="button" className={`inline-flex items-center gap-1 ${secondary}`} onClick={() => setCreating(true)}><Plus size={16} aria-hidden />Create a sample</button>}
          </div>
          <ul className="space-y-3">
            {listings.map(listing => (
              <li key={listing.id}>
                <button type="button" className={`w-full text-left transition-transform active:scale-[.99] ${card}`} onClick={() => open(listing)}>
                  <span className="flex items-start justify-between gap-2">
                    <span><span className={chip}>{listing.tag}</span><span className="mt-2 block text-base font-bold text-ink">{listing.title}</span></span>
                    <ChevronRight size={18} className="mt-1 shrink-0 text-ink-500" aria-hidden />
                  </span>
                  <span className="my-2 block text-sm text-ink-500">{listing.area} · {listing.summary}</span>
                  <span className="block text-xs font-semibold text-ink">{listing.actions.map(kind => kind === "give" && listing.section === "campaigns" ? "Support with a contribution" : DEMO_ACTIONS[kind].label).join(" · ")}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
