"use client";

import { Baby, BellPlus, CalendarCheck, CalendarDays, Check, Languages, Plus, Stethoscope, Syringe } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { CareDependant, CareReminderSchedule } from "@peebee/shared";
import { CcSegmented, CcSelect, cx } from "../clarion/circles/controls";
import { api, errorMessage } from "../../lib/api";
import { localeLabel, useCareLocale } from "../../lib/care-locale";
import { dayLabel, isoDate, splitReminderTitle } from "../../lib/care-ui";
import { CareAvatar, CareDock, CareEmpty, CareLoading, CareOption, CareRoundButton, CareSheet, CareStatus, CareTag, CareTitle, CareToggleCard } from "./CareUi";

type Kind = "unepi_immunization" | "antenatal" | "routine_followup";
const KINDS: Array<{ value: Kind; label: string; icon: typeof Syringe }> = [
  { value: "unepi_immunization", label: "Child vaccines", icon: Syringe },
  { value: "antenatal", label: "Pregnancy", icon: Baby },
  { value: "routine_followup", label: "Follow-up", icon: Stethoscope },
];
const done = (r: CareReminderSchedule) => r.status === "completed" || r.status === "dismissed";
const nice = (s: string) => s.replace(/,\s*/g, " · ");
function due(iso: string) { const d = new Date(iso + "T00:00:00"); return (d.getTime() - Date.now()) / 86400000 > 150 ? d.toLocaleDateString("en-GB", { month: "short", year: "numeric" }) : dayLabel(iso, true); }

export function CareReminders() {
  const [list, setList] = useState<CareReminderSchedule[] | null>(null);
  const [deps, setDeps] = useState<CareDependant[]>([]);
  const [tab, setTab] = useState<"next" | "done">("next");
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const [r, d] = await Promise.allSettled([api.careReminders(), api.careDependants()]);
    if (r.status === "fulfilled") setList(r.value.reminders); else { setList([]); setError(errorMessage(r.reason)); }
    setDeps(d.status === "fulfilled" ? d.value.dependants : []);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- load once on mount; state is set when the request returns
  useEffect(() => { void load(); }, [load]);
  const today = isoDate(new Date());
  const groups = useMemo(() => {
    const out: Array<{ key: string; who: string; kind: Kind; items: CareReminderSchedule[] }> = [];
    for (const r of list ?? []) {
      const { who } = splitReminderTitle(r.title);
      const key = r.schedule_type === "routine_followup" ? r.id : r.schedule_type + ":" + who;
      const g = out.find((x) => x.key === key);
      if (g) g.items.push(r); else out.push({ key, who, kind: r.schedule_type, items: [r] });
    }
    for (const g of out) g.items.sort((a, b) => a.due_date.localeCompare(b.due_date));
    return out.filter((g) => tab === "done" ? g.items.some(done) : g.items.some((r) => !done(r)));
  }, [list, tab]);
  const chosen = list?.find((r) => r.id === selected) ?? null;
  const markDone = async () => {
    if (!chosen) return;
    setBusy(true);
    try { await api.careUpdateReminderStatus(chosen.id, "completed"); setSelected(null); await load(); } catch (e) { setError(errorMessage(e)); }
    setBusy(false);
  };
  return <div className="care">
    <CareTitle title="Reminders"><CareRoundButton icon={Plus} label="New reminder" onClick={() => setAdding(true)} /></CareTitle>
    <CcSegmented value={tab} onChange={(v) => { setTab(v); setSelected(null); }} label="Reminders" options={[{ value: "next", label: "Coming up" }, { value: "done", label: "Done" }]} />
    {error && <CareStatus tone="error">{error}</CareStatus>}
    {!list ? <CareLoading /> : groups.length === 0 ? <CareEmpty icon={CalendarCheck} title={tab === "done" ? "Nothing done yet" : "No reminders yet"} /> : <div className="care-list">{groups.map((g) => {
      if (g.kind === "routine_followup") {
        const r = g.items[0]; const t = splitReminderTitle(r.title); const on = r.id === selected;
        return <button key={g.key} type="button" aria-pressed={on} className={cx("care-card care-pick care-up", on && "on")} onClick={() => !done(r) && setSelected(on ? null : r.id)}>
          <CareAvatar name={t.who || "Me"} /><span className="care-tx"><b style={{ fontSize: 16 }}>{t.what}</b><span className="care-line"><span>{[t.who, dayLabel(r.due_date, true)].filter(Boolean).join(" · ")}</span></span></span>
          {done(r) && <CareTag tone="ok">Done</CareTag>}
        </button>;
      }
      const soon = g.items.some((r) => !done(r) && (new Date(r.due_date + "T00:00:00").getTime() - Date.now()) / 86400000 <= 14);
      return <div key={g.key} className="care-card">
        <div className="care-up" style={{ marginBottom: 8 }}><CareAvatar name={g.who || "Me"} /><span className="care-tx"><b style={{ fontSize: 16 }}>{g.who || "Me"}</b><span className="care-line"><span>{g.kind === "antenatal" ? "Pregnancy · ANC" : "Child vaccines · UNEPI"}</span></span></span>{soon && tab === "next" && <CareTag tone="gold">Due soon</CareTag>}</div>
        <div className="care-rows" style={{ background: "transparent", boxShadow: "none", padding: 0 }}>{g.items.filter((r) => tab === "done" ? done(r) : true).map((r) => { const t = splitReminderTitle(r.title); const on = r.id === selected; return <button key={r.id} type="button" aria-pressed={on} className={cx("care-row care-pick", on && "on")} disabled={done(r)} onClick={() => setSelected(on ? null : r.id)} style={{ width: "100%", textAlign: "left" }}>
          <span className="care-tx"><b>{t.when || dayLabel(r.due_date, true)}</b><span className="care-line"><span>{nice(t.what)}</span></span></span>
          {done(r) ? <CareTag tone="ok">Done</CareTag> : <span className="care-line" style={{ fontWeight: 700, color: r.due_date < today ? "var(--cc-red)" : "var(--cc-ink)" }}>{due(r.due_date)}</span>}
        </button>; })}</div>
      </div>;
    })}</div>}
    {chosen && !adding && <CareDock label="Mark done" sublabel={splitReminderTitle(chosen.title).what.slice(0, 32)} icon={Check} back={() => setSelected(null)} busy={busy} onClick={markDone} />}
    {adding && <AddReminderSheet deps={deps} close={() => setAdding(false)} saved={() => { setAdding(false); void load(); }} />}
  </div>;
}

function AddReminderSheet({ deps, close, saved }: { deps: CareDependant[]; close: () => void; saved: () => void }) {
  const [kind, setKind] = useState<Kind>("unepi_immunization");
  const [who, setWho] = useState(deps.find((d) => d.relationship === "child")?.id ?? deps[0]?.id ?? "");
  const dep = deps.find((d) => d.id === who);
  const [date, setDate] = useState(dep?.date_of_birth ?? isoDate(new Date()));
  const [title, setTitle] = useState("");
  const locale = useCareLocale();
  const target = locale !== "en" ? locale : "lg";
  const [local, setLocal] = useState(locale !== "en");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pickWho = (id: string) => { setWho(id); const d = deps.find((x) => x.id === id); if (d?.date_of_birth && kind === "unepi_immunization") setDate(d.date_of_birth); };
  const save = async () => {
    setBusy(true); setError(null);
    try {
      await api.careCreateReminder({
        schedule_type: kind, dependant_id: who || undefined,
        birth_date: kind === "routine_followup" ? undefined : date,
        due_date: kind === "routine_followup" ? date : undefined,
        title: kind === "routine_followup" ? [dep?.full_name, title.trim()].filter(Boolean).join(" · ") : undefined,
        preferred_language: local ? target : "en",
      });
      saved();
    } catch (e) { setError(errorMessage(e)); setBusy(false); }
  };
  return <CareSheet title="New reminder" close={close} icon={BellPlus}>
    <div className="care-grid c3" role="radiogroup" aria-label="Kind">{KINDS.map((k) => <CareOption key={k.value} col on={kind === k.value} onClick={() => setKind(k.value)} icon={k.icon} label={k.label} />)}</div>
    <CcSelect label="For" value={who} onChange={pickWho} options={[{ value: "", label: "Me" }, ...deps.map((d) => ({ value: d.id, label: d.full_name }))]} />
    {kind === "routine_followup" && <label className="care-field"><input aria-label="What for" placeholder="What for, like Blood pressure review" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} /></label>}
    <label className="care-field"><CalendarDays size={18} aria-hidden /><span style={{ color: "var(--cc-mute)", fontWeight: 600 }}>{kind === "unepi_immunization" ? "Born" : kind === "antenatal" ? "Due date" : "On"}</span><input type="date" aria-label="Date" value={date} onChange={(e) => setDate(e.target.value)} style={{ textAlign: "right" }} /></label>
    <CareToggleCard on={local} onClick={() => setLocal((x) => !x)} icon={Languages} label={"Message me in " + localeLabel(target)} />
    {error && <CareStatus tone="error">{error}</CareStatus>}
    <CareDock label={kind === "routine_followup" ? "Add reminder" : "Add reminders"} icon={BellPlus} disabled={!date || (kind === "routine_followup" && !title.trim())} busy={busy} onClick={save} />
  </CareSheet>;
}
