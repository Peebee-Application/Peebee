"use client";

import { CalendarDays, Check, HandCoins, Plus, Stethoscope, UserPlus } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { CareAppointment, CareDependant, CareFamilyAccount, CareReminderSchedule } from "@peebee/shared";
import { cx } from "../clarion/circles/controls";
import { api, errorMessage } from "../../lib/api";
import { ageLabel, isUpcoming, isoDate, relationLabel } from "../../lib/care-ui";
import { careHref, CareAvatar, CareDock, CareEmpty, CareLoading, CareOption, CareRoundButton, CareSheet, CareStatus, CareTag, CareTitle, CareToggleCard } from "./CareUi";

export function CareFamily() {
  const router = useRouter();
  const params = useSearchParams();
  const [deps, setDeps] = useState<CareDependant[] | null>(null);
  const [visits, setVisits] = useState<CareAppointment[]>([]);
  const [reminders, setReminders] = useState<CareReminderSchedule[]>([]);
  const [funds, setFunds] = useState<CareFamilyAccount[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState(params.get("add") === "1");
  const load = useCallback(async () => {
    const [d, a, r, f] = await Promise.allSettled([api.careDependants(), api.careMyAppointments(), api.careReminders(), api.careFamilyAccounts()]);
    if (d.status === "fulfilled") setDeps(d.value.dependants); else { setDeps([]); setError(errorMessage(d.reason)); }
    setVisits(a.status === "fulfilled" ? a.value.appointments : []);
    setReminders(r.status === "fulfilled" ? r.value.reminders : []);
    setFunds(f.status === "fulfilled" ? f.value.accounts : []);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- load once on mount; state is set when the request returns
  useEffect(() => { void load(); }, [load]);
  const today = isoDate(new Date());
  const people = [{ id: "", name: "Me", sub: "Me" }, ...(deps ?? []).map((d) => ({ id: d.id, name: d.full_name, sub: [relationLabel(d), ageLabel(d.date_of_birth)].filter(Boolean).join(" · ") }))];
  const chosen = selected == null ? null : people.find((p) => p.id === selected) ?? null;
  return <div className="care">
    <CareTitle title="Family"><CareRoundButton icon={Plus} label="Add family" onClick={() => setAdding(true)} /></CareTitle>
    {error && <CareStatus tone="error">{error}</CareStatus>}
    {!deps ? <CareLoading /> : <div className="care-list">{people.map((p) => {
      const v = visits.filter((a) => (p.id ? a.dependant_id === p.id : !a.dependant_id) && isUpcoming(a, today)).length;
      const first = p.name.split(" ")[0].toLowerCase();
      const rem = p.id ? reminders.filter((r) => r.status !== "completed" && r.status !== "dismissed" && r.title.toLowerCase().startsWith(first + " ")) : [];
      const dueSoon = rem.filter((r) => (new Date(r.due_date + "T00:00:00").getTime() - Date.now()) / 86400000 <= 14).length;
      const fund = p.id ? funds.find((f) => f.beneficiary_label.toLowerCase().includes(first)) : undefined;
      const on = selected === p.id;
      return <div key={p.id || "me"} className={cx("care-card care-pick care-up", on && "on")}>
        <button type="button" aria-pressed={on} className="care-up" style={{ border: 0, background: "none", padding: 0, flex: 1, textAlign: "left", minWidth: 0 }} onClick={() => setSelected(on ? null : p.id)}>
          <CareAvatar name={p.name === "Me" ? "Me" : p.name} size="lg" />
          <span className="care-tx"><b style={{ fontSize: 17 }}>{p.name}</b><span className="care-line"><span>{p.sub === "Me" ? "You" : p.sub}</span></span>
            <span className="care-tags">{dueSoon > 0 && <CareTag tone="gold">{dueSoon} due</CareTag>}{v > 0 && <CareTag>{v} visit{v === 1 ? "" : "s"}</CareTag>}{!dueSoon && rem.length > 0 && <CareTag>{rem.length} reminder{rem.length === 1 ? "" : "s"}</CareTag>}</span>
          </span>
        </button>
        {fund && <button type="button" className="care-chip" onClick={() => router.push(careHref("/care/fund?id=" + encodeURIComponent(fund.id)))}><HandCoins size={16} aria-hidden />Fund</button>}
      </div>;
    })}</div>}
    {deps && deps.length === 0 && <CareEmpty icon={UserPlus} title="Add your family" />}
    {chosen && !adding && <CareDock label="Book a visit" sublabel={"for " + (chosen.id ? chosen.name.split(" ")[0] : "me")} icon={Stethoscope} back={() => setSelected(null)} onClick={() => router.push(careHref("/care/doctors" + (chosen.id ? "?for=" + encodeURIComponent(chosen.id) : "")))} />}
    {adding && <AddFamilySheet close={() => setAdding(false)} saved={() => { setAdding(false); void load(); }} />}
  </div>;
}

function AddFamilySheet({ close, saved }: { close: () => void; saved: () => void }) {
  const [name, setName] = useState("");
  const [rel, setRel] = useState("child");
  const [dob, setDob] = useState("");
  const [gender, setGender] = useState<"female" | "male" | "">("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true); setError(null);
    try { await api.careAddDependant({ full_name: name.trim(), relationship: rel, date_of_birth: dob || undefined, gender: gender || undefined, consent_confirmed: consent }); saved(); }
    catch (e) { setError(errorMessage(e)); setBusy(false); }
  };
  return <CareSheet title="Add family" close={close} icon={UserPlus}>
    <label className="care-field"><input aria-label="Name" placeholder="Full name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
    <p className="care-sec">They are my</p>
    <div className="care-grid" role="radiogroup" aria-label="They are my">{[["child", "Child"], ["parent", "Parent"], ["partner", "Partner"], ["other", "Other"]].map(([v, l]) => <CareOption key={v} on={rel === v} onClick={() => setRel(v)} label={l} />)}</div>
    <label className="care-field"><CalendarDays size={18} aria-hidden /><span style={{ color: "var(--cc-mute)", fontWeight: 600 }}>Born</span><input type="date" aria-label="Born" value={dob} max={isoDate(new Date())} onChange={(e) => setDob(e.target.value)} style={{ textAlign: "right" }} /></label>
    <div className="care-grid" role="radiogroup" aria-label="Sex">{([["female", "Girl"], ["male", "Boy"]] as const).map(([v, l]) => <CareOption key={v} on={gender === v} onClick={() => setGender(v)} label={rel === "child" ? l : v === "female" ? "Woman" : "Man"} />)}</div>
    <CareToggleCard on={consent} onClick={() => setConsent((x) => !x)} icon={Check} label={rel === "child" ? "I'm their parent or guardian" : "They agreed to this"} />
    {error && <CareStatus tone="error">{error}</CareStatus>}
    <CareDock label="Save" icon={Check} disabled={!name.trim() || !consent} busy={busy} onClick={save} />
  </CareSheet>;
}
