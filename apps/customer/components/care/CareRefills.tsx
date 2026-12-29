"use client";

import { CalendarDays, ChevronRight, HandCoins, Pill, ShoppingBag, Stethoscope, Store } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { CareDependant } from "@peebee/shared";
import { CcSegmented, cx } from "../clarion/circles/controls";
import { api, errorMessage } from "../../lib/api";
import { dayLabel, medsFromPrescriptions, ugx, type CareMed } from "../../lib/care-ui";
import { careHref, careSandbox, CareDock, CareEmpty, CareLoading, CareStatus, CareTag, CareTitle } from "./CareUi";
import { AskToPaySheet } from "./CarePay";

const soon = (iso: string | null) => !!iso && (new Date(iso + "T00:00:00").getTime() - Date.now()) / 86400000 <= 7;

export function CareRefills() {
  const router = useRouter();
  const [meds, setMeds] = useState<CareMed[] | null>(null);
  const [deps, setDeps] = useState<CareDependant[]>([]);
  const [who, setWho] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [asking, setAsking] = useState<CareMed | null>(null);
  useEffect(() => {
    void Promise.allSettled([api.careMyPrescriptions(careSandbox()), api.careDependants()]).then(([p, d]) => {
      if (p.status === "fulfilled") setMeds(medsFromPrescriptions(p.value.prescriptions)); else { setMeds([]); setError(errorMessage(p.reason)); }
      setDeps(d.status === "fulfilled" ? d.value.dependants : []);
    });
  }, []);
  const tabs = useMemo(() => [{ value: "", label: "Me" }, ...deps.filter((d) => meds?.some((m) => m.who === d.id)).map((d) => ({ value: d.id, label: d.full_name.split(" ")[0] }))], [deps, meds]);
  const list = (meds ?? []).filter((m) => m.who === who);
  const chosen = list.find((m) => m.key === selected) ?? null;
  return <div className="care">
    <CareTitle title="Refills" />
    {tabs.length > 1 && <CcSegmented value={who} onChange={(v) => { setWho(v); setSelected(null); }} label="Whose refills" options={tabs} />}
    {error && <CareStatus tone="error">{error}</CareStatus>}
    {!meds ? <CareLoading /> : list.length === 0 ? <CareEmpty icon={Pill} title="No refills yet" /> : <div className="care-list">{list.map((m) => {
      const on = m.key === selected;
      return <div key={m.key} className={cx("care-card care-pick", on && "on")}>
        <button type="button" aria-pressed={on} className="care-up" style={{ border: 0, background: "none", padding: 0, width: "100%", textAlign: "left" }} onClick={() => setSelected(on ? null : m.key)}>
          <span className="care-av" style={{ borderRadius: 14 }}><Pill size={22} aria-hidden /></span>
          <span className="care-tx">
            <b style={{ fontSize: 16, display: "flex", gap: 8, alignItems: "center" }}>{m.name}{soon(m.next) && <CareTag tone="gold">Soon</CareTag>}</b>
            {m.dose && <span className="care-line"><span>{m.dose}</span></span>}
            <span className="care-line">{m.left != null && <span style={{ fontWeight: 700, color: "var(--cc-ink)" }}>{m.left} left{m.total != null ? " of " + m.total : ""}</span>}{m.next && <><CalendarDays size={14} aria-hidden /><span>{dayLabel(m.next, true)}</span></>}</span>
            {m.pharmacy && <span className="care-line"><Store size={14} aria-hidden /><span>{m.pharmacy}</span></span>}
          </span>
          {m.price > 0 && <span className="care-amt">{ugx(m.price)}<small>UGX</small></span>}
        </button>
        {on && m.price > 0 && <button type="button" className="care-link" style={{ marginTop: 8 }} onClick={() => setAsking(m)}><span className="ci"><HandCoins size={20} aria-hidden /></span><span>Ask someone to pay</span><ChevronRight size={20} aria-hidden /></button>}
      </div>;
    })}</div>}
    <button type="button" className="care-link" onClick={() => router.push(careHref("/care/doctors"))}><span className="ci"><Stethoscope size={20} aria-hidden /></span><span>Need more refills?<small>Book a review</small></span><ChevronRight size={20} aria-hidden /></button>
    {chosen && !asking && <CareDock label="Order now" sublabel={chosen.name.split(" ")[0] + (chosen.price ? " · UGX " + ugx(chosen.price) : "")} icon={ShoppingBag} back={() => setSelected(null)} onClick={() => router.push(careHref("/pharmacy?q=" + encodeURIComponent(chosen.name)))} />}
    {asking && <AskToPaySheet mode="care_prescription" title={asking.name} amount={asking.price} facility={asking.pharmacy || "Pharmacy"} entityType="care_prescription" entityId={asking.rxId} icon={Pill} close={() => setAsking(null)} />}
  </div>;
}
