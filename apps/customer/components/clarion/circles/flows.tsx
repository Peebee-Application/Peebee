"use client";

import { Bell, BellRing, CalendarDays, Check, Clock, Eye, Gavel, Globe, Mic, Plus, ShieldCheck, UserPlus, UsersRound, Wallet, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../../lib/nav-primary-action";
import {
  CcAvatar, CcChoices, CcDateTime, CcNumberField, CcSegmented, CcSelect, CcSlider, CcStepper, CcTextField, CcToggle,
  DAY_PARTS, cx, type DayPart,
} from "./controls";
import { Bar, Heading, KeyValues, List, Pill, plural, ugx, type Face, type Row } from "./screens";

/* ---------------- create wizard (shared by practice and live) ---------------- */

export const WEEKDAYS = ["Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays", "Sundays"];
export type NewCircle = {
  name: string; cover: string; meetDay: number; part: DayPart;
  sharePrice: number; months: number; loanMultiple: number; interest: number;
  lateFine: boolean; lateFineAmount: number; officersApprove: boolean; membersInvite: boolean; comments: "members" | "anyone";
};
export const NEW_CIRCLE_DEFAULTS: Omit<NewCircle, "name" | "cover"> = {
  meetDay: 5, part: "afternoon", sharePrice: 10_000, months: 9, loanMultiple: 2, interest: 10,
  lateFine: true, lateFineAmount: 2_000, officersApprove: true, membersInvite: false, comments: "members",
};
export const cadenceLabel = (c: Pick<NewCircle, "meetDay" | "part">) => "Weekly · " + WEEKDAYS[c.meetDay] + " · " + DAY_PARTS[c.part].label;

function Steps({ n }: { n: number }) {
  return <div className="cc-steps" aria-hidden>{[1, 2, 3, 4].map((k) => <i key={k} className={cx(k <= n && "on")} />)}</div>;
}

export function CreateCircleWizard({ covers, busy, onCancel, onCreate }: { covers: string[]; busy?: boolean; onCancel: () => void; onCreate: (circle: NewCircle) => void }) {
  const [step, setStep] = useState(1);
  const [v, setV] = useState<NewCircle>({ name: "", cover: covers[0] ?? "", ...NEW_CIRCLE_DEFAULTS });
  const [otherPrice, setOtherPrice] = useState(false);
  const set = <K extends keyof NewCircle>(key: K, value: NewCircle[K]) => setV((prev) => ({ ...prev, [key]: value }));
  const nameOk = v.name.trim().length >= 3;
  const priceOk = Number.isSafeInteger(v.sharePrice) && v.sharePrice >= 500 && v.sharePrice <= 1_000_000;
  const canNext = step === 1 ? nameOk : step === 2 ? priceOk : true;
  useRegisterNavBack(true, () => (step > 1 ? setStep(step - 1) : onCancel()), 3);
  useRegisterNavPrimaryAction({
    tone: "gold", label: step < 4 ? "Next" : "Create circle", icon: step < 4 ? undefined : Plus,
    disabled: !canNext || busy, busy,
    onClick: () => { if (!canNext) return; if (step < 4) { setStep(step + 1); window.scrollTo({ top: 0 }); } else onCreate({ ...v, name: v.name.trim() }); },
  }, 3);
  const titles = ["New circle", "Money rules", "Circle rules", "Review"];
  return (
    <div className="cc-col">
      <div className="cc-row"><div className="cc-sp"><h1 className="cc-h1">{titles[step - 1]}</h1></div><Pill tone="gold">Step {step} of 4</Pill></div>
      <Steps n={step} />
      {step === 1 && <>
        <div className="cc-fieldwrap">
          <span className="cc-label">Cover photo</span>
          <div className="cc-bleed" role="radiogroup" aria-label="Cover photo">
            {covers.map((cover) => (
              <button key={cover} type="button" role="radio" aria-checked={v.cover === cover} onClick={() => set("cover", cover)}
                style={{ flex: "none", padding: 0, border: 0, borderRadius: 18, outline: v.cover === cover ? "3px solid var(--cc-gold)" : "none", outlineOffset: 2, margin: 3 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={cover} alt="" style={{ display: "block", width: 118, height: 84, borderRadius: 18, objectFit: "cover" }} />
              </button>
            ))}
          </div>
        </div>
        <CcTextField label="Circle name" value={v.name} onChange={(name) => set("name", name)} placeholder="Katabi Neighbours Circle" maxLength={80} required />
        <CcChoices label="Meeting day" columns={7} value={String(v.meetDay)} onChange={(d) => set("meetDay", Number(d))}
          options={["M", "T", "W", "T", "F", "S", "S"].map((d, i) => ({ value: String(i), label: <span aria-label={WEEKDAYS[i]}>{d}</span> }))} />
        <CcChoices label="Meeting time" columns={3} value={v.part} onChange={(part) => set("part", part)}
          options={(Object.keys(DAY_PARTS) as DayPart[]).map((p) => ({ value: p, label: DAY_PARTS[p].label, icon: DAY_PARTS[p].icon }))} />
      </>}
      {step === 2 && <>
        <CcChoices label="Share price" columns={2} value={otherPrice ? "other" : String(v.sharePrice)}
          onChange={(p) => { if (p === "other") { setOtherPrice(true); } else { setOtherPrice(false); set("sharePrice", Number(p)); } }}
          options={[...[2_000, 5_000, 10_000, 20_000].map((p) => ({ value: String(p), label: ugx(p) })), { value: "other", label: "Other amount", full: true }]} />
        {otherPrice && <CcNumberField label="Share price (UGX)" value={String(v.sharePrice)} min={500} max={1_000_000} step={500} onChange={(p) => set("sharePrice", Math.round(Number(p) || 0))} />}
        <div className="cc-fieldwrap">
          <div className="cc-row" style={{ marginBottom: 10 }}><span className="cc-label cc-sp" style={{ margin: 0 }}>Cycle length</span><b style={{ fontSize: 17 }}>{plural(v.months, "month")}</b></div>
          <CcSlider label="Cycle length in months" value={v.months} min={6} max={12} onChange={(m) => set("months", m)} format={(m) => plural(m, "month")} />
        </div>
        <div className="cc-fieldwrap">
          <span className="cc-label">Loan limit</span>
          <CcSegmented label="Loan limit" value={String(v.loanMultiple)} onChange={(m) => set("loanMultiple", Number(m))} options={[1, 2, 3].map((m) => ({ value: String(m), label: m + "× savings" }))} />
        </div>
      </>}
      {step === 3 && <>
        <CcChoices label="Loan interest" columns={4} value={String(v.interest)} onChange={(i) => set("interest", Number(i))} options={[0, 5, 10, 15].map((i) => ({ value: String(i), label: i + "%" }))} />
        <ul className="cc-list cc-card">
          <li><CcToggle icon={Gavel} label="Late fine" sub={ugx(v.lateFineAmount) + " per meeting"} checked={v.lateFine} onChange={(on) => set("lateFine", on)} /></li>
          <li><CcToggle icon={ShieldCheck} label="2 officers approve loans" checked={v.officersApprove} onChange={(on) => set("officersApprove", on)} /></li>
          <li><CcToggle icon={UserPlus} label="Members can invite" checked={v.membersInvite} onChange={(on) => set("membersInvite", on)} /></li>
        </ul>
        <CcChoices label="Who can comment?" columns={2} value={v.comments} onChange={(c) => set("comments", c)} options={[
          { value: "members", label: "Members", icon: UsersRound }, { value: "anyone", label: "Anyone", icon: Globe },
        ]} />
      </>}
      {step === 4 && <>
        <div className="cc-cover" style={{ height: 150 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {v.cover && <img src={v.cover} alt="" />}
          <div className="bl"><h3>{v.name.trim() || "New circle"}</h3><p>{WEEKDAYS[v.meetDay]} · {DAY_PARTS[v.part].label}</p></div>
        </div>
        <KeyValues rows={[
          ["Share price", ugx(v.sharePrice)], ["Cycle", plural(v.months, "month")], ["Loan limit", v.loanMultiple + "× savings"],
          ["Interest", v.interest + "%"], ["Late fine", v.lateFine ? ugx(v.lateFineAmount) : "Off"], ["Loan approvals", v.officersApprove ? "2 officers" : "1 officer"],
          ["Comments", v.comments === "members" ? "Members" : "Anyone"],
        ]} />
      </>}
    </div>
  );
}

/* ---------------- schedule meeting ---------------- */

export type HostOption = Face & { id: string; role: string };
export type ScheduleInput = { title: string; at: Date; hostId: string; autoStart: boolean; remind: boolean; agenda: string[] };

export function nextWeekday(day: number, hour: number, from = new Date()) {
  // day: 0 = Monday … 6 = Sunday
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate(), hour, 0, 0, 0);
  const delta = (day - ((d.getDay() + 6) % 7) + 7) % 7 || 7;
  d.setDate(d.getDate() + delta);
  return d;
}

export function ScheduleMeetingScreen({ hosts, meId, usualDay, busy, error, onSubmit }: {
  hosts: HostOption[]; meId: string; usualDay?: number; busy?: boolean; error?: string | null; onSubmit: (input: ScheduleInput) => void;
}) {
  const [title, setTitle] = useState(usualDay !== undefined ? WEEKDAYS[usualDay].replace(/s$/, "") + " meeting" : "Circle meeting");
  const [at, setAt] = useState<Date>(() => nextWeekday(usualDay ?? 5, 16));
  const [hostId, setHostId] = useState(meId);
  const [autoStart, setAutoStart] = useState(true);
  const [remind, setRemind] = useState(true);
  const [agenda, setAgenda] = useState("Welcome & attendance\nShares & loans\nNext steps");
  const now = new Date();
  const valid = title.trim().length > 0 && at.getTime() > now.getTime();
  useRegisterNavPrimaryAction({
    tone: "gold", label: "Schedule", icon: CalendarDays, disabled: !valid || busy, busy,
    onClick: () => { if (valid) onSubmit({ title: title.trim(), at, hostId, autoStart, remind, agenda: agenda.split("\n").map((l) => l.trim()).filter(Boolean) }); },
  }, 3);
  return (
    <div className="cc-col">
      <Heading title="Schedule meeting" />
      {error && <div className="cc-err" role="alert">{error}</div>}
      <CcTextField label="Title" value={title} onChange={setTitle} maxLength={140} required />
      <CcDateTime value={at} onChange={setAt} min={now} marked={usualDay === undefined ? undefined : (d) => (d.getDay() + 6) % 7 === usualDay} />
      <CcSelect label="Host" sheetTitle="Choose host" value={hostId} onChange={setHostId}
        options={hosts.map((h) => ({ value: h.id, label: h.id === meId ? h.name + " (you)" : h.name, sub: h.role, avatar: h.face ?? null }))} />
      <ul className="cc-list cc-card">
        <li><CcToggle icon={BellRing} label="Remind members" sub="1 day and 1 hour before" checked={remind} onChange={setRemind} /></li>
        <li><CcToggle icon={Mic} label="Open room on time" sub="Mics start muted" checked={autoStart} onChange={setAutoStart} /></li>
      </ul>
      <CcTextField label="Agenda (one per line)" value={agenda} onChange={setAgenda} multiline maxLength={2000} />
    </div>
  );
}

/* ---------------- fines ---------------- */

export type FineRow = { id: string; who: Face; reason: string; amount: number; paid: boolean; onClick?: () => void };
export type FineFilter = "all" | "unpaid" | "paid" | "rules";
export function FinesBody({ rows, filter, setFilter, rules }: { rows: FineRow[]; filter: FineFilter; setFilter: (f: FineFilter) => void; rules: Array<{ label: string; amount: number }> }) {
  const total = rows.reduce((s, r) => s + r.amount, 0);
  const paid = rows.filter((r) => r.paid).length;
  const shown = filter === "unpaid" ? rows.filter((r) => !r.paid) : filter === "paid" ? rows.filter((r) => r.paid) : rows;
  return (
    <>
      <section className="cc-char">
        <div className="cc-row">
          <div className="cc-sp"><p className="cc-k">Fines this cycle</p><p className="cc-big">{ugx(total)}</p><span className="cc-sm">{paid} paid · {rows.length - paid} unpaid</span></div>
          <span className="cc-ico" aria-hidden><Gavel size={24} /></span>
        </div>
      </section>
      <div className="cc-bleed" role="tablist" aria-label="Show fines">
        {(["all", "unpaid", "paid", "rules"] as FineFilter[]).map((f) => (
          <button key={f} type="button" role="tab" aria-selected={filter === f} className={cx("cc-chip", filter === f && "on")} onClick={() => setFilter(f)}>{f[0].toUpperCase() + f.slice(1)}</button>
        ))}
      </div>
      {filter === "rules"
        ? <KeyValues rows={rules.map((r) => [r.label, ugx(r.amount)] as [string, string])} />
        : shown.length === 0
          ? <div className="cc-card cc-empty"><span className="cc-ico" aria-hidden><Check size={30} /></span><div className="cc-t">No fines here</div></div>
          : <List label="Fines" rows={shown.map((r): Row => ({
              id: r.id, left: <CcAvatar src={r.who.face} name={r.who.name} />, title: r.who.name + " · " + r.reason, onClick: r.onClick,
              sub: <Pill tone={r.paid ? "green" : "red"}>{r.paid ? "Paid" : "Unpaid"}</Pill>, amount: ugx(r.amount),
            }))} />}
    </>
  );
}

export type FineReason = { id: string; label: string; amount: number | null };
export function RecordFineBody({ members, member, setMember, reasons, reason, setReason, amount, setAmount }: {
  members: Array<Face & { id: string }>; member: string; setMember: (id: string) => void; reasons: FineReason[]; reason: string; setReason: (id: string) => void; amount: number; setAmount: (n: number) => void;
}) {
  const chosen = reasons.find((r) => r.id === reason);
  return (
    <>
      <CcSelect label="Member" sheetTitle="Choose member" value={member} onChange={setMember} options={members.map((m) => ({ value: m.id, label: m.name, avatar: m.face ?? null }))} placeholder="Choose member" />
      <CcChoices label="Reason" columns={2} value={reason} onChange={setReason}
        options={reasons.map((r) => ({ value: r.id, label: r.label, sub: r.amount === null ? "Set amount" : ugx(r.amount) }))} />
      {chosen && chosen.amount === null && <CcNumberField label="Fine amount (UGX)" value={String(amount)} min={500} max={500_000} step={500} onChange={(n) => setAmount(Math.round(Number(n) || 0))} />}
      <KeyValues rows={[["Fine", ugx(amount), true]]} />
    </>
  );
}

/* ---------------- elections ---------------- */

export type Candidate = Face & { id: string; sub: string };
export function ElectionBody<R extends string>({ roles, role, setRole, candidates, choice, setChoice, cast, total, voted }: {
  roles: Array<{ value: R; label: string }>; role: R; setRole: (r: R) => void; candidates: Candidate[]; choice: string; setChoice: (id: string) => void; cast: number; total: number; voted?: boolean;
}) {
  return (
    <>
      {roles.length > 1 && <CcSegmented label="Office" value={role} onChange={setRole} options={roles} />}
      <div className="cc-gap8" role="radiogroup" aria-label="Candidates">
        {candidates.map((c) => (
          <button key={c.id} type="button" role="radio" aria-checked={choice === c.id} disabled={voted} className={cx("cc-choice wide", choice === c.id && "on")} onClick={() => setChoice(c.id)}>
            <CcAvatar src={c.face} name={c.name} size={52} />
            <span className="cc-sp"><span className="cc-t" style={{ display: "block" }}>{c.name}</span><span className="cc-s">{c.sub}</span></span>
          </button>
        ))}
        {candidates.length === 0 && <div className="cc-card cc-empty"><span className="cc-ico" aria-hidden><UsersRound size={30} /></span><div className="cc-t">No candidates yet</div></div>}
      </div>
      <div className="cc-card cc-gap8">
        <div className="cc-row"><span className="cc-t cc-sp">Votes cast</span><span className="cc-amt">{cast} of {total}</span></div>
        <Bar pct={total ? (cast / total) * 100 : 0} />
      </div>
    </>
  );
}

/* ---------------- cash records ---------------- */

export type CashKind = "shares" | "repayment" | "fine";
export function CashBody({ kind, setKind, members, member, setMember, day, setDay, count, setCount, amount, setAmount, sharePrice }: {
  kind: CashKind; setKind: (k: CashKind) => void; members: Array<Face & { id: string }>; member: string; setMember: (id: string) => void;
  day: string; setDay: (d: string) => void; count: number; setCount: (n: number) => void; amount: number; setAmount: (n: number) => void; sharePrice: number;
}) {
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - i); return d; });
  const total = kind === "shares" ? count * sharePrice : amount;
  return (
    <>
      <CcSegmented label="Payment type" value={kind} onChange={setKind} options={[{ value: "shares", label: "Shares" }, { value: "repayment", label: "Loan" }, { value: "fine", label: "Fine" }]} />
      <div className="cc-grid" style={{ gridTemplateColumns: "repeat(2,minmax(0,1fr))" }}>
        <CcSelect label="Member" sheetTitle="Choose member" value={member} onChange={setMember} placeholder="Choose" options={members.map((m) => ({ value: m.id, label: m.name, avatar: m.face ?? null }))} />
        <CcSelect label="Date" sheetTitle="Paid on" value={day} onChange={setDay} icon={CalendarDays}
          options={days.map((d, i) => ({ value: d.toISOString().slice(0, 10), label: i === 0 ? "Today" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }), sub: d.toLocaleDateString("en-GB", { weekday: "long" }) }))} />
      </div>
      <div className="cc-card cc-gap8" style={{ gap: 14 }}>
        {kind === "shares"
          ? <CcStepper label="Shares" value={count} onChange={setCount} min={1} max={1000} unit={count === 1 ? "share" : "shares"} />
          : <CcStepper label="Amount" value={amount} onChange={setAmount} min={500} max={10_000_000} step={500} unit="UGX" />}
        <div className="cc-row" style={{ borderTop: "1px solid var(--cc-line)", paddingTop: 12 }}><span className="cc-t cc-sp">Cash received</span><span className="cc-amt" style={{ fontSize: 20 }}>{ugx(total)}</span></div>
      </div>
    </>
  );
}

/* ---------------- settings ---------------- */

export type CirclePrefs = { meetingReminders: boolean; paymentReminders: boolean; showSavings: boolean; remindBefore: "1h" | "1d" | "2d" };
export const DEFAULT_PREFS: CirclePrefs = { meetingReminders: true, paymentReminders: true, showSavings: false, remindBefore: "1d" };
export function PrefsBody({ prefs, setPrefs }: { prefs: CirclePrefs; setPrefs: (p: CirclePrefs) => void }) {
  const rows: Array<[keyof CirclePrefs, LucideIcon, string, string | undefined]> = [
    ["meetingReminders", Bell, "Meeting reminders", undefined], ["paymentReminders", Wallet, "Payment reminders", undefined], ["showSavings", Eye, "Show my savings", "To members"],
  ];
  return (
    <>
      <ul className="cc-list cc-card">
        {rows.map(([key, icon, label, sub]) => <li key={key}><CcToggle icon={icon} label={label} sub={sub} checked={Boolean(prefs[key])} onChange={(on) => setPrefs({ ...prefs, [key]: on })} /></li>)}
      </ul>
      <CcSelect label="Remind me" sheetTitle="Remind me" icon={Clock} value={prefs.remindBefore} onChange={(r) => setPrefs({ ...prefs, remindBefore: r })}
        options={[{ value: "1h", label: "1 hour before" }, { value: "1d", label: "1 day before" }, { value: "2d", label: "2 days before" }]} />
    </>
  );
}

export function readPrefs(key: string): CirclePrefs {
  try { return { ...DEFAULT_PREFS, ...(JSON.parse(localStorage.getItem(key) ?? "{}") as Partial<CirclePrefs>) }; } catch { return DEFAULT_PREFS; }
}
export function writePrefs(key: string, prefs: CirclePrefs) {
  try { localStorage.setItem(key, JSON.stringify(prefs)); } catch { /* storage full or blocked */ }
}
