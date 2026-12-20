"use client";

/* eslint-disable @next/next/no-img-element */
import { useClarionPracticeReview } from "./ClarionPracticeReview";
import { Coins, Plus, UsersRound } from "lucide-react";
import { useEffect, useRef, useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import type { ClarionCommentPolicy } from "@peebee/shared";
import { setPracticeClarionPolicy, setPracticeClarionSupporter } from "../../lib/practice/clarion-engagement";
import { ClarionCommentRules, ClarionEngagementBar } from "./ClarionEngagement";
import { applyAction, canShareOut, loanDue, loanLimit, ME, MEMBER_FACES, newGroup, PRACTICE_FRIENDS, previewShareOut, ugx, type DsLaAction, type DsLaGroup, type Role } from "../../lib/dsla-practice";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { AvatarStack, CircleCard } from "./ClarionCards";
import { useClarionSingleView } from "./clarion-single-view";
import { ClarionUpdatesSheet, LatestUpdateCard, useUpdatesSheet } from "./ClarionUpdates";
import { practiceUpdatesFor } from "./clarion-updates-practice";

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
    : group ? null : { tone: "gold", label: "Start a Circle", icon: Plus, onClick: () => setCreating(true) }, 1);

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

  if (group) return <GroupView key={group.id} group={group} back={() => setId(null)} act={(role, action) => setGroups(current => current.map(item => item.id === group.id ? applyAction(item, role, action) : item))} />;

  const mine = groups.filter(g => g.members.includes(ME) && g.name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <ul className="clr-list" aria-label="My circles">
      {mine.map(g => <li key={g.id}><CircleCard {...circleCardProps(g)} onOpen={() => setId(g.id)} /></li>)}
      {!mine.length && <li className="clr-empty">No matches</li>}
    </ul>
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

function GroupView({ group: g, back, act }: { group: DsLaGroup; back: () => void; act: (role: Role, action: DsLaAction) => void }) {
  const review = useClarionPracticeReview();
  const [role, setRole] = useState<Role>("member");
  const [shares, setShares] = useState(1);
  const [preview, setPreview] = useState(false);
  const admin = role === "admin" && g.admins.includes(ME);
  const send = (action: DsLaAction) => act(role, action);
  const loan = g.loan;
  const loanAmount = g.rules.sharePrice * 2;
  const active = g.phase === "open";
  const allowed = canShareOut(g);
  const canBuy = !admin && active && !g.pendingShares;

  useRegisterNavBack(true, back, 5);
  const holds = (g.holdings[ME] ?? 0) > 0;
  useEffect(() => { setPracticeClarionSupporter("circle", g.id, holds); }, [g.id, holds]);
  const buy = () => review({ type: "payment", name: g.name, purpose: "Circle share purchase", description: `${shares} ${shares === 1 ? "share" : "shares"} at ${ugx(g.rules.sharePrice)} each · Cycle ${g.cycle}`, amount: shares * g.rules.sharePrice, onConfirm: () => send({ type: "buy-shares", shares }) });
  useRegisterNavPrimaryAction(canBuy ? {
    tone: "gold", label: "Buy shares", detail: ugx(shares * g.rules.sharePrice), icon: Coins,
    onClick: buy,
  } : admin ? { tone: "gold", label: "Member view", icon: UsersRound, onClick: () => { setRole("member"); setPreview(false); } }
    : { tone: "gold", label: g.pendingShares ? "Shares pending" : "Cycle closed", icon: Coins, disabled: true, onClick: () => {} }, 1);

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

      {canBuy && (
        <section className={card} aria-label="Buy shares">
          <h3 className="clr-h3">Shares this meeting</h3>
          <div className="clr-amounts" role="group" aria-label="Shares to buy this meeting">
            {[1, 2, 3].map(n => <button type="button" key={n} aria-pressed={n === shares} onClick={() => setShares(n)}>{n} {n === 1 ? "share" : "shares"}</button>)}
          </div>
        </section>
      )}

      <section className={card} aria-label="Members and invitations">
        <div className="flex items-center justify-between gap-3"><h3 className="clr-h3">Members</h3><AvatarStack people={g.members.map(name => MEMBER_FACES[name] ?? name)} count={g.members.length} size="sm" /></div>
        <ul className="clr-member-list">
          {g.members.map(name => <li key={name}>
            <span className="clr-member"><AvatarStack people={[MEMBER_FACES[name] ?? name]} size="sm" /><span>{name}</span><small>{g.admins.includes(name) ? "Admin" : "Member"}</small></span>
            {admin && !g.admins.includes(name) && <button className={secondary} type="button" onClick={() => send({ type: "appoint-admin", name })}>Make admin</button>}
          </li>)}
        </ul>
        <div className="flex flex-wrap gap-2">
          {PRACTICE_FRIENDS.filter(name => !g.invites.includes(name) && !g.members.includes(name)).map(name =>
            <button key={name} type="button" className={secondary} onClick={() => send({ type: "invite", name })}>Practice invite: {name}</button>
          )}
        </div>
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
        {!admin && active && (!loan || loan.state === "settled") && <button type="button" disabled={loanAmount > loanLimit(g)} className={secondary} onClick={() => send({ type: "request-loan", amount: loanAmount })}>Request {ugx(loanAmount)}</button>}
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
