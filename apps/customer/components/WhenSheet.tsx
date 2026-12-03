"use client";

import { CircleCheck, Sun, Sunrise, Sunset, Zap } from "lucide-react";
import { createElement, useState } from "react";
import { clusterOfHour, dayKey, hourlySlots, slotOpen, type CleanSlot, type TimeCluster } from "../lib/clean-home";
import { BottomDrawer } from "./BottomDrawer";

const CLUSTERS: { id: TimeCluster; label: string; icon: typeof Sunrise }[] = [
  { id: "morning", label: "Morning", icon: Sunrise },
  { id: "afternoon", label: "Afternoon", icon: Sun },
  { id: "evening", label: "Evening", icon: Sunset },
];

/**
 * The When sheet from laundry pickup: Now, a day row, then Morning / Afternoon / Evening tiles.
 * A cluster opens a second sheet of hourly slots. Same classes and drawers as the laundry sheet.
 */
export function WhenSheet({
  open,
  onClose,
  days,
  minLeadMinutes,
  nowSub,
  nowOpen = true,
  chosen,
  onNow,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  days: Date[];
  minLeadMinutes: number;
  nowSub: string;
  nowOpen?: boolean;
  /** The slot that is currently chosen, or null for Now. */
  chosen: CleanSlot | null;
  onNow: () => void;
  onPick: (slot: CleanSlot) => void;
}) {
  const [day, setDay] = useState(() => (chosen ? chosen.id.slice(0, 10) : dayKey(days[0])));
  const [cluster, setCluster] = useState<TimeCluster | null>(null);
  const now = new Date();
  const slots = hourlySlots(day);
  const inCluster = (id: TimeCluster) => slots.filter((s) => clusterOfHour(s.hour) === id);
  const clusterHasRoom = (id: TimeCluster) => inCluster(id).some((s) => slotOpen(s, now, minLeadMinutes));
  const close = () => { setCluster(null); onClose(); };

  return (
    <>
      <BottomDrawer isOpen={open} onClose={close} title="When">
        <div id="ride-when" className="space-y-5">
          <button
            type="button"
            className="flex w-full items-center gap-3 rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3 text-left shadow-[var(--shadow-card)] disabled:opacity-40"
            style={{ minHeight: 80 }}
            disabled={!nowOpen}
            aria-pressed={!chosen}
            onClick={() => { onNow(); close(); }}
          >
            <span className="ph-icon-chip"><Zap size={22} strokeWidth={1.75} aria-hidden /></span>
            <span className="min-w-0 flex-1">
              <strong className="block text-[17px] font-bold text-ink">Now</strong>
              <small className="text-ink-500">{nowSub}</small>
            </span>
          </button>
          <section aria-labelledby="cl-day">
            <div className="ph-section-heading"><h2 id="cl-day">Day</h2><span className="text-[17px] font-semibold text-ink-500">{days[0].toLocaleDateString("en-UG", { month: "long" })}</span></div>
            <div className="lp-days">
              {days.map((d) => {
                const k = dayKey(d);
                return (
                  <button
                    key={k}
                    type="button"
                    className="lp-day"
                    aria-pressed={day === k}
                    aria-label={d.toLocaleDateString("en-UG", { weekday: "long", day: "numeric", month: "long" })}
                    onClick={() => setDay(k)}
                  >
                    <span>{d.toLocaleDateString("en-UG", { weekday: "short" })}</span><b>{d.getDate()}</b>
                  </button>
                );
              })}
            </div>
          </section>
          <section aria-labelledby="cl-time">
            <div className="ph-section-heading"><h2 id="cl-time">Time</h2></div>
            <div className="lp-tiles">
              {CLUSTERS.map((c, i) => {
                const last = i === CLUSTERS.length - 1 && CLUSTERS.length % 2 === 1;
                const on = !!chosen && chosen.id.slice(0, 10) === day && clusterOfHour(chosen.hour) === c.id;
                return (
                  <div key={c.id} className={last ? "lp-full" : undefined}>
                    <button
                      type="button"
                      className={`lp-tile is-stack w-full ${on ? "is-on" : ""}`}
                      aria-pressed={on}
                      disabled={!clusterHasRoom(c.id)}
                      onClick={() => setCluster(c.id)}
                    >
                      <span className="ph-icon-chip">{createElement(c.icon, { size: 24, strokeWidth: 1.75, "aria-hidden": true })}</span>
                      <span className="lp-grow">{c.label}</span>
                      {on ? <CircleCheck className="lp-tile-check" size={22} strokeWidth={2.4} aria-hidden /> : null}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </BottomDrawer>
      <BottomDrawer
        isOpen={open && !!cluster}
        onClose={() => setCluster(null)}
        title={CLUSTERS.find((c) => c.id === cluster)?.label ?? "Time"}
        overlayClassName="z-[60]"
      >
        <div className="lp-tiles">
          {(cluster ? inCluster(cluster) : []).map((s) => (
            <button
              key={s.id}
              type="button"
              className="lp-slot"
              aria-pressed={chosen?.id === s.id}
              disabled={!slotOpen(s, now, minLeadMinutes)}
              onClick={() => { onPick(s); close(); }}
            >
              {s.label}
            </button>
          ))}
        </div>
      </BottomDrawer>
    </>
  );
}
