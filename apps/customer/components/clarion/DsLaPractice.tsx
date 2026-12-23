"use client";

/* eslint-disable @next/next/no-img-element */
import { BottomDrawer } from "../BottomDrawer";
import { CircleMeetingCard, CircleMeetingPractice, initialMeeting, type PracticeMeeting } from "./CircleMeetingPractice";
import { useClarionPracticeReview } from "./ClarionPracticeReview";
import { Plus, UsersRound } from "lucide-react";
import { useEffect, useRef, useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import type { ClarionCommentPolicy } from "@peebee/shared";
import { setPracticeClarionPolicy, setPracticeClarionSupporter } from "../../lib/practice/clarion-engagement";
import { ClarionCommentRules, ClarionEngagementBar } from "./ClarionEngagement";
import { applyAction, canShareOut, loanDue, loanLimit, MAX_PRACTICE_SHARES, ME, MEMBER_FACES, newGroup, PRACTICE_FRIENDS, previewShareOut, ugx, type DsLaAction, type DsLaGroup, type Role } from "../../lib/dsla-practice";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { AvatarStack, CircleCard } from "./ClarionCards";
import { useClarionSingleView } from "./clarion-single-view";
import { ClarionUpdatesSheet, LatestUpdateCard, useUpdatesSheet } from "./ClarionUpdates";
import { practiceUpdatesFor } from "./clarion-updates-practice";

import { readClarionPracticeSlice, resetClarionPracticeProgress, writeClarionPracticeSlice } from "../../lib/practice/clarion-session";
import { PracticeSessionBar } from "./ClarionPracticeExtras";
import { initialGroups } from "../../lib/dsla-practice";

export function circleCardProps(g: DsLaGroup) {
  return { name: g.name, cover: g.cover, members: g.members.length, faces: g.members.map(name => MEMBER_FACES[name] ?? name), saved: g.balance, meets: g.meets };
}

const card = "clr-panel space-y-3";
const primary = "clr-btn clr-btn--gold";
const secondary = "clr-btn";
const field = "clr-field";

export function DsLaPractice({ groups, setGroups, query = "", initialId, initialCreating }: {
  groups: DsLaGroup[]; setGroups: Dispatch<SetStateAction<DsLaGroup[]>>; query?: string; initialId?: string; initialCreating?: boolean;
}) {
  const [id, setId] = useState<string | null>(initialId ?? null);
  const [openMeeting, setOpenMeeting] = useState(false);
  const [meetings, setMeetings] = useState<Record<string, PracticeMeeting>>(() => {
    const saved = readClarionPracticeSlice<{ meetings?: Record<string, PracticeMeeting> }>("circles");
    return saved?.meetings ?? {};
  });
  useEffect(() => {
    const prev = readClarionPracticeSlice<Record<string, unknown>>("circles") ?? {};
    writeClarionPracticeSlice("circles", { ...prev, groups, meetings });
  }, [groups, meetings]);
  const meetingFor = (g: DsLaGroup) => meetings[g.id + ":" + g.cycle] ?? initialMeeting(g);
  const [creating, setCreating] = useState(!!initialCreating);
  const form = useRef<HTMLFormElement>(null);
  const [commentPolicy, setCommentPolicy] = useState<ClarionCommentPolicy>("public");
  const group = groups.find(item => item.id === id && item.members.includes(ME));
  useClarionSingleView(!!group || creating);

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const name = String(fields.get("name") ?? "").trim();
    if (!name) return;
    const next = { ...newGroup(crypto.randomUUID(), name, {
      sharePrice: Number(fields.get("price")), months: Number(fields.get("months")),
      loanMultiple: Number(fields.get("multiple")), interest: Number(fields.get("interest")),
    }), cover: "/clarion/circle-new.webp", updateImage: "/clarion/update-circle-new.webp" };
    setGroups(current => [...current, next]);
    setPracticeClarionPolicy("circle", next.id, commentPolicy);
    setCreating(false);
    setId(next.id);
  }

  useRegisterNavBack(creating, () => setCreating(false), 5);
  useRegisterNavPrimaryAction(creating
    ? { tone: "gold", label: "Create circle", icon: Plus, onClick: () => form.current?.requestSubmit() }
    : null, 1);

  if (creating) return (
    <form ref={form} onSubmit={create} className={card} aria-label="New circle">
      <h2 className="clr-h2">New circle</h2>
      <label className="block space-y-2 text-sm font-semibold text-ink">Circle name<input className={field} required maxLength={45} name="name" defaultValue="Friends &amp; Neighbours Circle" /></label>
      <Choice name="price" label="Share price" options={[[5000, "UGX 5,000"], [10000, "UGX 10,000"]]} />
      <Choice name="months" label="Cycle length" options={[[9, "9 months"], [12, "12 months"]]} />
      <Choice name="multiple" label="Loan cap" options={[[2, "2× savings"], [3, "3× savings"]]} />
      <Choice name="interest" label="Loan interest" options={[[0, "0%"], [5, "5%"], [10, "10%"]]} />
      <ClarionCommentRules kind="circle" value={commentPolicy} onChange={setCommentPolicy} />
    </form>
  );

  const resetCircles = () => {
    resetClarionPracticeProgress();
    setGroups(initialGroups());
    setMeetings({});
    setOpenMeeting(false);
  };

  if (group) return (
    <div className="space-y-3">
      <PracticeSessionBar onReset={resetCircles} />
      <GroupView key={group.id} group={group} back={() => { setOpenMeeting(false); setId(null); }}
        meeting={meetingFor(group)} initiallyOpen={openMeeting}
        updateMeeting={next => setMeetings(current => ({...current,[group.id + ":" + group.cycle]:next}))} act={(role, action) => setGroups(current => current.map(item => item.id === group.id ? applyAction(item, role, action) : item))} />
    </div>
  );

  const allMine = groups.filter(g => g.members.includes(ME));
  const totalSaved = allMine.reduce((sum, g) => sum + g.balance, 0);
  const mine = allMine.filter(g => g.name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div className="clr-screen-stack">
      <PracticeSessionBar onReset={resetCircles} />
      <section className="clr-circles-hero" aria-label="Circles overview">
        <div className="clr-circles-hero-top">
          <div>
            <p className="clr-circles-hero-label">Total circle savings</p>
            <h2 className="clr-circles-hero-total">{ugx(totalSaved)}</h2>
            <p className="clr-circles-hero-sub">{allMine.length} {allMine.length === 1 ? "active circle" : "active circles"} · Invite-only</p>
          </div>
          <span className="clr-circles-hero-badge" aria-hidden><UsersRound size={22} /></span>
        </div>
        <button type="button" className="ph-primary" onClick={() => setCreating(true)}>
          <Plus size={18} aria-hidden /> Start a Circle
        </button>
      </section>
      {mine.filter(g => meetingFor(g).status !== "ready").map(g => <CircleMeetingCard key={g.id} group={g} meeting={meetingFor(g)} onOpen={() => { setOpenMeeting(true); setId(g.id); }} />)}
      <section aria-label="My circles">
        <div className="ph-section-heading"><h2>Your circles</h2></div>
        <ul className="clr-list" style={{ marginTop: 0 }}>
          {mine.map(g => <li key={g.id}><CircleCard {...circleCardProps(g)} onOpen={() => setId(g.id)} /></li>)}
          {!mine.length && <li className="clr-empty">No matches</li>}
        </ul>
      </section>
    </div>
  );
}

/** Equal-width option tiles; the selected tile gets the gold border. */
function Choice({ name, label, options }: { name: string; label: string; options: [number, string][] }) {
  const [value, setValue] = useState(options[0][0]);
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold text-ink">{label}</legend>
      <input type="hidden" name={name} value={value} />
      <div className="clr-amounts" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map(([option, text]) => <button key={option} type="button" aria-pressed={option === value} onClick={() => setValue(option)}>{text}</button>)}
      </div>
    </fieldset>
  );
}

function GroupView({ group: g, back, act, meeting, updateMeeting, initiallyOpen }: {
  group: DsLaGroup; back: () => void; act: (role: Role, action: DsLaAction) => void;
  meeting: PracticeMeeting; updateMeeting: (next: PracticeMeeting) => void; initiallyOpen: boolean;
}) {
  const review = useClarionPracticeReview();
  const [role, setRole] = useState<Role>("member");
  const [shares, setShares] = useState("1");
  const [amount, setAmount] = useState("");
  const [sheet, setSheet] = useState<"shares" | "loan" | "invite" | null>(null);
  const [contactQuery, setContactQuery] = useState("");
  const [contact, setContact] = useState("");
  const [preview, setPreview] = useState(false);
  const admin = role === "admin" && g.admins.includes(ME);
  const send = (action: DsLaAction) => act(role, action);
  const loan = g.loan;
  const loanAmount = Number(amount);
  const count = Number(shares);
  const shareTotal = count * g.rules.sharePrice;
  const validShares = Number.isSafeInteger(count) && count > 0 && count <= MAX_PRACTICE_SHARES && Number.isSafeInteger(shareTotal);
  const maxLoan = loanLimit(g);
  const validLoan = Number.isSafeInteger(loanAmount) && loanAmount > 0 && loanAmount <= maxLoan;
  const active = g.phase === "open";
  const allowed = canShareOut(g);
  const canBuy = !admin && active && !g.pendingShares;

  useRegisterNavBack(true, back, 5);
  const holds = (g.holdings[ME] ?? 0) > 0;
  useEffect(() => { setPracticeClarionSupporter("circle", g.id, holds); }, [g.id, holds]);
  const canRequest = !admin && active && maxLoan > 0 && (!loan || loan.state === "settled");
  const buy = () => setSheet("shares");
  const request = () => { setAmount(""); setSheet("loan"); };
  const availableContacts = PRACTICE_FRIENDS.filter(name => !g.invites.includes(name) && !g.members.includes(name));
  const confirmShares = () => {
    if (!canBuy || !validShares) return;
    setSheet(null);
    review({ type: "payment", name: g.name, purpose: "Circle share purchase", description: `${count} ${count === 1 ? "share" : "shares"} at ${ugx(g.rules.sharePrice)} each · Cycle ${g.cycle}`, amount: shareTotal, onConfirm: () => send({ type: "buy-shares", shares: count }) });
  };
  useRegisterNavPrimaryAction(admin ? { tone: "gold", label: "Member view", icon: UsersRound, onClick: () => { setRole("member"); setPreview(false); } } : {
    tone: "gold", label: "Buy shares", disabled: !canBuy, onClick: buy,
    companion: { label: "Request loan", disabled: !canRequest, onClick: request },
  }, 2);

  return (
    <section aria-label="Private circle" className="space-y-4">
      <div className="clr-detail-cover clr-detail-cover--circle">
        <img src={g.cover ?? "/clarion/circle-katabi.webp"} alt="" />
        <span className="clr-circle-shade" />
        <span className="clr-detail-cover-copy"><b>{g.name}</b><span>{g.members.length} members · Invite only · Cycle {g.cycle}: {g.phase === "open" ? "Open" : g.phase === "ended" ? "Ended" : "Shared out"}</span></span>
      </div>
      <div className="clr-tiles">
        <div><small>Group balance</small><b>{ugx(g.balance)}</b></div>
        <div><small>Your shares</small><b>{g.holdings[ME] ?? 0}</b></div>
        <div><small>Share price</small><b>{ugx(g.rules.sharePrice)}</b></div>
        <div><small>Loan interest</small><b>{g.rules.interest}%</b></div>
      </div>
      {g.admins.includes(ME) && (
        <div role="group" aria-label="View as" className="filter-bar">
          <button type="button" aria-pressed={!admin} onClick={() => { setRole("member"); setPreview(false); }}>Member view</button>
          <button type="button" aria-pressed={admin} onClick={() => setRole("admin")}>Admin view</button>
        </div>
      )}

      <CircleMeetingPractice key={`${g.id}:${g.cycle}`} group={g} admin={admin} meeting={meeting} update={updateMeeting} initiallyOpen={initiallyOpen} />

      <BottomDrawer isOpen={sheet === "shares" && canBuy} onClose={() => setSheet(null)} title="Buy Circle shares">
        <p>One share costs <strong>{ugx(g.rules.sharePrice)}</strong>. This is Practice; no money moves.</p>
        <div className="clr-amounts" role="group" aria-label="Quick share quantities">
          {[1, 2, 3].map(n => <button type="button" key={n} aria-pressed={n === count} onClick={() => setShares(String(n))}>{n} {n === 1 ? "share" : "shares"}</button>)}
        </div>
        <form className="space-y-3" onSubmit={event => { event.preventDefault(); confirmShares(); }}>
          <label className="block space-y-2">Number of shares<input className={field} type="number" min={1} max={MAX_PRACTICE_SHARES} step={1} value={shares} onChange={event => setShares(event.target.value)} required /></label>
          <p role="status">Total: <strong>{validShares ? ugx(shareTotal) : "Enter a whole number of shares"}</strong></p>
          <button type="submit" disabled={!validShares} className={primary}>Review share purchase</button>
        </form>
      </BottomDrawer>
      <BottomDrawer isOpen={sheet === "loan" && canRequest} onClose={() => setSheet(null)} title="Request a Circle loan">
        <form className="space-y-3" onSubmit={event => {
          event.preventDefault();
          if (!canRequest || !validLoan) return;
          send({ type: "request-loan", amount: loanAmount }); setSheet(null);
        }}>
          <p>Available to request: <strong>{ugx(maxLoan)}</strong>. An admin must approve before funds can be released.</p>
          <label className="block space-y-2">Amount to borrow (UGX)<input className={field} type="number" min={1} max={maxLoan} step={1} value={amount} onChange={event => setAmount(event.target.value)} required /></label>
          <p role="status">{validLoan ? `Interest (${g.rules.interest}%): ${ugx(loanDue(loanAmount, g.rules) - loanAmount)} · Total due: ${ugx(loanDue(loanAmount, g.rules))}` : "Enter an amount within your available limit."}</p>
          <button type="submit" className={primary} disabled={!validLoan}>Send Practice loan request</button>
        </form>
      </BottomDrawer>

      <section className={card} aria-label="Members and invitations">
        <div className="flex items-center justify-between gap-3"><h3 className="clr-h3">Members</h3><AvatarStack people={g.members.map(name => MEMBER_FACES[name] ?? name)} count={g.members.length} size="sm" /></div>
        <ul className="clr-member-list">
          {g.members.map(name => <li key={name}>
            <span className="clr-member"><AvatarStack people={[MEMBER_FACES[name] ?? name]} size="sm" /><span>{name}</span><small>{g.admins.includes(name) ? "Admin" : "Member"}</small></span>
            {admin && !g.admins.includes(name) && <button className={secondary} type="button" onClick={() => send({ type: "appoint-admin", name })}>Make admin</button>}
          </li>)}
        </ul>
        <button className={secondary} type="button" onClick={() => { setContact(""); setContactQuery(""); setSheet("invite"); }}><UsersRound size={18} aria-hidden /> Invite members</button>
        <BottomDrawer isOpen={sheet === "invite"} onClose={() => setSheet(null)} title="Invite members">
          {!contact ? <>
            <p className="text-sm text-ink-500">Choose a fictional contact. Practice does not read your address book or send a message.</p>
            <label className="block space-y-2">Search contacts<input className={field} type="search" value={contactQuery} onChange={event => setContactQuery(event.target.value)} /></label>
            <ul className="clr-member-list">{availableContacts.filter(name => name.toLowerCase().includes(contactQuery.trim().toLowerCase())).map(name => <li key={name}>
              <button className={secondary} type="button" onClick={() => setContact(name)}><AvatarStack people={[MEMBER_FACES[name] ?? name]} size="sm" />{name}</button>
            </li>)}</ul>
            {!availableContacts.some(name => name.toLowerCase().includes(contactQuery.trim().toLowerCase())) && <p role="status">No available contacts match.</p>}
          </> : <>
            <p>Invite <strong>{contact}</strong> to {g.name}? An admin must approve before they can join.</p>
            <button className={secondary} type="button" onClick={() => setContact("")}>Choose a different contact</button>
            <button className={primary} type="button" onClick={() => { if (!availableContacts.includes(contact)) return; send({ type: "invite", name: contact }); setSheet(null); }}>Send Practice invitation</button>
          </>}
        </BottomDrawer>
        {g.invites.map(name => (
          <div key={name} className="clr-inset space-y-2">
            <p role="status">{name} · Awaiting admin approval</p>
            {admin && <div className="flex flex-wrap gap-2">
              <button type="button" className={primary} onClick={() => send({ type: "approve-invite", name })}>Approve {name}</button>
              <button type="button" className={secondary} onClick={() => send({ type: "decline-invite", name })}>Decline</button>
            </div>}
          </div>
        ))}
      </section>

      <section className={card} aria-label="Group wallet and loans">
        <h3 className="clr-h3">Loans</h3>
        {g.pendingShares > 0 && <>
          <p role="status" className="text-sm text-ink">Share purchase awaiting confirmation: {ugx(g.pendingShares * g.rules.sharePrice)}</p>
          {admin && <button type="button" className={primary} onClick={() => send({ type: "confirm-shares" })}>Confirm share purchase</button>}
        </>}
        {active && <p className="text-sm text-ink-500">Available to request: <b className="text-ink">{ugx(loanLimit(g))}</b></p>}
        {loan && <p role="status" className="text-sm text-ink">{({ requested: "Loan awaiting approval", approved: "Loan approved · Not yet released", issued: "Loan released", "repayment-pending": "Repayment awaiting confirmation", settled: "Loan repaid" })[loan.state]}: {ugx(loan.state === "repayment-pending" || loan.state === "settled" ? loanDue(loan.amount, g.rules) : loan.amount)}</p>}
        {admin && loan?.state === "requested" && <button type="button" className={primary} onClick={() => send({ type: "approve-loan" })}>Approve loan</button>}
        {admin && (loan?.state === "requested" || loan?.state === "approved") && <button type="button" className={secondary} onClick={() => send({ type: "decline-loan" })}>Decline loan</button>}
        {admin && loan?.state === "approved" && <button type="button" className={primary} onClick={() => send({ type: "issue-loan" })}>Confirm loan release</button>}
        {!admin && loan?.state === "issued" && <button type="button" className={secondary} onClick={() => review({ type: "payment", name: g.name, purpose: "Circle loan repayment", description: `Principal ${ugx(loan.amount)} plus ${ugx(loanDue(loan.amount, g.rules) - loan.amount)} interest`, amount: loanDue(loan.amount, g.rules), onConfirm: () => send({ type: "record-repayment" }) })}>Repay loan: {ugx(loanDue(loan.amount, g.rules))}</button>}
        {admin && loan?.state === "repayment-pending" && <button type="button" className={primary} onClick={() => send({ type: "confirm-repayment" })}>Confirm repayment</button>}
        <ClarionEngagementBar type="circle" id={g.id} kind="circle" title={g.name} onAction={canBuy ? buy : undefined} />
        <CircleLatestUpdate g={g} />
      {!!g.ledger.length && <ol aria-label="Confirmed ledger entries" className="space-y-1 border-t border-[var(--border-faint)] pt-3 text-sm text-ink-500">{g.ledger.map((entry, i) => <li key={i}>{entry}</li>)}</ol>}
      </section>

      <section className={card} aria-label="Cycle share-out">
        <h3 className="clr-h3">Cycle and share-out</h3>
        <p className="text-sm text-ink-500">{g.rules.months} months · Loan cap {g.rules.loanMultiple}× savings</p>
        {admin && active && <button type="button" className={secondary} disabled={!Object.values(g.holdings).some(count => count > 0) || loan?.state === "requested" || loan?.state === "approved"} onClick={() => send({ type: "end-cycle" })}>End cycle</button>}
        {g.phase === "ended" && !allowed && <p role="status" className="text-sm text-ink">Resolve pending shares and loans before sharing out.</p>}
        {admin && allowed && !preview && <button type="button" className={secondary} onClick={() => setPreview(true)}>Preview share-out</button>}
        {admin && allowed && preview && <>
          <ul className="space-y-1 text-sm text-ink">{previewShareOut(g).map(row => <li key={row.name} className="flex justify-between gap-3"><span>{row.name} · {row.shares} shares</span><b>{ugx(row.amount)}</b></li>)}</ul>
          <button type="button" className={primary} onClick={() => { send({ type: "share-out" }); setPreview(false); }}>Confirm share-out</button>
        </>}
        {g.history.slice().reverse().map(item => (
          <details key={item.cycle} className="clr-inset space-y-2 text-sm text-ink">
            <summary className="cursor-pointer font-semibold">Cycle {item.cycle} shared out: {ugx(item.total)}</summary>
            <p className="font-semibold">Payout breakdown</p>
            <ul className="space-y-1">{item.payouts.map(row => (
              <li key={row.name} className="flex justify-between gap-3"><span>{row.name} · {row.shares} {row.shares === 1 ? "share" : "shares"}</span><b>{ugx(row.amount)}</b></li>
            ))}</ul>
            <p className="font-semibold">Confirmed entries</p>
            <ol className="list-decimal space-y-1 pl-5">{item.ledger.map((entry, i) => <li key={i}>{entry}</li>)}</ol>
          </details>
        ))}
        {admin && g.phase === "shared" && <button type="button" className={primary} onClick={() => send({ type: "start-cycle" })}>Start next cycle</button>}
      </section>
    </section>
  );
}

/** The circle's latest update; tapping it opens the circle's Updates sheet. */
function CircleLatestUpdate({ g }: { g: DsLaGroup }) {
  const sheet = useUpdatesSheet();
  const text = g.ledger[g.ledger.length - 1] ?? "Cycle " + g.cycle + " is open.";
  const source = { mode: "practice" as const, key: "circle-" + g.id, seed: () => practiceUpdatesFor({ id: "circle-" + g.id, kind: "dsla", title: g.name, tag: "Savings", update: text, supporters: g.members.length }) };
  return <>
    <LatestUpdateCard image={g.updateImage ?? "/clarion/update-circle-new.webp"} text={text} onOpen={sheet.show} />
    <ClarionUpdatesSheet open={sheet.open} onClose={sheet.hide} title={g.name} source={source} />
  </>;
}
