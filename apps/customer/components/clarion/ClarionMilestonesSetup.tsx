"use client";

import { CLARION_PERCENT_PRESETS, clarionMilestoneCards, type ClarionGoalUnit, type ClarionMilestoneMode, type ClarionMilestones } from "@peebee/shared";
import { Coins, Layers, Percent, Plus, Trophy, X } from "lucide-react";
import { useState } from "react";
import { MilestoneAchievementCard } from "./ClarionUpdates";
import "./clarion-updates.css";

const MODES: Array<{ id: ClarionMilestoneMode; label: string; icon: typeof Percent }> = [
  { id: "percent", label: "Percentage", icon: Percent },
  { id: "amount", label: "Whole amount", icon: Coins },
  { id: "both", label: "Both", icon: Layers },
];

const fmt = (n: number, unit: ClarionGoalUnit) => (unit.kind === "money" ? "UGX " : "") + Math.round(n).toLocaleString("en-UG");

/** Creator milestones: percentages, whole amounts (or counts), or both, with a live achievement card preview. */
export function ClarionMilestonesSetup({ value, onChange, goal, unit = { kind: "money" } }: {
  value: ClarionMilestones; onChange: (next: ClarionMilestones) => void; goal: number; unit?: ClarionGoalUnit;
}) {
  const [draft, setDraft] = useState("");
  const wholeLabel = unit.kind === "money" ? "Whole amount" : unit.noun;
  const setMode = (mode: ClarionMilestoneMode) => onChange({ ...value, mode });
  const togglePct = (p: number) => onChange({ ...value, percents: value.percents.includes(p) ? value.percents.filter(x => x !== p) : [...value.percents, p].sort((a, b) => a - b) });
  const amount = Math.round(Number(draft.replace(/[^\d]/g, "")));
  const canAdd = amount > 0 && (!goal || amount <= goal) && !value.amounts.includes(amount) && value.amounts.length < 8;
  const add = () => { if (!canAdd) return; onChange({ ...value, amounts: [...value.amounts, amount].sort((a, b) => a - b) }); setDraft(""); };

  const showPct = value.mode !== "amount";
  const showAmt = value.mode !== "percent";
  const effective: ClarionMilestones = { mode: value.mode, percents: showPct ? value.percents : [], amounts: showAmt ? value.amounts : [] };
  const sampleGoal = goal > 0 ? goal : unit.kind === "money" ? 1_500_000 : 150;
  const cards = clarionMilestoneCards(effective, 0, sampleGoal, unit);
  const preview = cards.find(c => c.percent === 50) ?? cards[Math.floor((cards.length - 1) / 2)];

  return (
    <div className="clr-panel cms" aria-label="Milestones">
      <p className="clr-label-text"><Trophy size={18} aria-hidden /> Milestones</p>
      <div className="cms-seg" role="radiogroup" aria-label="Milestone type">
        {MODES.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" role="radio" aria-checked={value.mode === id} onClick={() => setMode(id)}><Icon aria-hidden />{id === "amount" ? wholeLabel : label}</button>
        ))}
      </div>
      {showPct && <>
        <div className="cms-div" />
        <p className="cms-sub">Percentage<small>{value.percents.length} selected</small></p>
        <div className="cms-pct" role="group" aria-label="Percentage milestones">
          {CLARION_PERCENT_PRESETS.map(p => <button key={p} type="button" aria-pressed={value.percents.includes(p)} onClick={() => togglePct(p)}>{p}%</button>)}
        </div>
      </>}
      {showAmt && <>
        <div className="cms-div" />
        <p className="cms-sub">{wholeLabel}<small>{value.amounts.length} added</small></p>
        {value.amounts.length > 0 && (
          <div className="cms-chips">
            {value.amounts.map(a => <span key={a} className="cms-chip">{fmt(a, unit)}<button type="button" aria-label={"Remove " + fmt(a, unit)} onClick={() => onChange({ ...value, amounts: value.amounts.filter(x => x !== a) })}><X aria-hidden /></button></span>)}
          </div>
        )}
        <div className="cms-add">
          <label>{unit.kind === "money" && <em>UGX</em>}<input inputMode="numeric" value={draft} placeholder={unit.kind === "money" ? "Amount" : "Number of " + unit.noun.toLowerCase()} aria-label={unit.kind === "money" ? "Milestone amount in UGX" : "Milestone count"}
            onChange={e => setDraft(e.target.value.replace(/[^\d,]/g, ""))} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); add(); } }} /></label>
          <button type="button" aria-label="Add milestone" disabled={!canAdd} onClick={add}><Plus aria-hidden /></button>
        </div>
      </>}
      {preview && <>
        <div className="cms-div" />
        <p className="cms-sub">Preview</p>
        <MilestoneAchievementCard label={preview.label} detail={preview.detail} percent={preview.percent} large />
      </>}
    </div>
  );
}
