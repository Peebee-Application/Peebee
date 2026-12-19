"use client";

import { TimePicker } from "@peebee/shared/date-time-picker";
import { Fold } from "../../../components/Fold";
import { ModuleState } from "../../../components/ModuleState";
import { Select } from "../../../components/ui/Select";
import { Switch } from "../../../components/ui/Switch";
import {
  DEFAULT_FIX_TRADES,
  slugId,
  WORK_SETTINGS_EXTRA_DEFAULTS,
  type FixTrade,
  type WorkAdminSettings,
  type WorkMatchingMode,
  type WorkPricingMode,
  type WorkProviderKind,
  type WorkServiceType,
} from "@peebee/shared";
import { useEffect, useState } from "react";
import { ErrorNote, Field, inputCls, label, useWorkPermissions } from "../../../components/work/ui";
import { api, errorMessage } from "../../../lib/api";

type NumKey =
  | "commissionPercent" | "offerWindowMinutes" | "radiusKm" | "maxNotified" | "minLeadMinutes" | "maxAdvanceDays" | "quoteValidHours"
  | "maxQuoteUgx" | "freeCancelMinutes" | "lateCancelFeePercent" | "autoConfirmHours" | "disputeWindowHours" | "jobsPerHour"
  | "maxRematches" | "maxPhotosPerJob" | "maxPhotoKb" | "onsiteRadiusM" | "onsiteMinMinutes" | "onsiteSuspendAfterFlags" | "onsiteWindowDays" | "locationRetentionDays"
  | "fixQuoteWindowMinutes" | "fixMaxQuotes" | "fixFinishCodeAttempts" | "fixFinishCodeLockMinutes" | "fixSelectionDeadlineMinutes"
  | "fixMinQuoteUgx" | "fixNoShowGraceMinutes" | "fixEtaMinutesPerKm" | "fixEtaMinMinutes" | "fixVoiceMaxKb" | "fixVoiceMaxSeconds"
  | "boostPriorityFeeUgx" | "boostWideInviteFeeUgx" | "boostAutoInviteCount" | "urgentBonusCommissionPercent"
  | "cleanWaterFeeUgx" | "cleanPowerFeeUgx" | "cleanHaulAwayFeeUgx" | "individualMaxCategories";
type BoolKey =
  | "scheduleTomorrowEnabled" | "enabled" | "requireApproval" | "rematchOnProviderCancel" | "photosEnabled" | "chatEnabled"
  | "trackingEnabled" | "onsiteCheckEnabled" | "onsiteFlagNoLocation" | "onsiteRequireLocation" | "fixFinishCodeRequired"
  | "boostEnabled" | "calloutGuaranteeEnabled" | "careRemindersEnabled" | "providerRequireVerification";

/** Ranges are exactly those in apps/api/src/settings/routes.ts (`work`). */
const NUM: Record<NumKey, { label: string; min: number; max: number; hint?: string }> = {
  commissionPercent: { label: "Commission (%)", min: 0, max: 60, hint: "Peebee's share; a service can override it" },
  offerWindowMinutes: { label: "Offer window (minutes)", min: 5, max: 10080, hint: "How long an unclaimed job stays open" },
  radiusKm: { label: "Search radius (km)", min: 1, max: 200 },
  maxNotified: { label: "Max providers notified", min: 1, max: 200 },
  minLeadMinutes: { label: "Minimum lead time (minutes)", min: 0, max: 10080 },
  maxAdvanceDays: { label: "Max days ahead", min: 1, max: 365 },
  quoteValidHours: { label: "Quote valid (hours)", min: 1, max: 336 },
  maxQuoteUgx: { label: "Max quote (UGX)", min: 1000, max: 1_000_000_000 },
  freeCancelMinutes: { label: "Free cancel window (minutes)", min: 0, max: 1440, hint: "After a provider is on the job" },
  lateCancelFeePercent: { label: "Late cancel fee (%)", min: 0, max: 100 },
  autoConfirmHours: { label: "Auto-confirm after (hours)", min: 1, max: 336, hint: "Payment releases on its own after this long, but never before the dispute window ends. The customer can confirm and release earlier." },
  disputeWindowHours: { label: "Problem report window (hours)", min: 1, max: 720, hint: "The customer can report a problem for this long after the job is marked done. Automatic payout waits until this window and the auto-confirm wait have both passed." },
  jobsPerHour: { label: "Bookings per customer per hour", min: 1, max: 100 },
  maxRematches: { label: "Max re-matches per job", min: 0, max: 10, hint: "Times a job can go back to other providers before refund" },
  maxPhotosPerJob: { label: "Max photos per job", min: 1, max: 30 },
  maxPhotoKb: { label: "Largest photo (KB)", min: 100, max: 10240 },
  onsiteRadiusM: { label: "On-site distance (metres)", min: 20, max: 2000, hint: "How close to the job address counts as being on site" },
  onsiteMinMinutes: { label: "Minutes on site before a cancellation is flagged", min: 1, max: 1440 },
  onsiteSuspendAfterFlags: { label: "Suspend after this many flags", min: 0, max: 50, hint: "0 turns automatic suspension off" },
  onsiteWindowDays: { label: "…within this many days", min: 1, max: 365 },
  locationRetentionDays: { label: "Keep location trails (days)", min: 1, max: 365, hint: "Trails behind an unreviewed flag are kept until it is reviewed" },
  fixQuoteWindowMinutes: { label: "Fix quote window (minutes)", min: 5, max: 180, hint: "How long a posted Fix job collects quotes. The wallet is held only when the customer chooses one." },
  fixMaxQuotes: { label: "Most quotes on a Fix job", min: 1, max: 20, hint: "Usually 3 to 5. Extra quotes are turned away." },
  fixFinishCodeAttempts: { label: "Wrong finish codes before lock", min: 3, max: 20, hint: "After this many wrong codes the job locks." },
  fixFinishCodeLockMinutes: { label: "Finish code lock (minutes)", min: 1, max: 1440 },
  fixSelectionDeadlineMinutes: { label: "Quote selection deadline (minutes)", min: 5, max: 1440, hint: "Extra time after the quote window for the customer to pick one. Then the job closes and both sides are told." },
  fixMinQuoteUgx: { label: "Minimum Fix quote (UGX)", min: 1, max: 1_000_000_000, hint: "A pro cannot quote below this." },
  fixNoShowGraceMinutes: { label: "No-show grace (minutes)", min: 0, max: 180, hint: "After the pro's ETA plus this grace, the customer can cancel for free and the pro gets a strike." },
  fixEtaMinutesPerKm: { label: "ETA minutes per km", min: 1, max: 30, hint: "Used only when the pro does not name an arrival time." },
  fixEtaMinMinutes: { label: "Minimum ETA (minutes)", min: 1, max: 180, hint: "Floor for the distance estimate." },
  fixVoiceMaxKb: { label: "Largest voice note (KB)", min: 100, max: 20480 },
  fixVoiceMaxSeconds: { label: "Voice note length (seconds)", min: 5, max: 300 },
  boostPriorityFeeUgx: { label: "Priority Spotlight fee (UGX)", min: 0, max: 1_000_000, hint: "Pins job at top of pro feed" },
  boostWideInviteFeeUgx: { label: "Wide-Net + Auto-Invite fee (UGX)", min: 0, max: 1_000_000, hint: "Expands radius and directly invites top pros" },
  boostAutoInviteCount: { label: "Top pros auto-invited on Wide-Net", min: 1, max: 30 },
  urgentBonusCommissionPercent: { label: "Commission on customer Express Bonus (%)", min: 0, max: 60, hint: "Default 0% so 100% of the customer bonus motivates rapid arrival" },
  cleanWaterFeeUgx: { label: "Clean: provider brings water surcharge (UGX)", min: 0, max: 500_000 },
  cleanPowerFeeUgx: { label: "Clean: provider brings power/generator surcharge (UGX)", min: 0, max: 500_000 },
  cleanHaulAwayFeeUgx: { label: "Clean: haul-away debris/clippings surcharge (UGX)", min: 0, max: 500_000 },
  individualMaxCategories: { label: "Max service categories per individual", min: 1, max: 10, hint: "Individuals focus on up to this many distinct categories; companies can offer any" },
};

const SECTIONS: { title: string; keys: NumKey[] }[] = [
  { title: "Pricing", keys: ["commissionPercent", "maxQuoteUgx", "quoteValidHours"] },
  { title: "Matching and scheduling", keys: ["offerWindowMinutes", "radiusKm", "maxNotified", "minLeadMinutes", "maxAdvanceDays"] },
  { title: "Fix quotes", keys: ["fixQuoteWindowMinutes", "fixMaxQuotes", "fixSelectionDeadlineMinutes", "fixMinQuoteUgx", "fixNoShowGraceMinutes", "fixEtaMinutesPerKm", "fixEtaMinMinutes", "fixFinishCodeAttempts", "fixFinishCodeLockMinutes", "fixVoiceMaxKb", "fixVoiceMaxSeconds"] },
  { title: "Cancellation, payout and problems", keys: ["freeCancelMinutes", "lateCancelFeePercent", "autoConfirmHours", "disputeWindowHours", "jobsPerHour"] },
];

const TYPES: WorkServiceType[] = ["clean", "fix", "laundry"];
const PRICING: WorkPricingMode[] = ["fixed", "quote"];
const MATCHING: WorkMatchingMode[] = ["broadcast", "customer_picks", "admin_assigns"];
const KINDS: WorkProviderKind[] = ["individual", "company"];

const DEFAULTS: WorkAdminSettings = {
  enabled: true, serviceTypes: ["clean"], pricingModes: ["fixed", "quote"], matchingModes: ["broadcast", "customer_picks"], defaultMatching: "broadcast",
  providerKinds: ["individual", "company"], commissionPercent: 15, requireApproval: true, offerWindowMinutes: 60, radiusKm: 15, maxNotified: 20,
  minLeadMinutes: 30, maxAdvanceDays: 30, quoteValidHours: 24, maxQuoteUgx: 5_000_000, freeCancelMinutes: 10, lateCancelFeePercent: 20,
  autoConfirmHours: 24, disputeWindowHours: 48, jobsPerHour: 6, ...WORK_SETTINGS_EXTRA_DEFAULTS,
  fixTrades: DEFAULT_FIX_TRADES,
};

type Form = Required<WorkAdminSettings>;
const withDefaults = (w: Partial<WorkAdminSettings> | undefined): Form => ({ ...DEFAULTS, ...(w ?? {}) }) as Form;

function Toggle({ label: text, hint, checked, disabled, onChange, managed }: { label: string; hint?: string; managed?: boolean; checked: boolean; disabled: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-start gap-3">
      {managed ? <ModuleState on={checked} /> : <Switch checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />}
      <span>
        <span className="block text-sm font-semibold text-ink">{text}</span>
        {hint && <span className="block text-xs text-ink-500">{hint}</span>}
      </span>
    </label>
  );
}

function Chips<T extends string>({ options, value, disabled, onChange }: { options: readonly T[]; value: T[]; disabled: boolean; onChange: (v: T[]) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value.includes(o);
        return (
          <button
            key={o}
            type="button"
            disabled={disabled}
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((v) => v !== o) : options.filter((x) => x === o || value.includes(x)))}
            className={`rounded-full border px-3.5 py-1.5 text-xs font-bold disabled:opacity-60 ${on ? "border-gold bg-gold/15 text-ink" : "border-[var(--border-faint)] text-ink-500"}`}
          >
            {label(o)}
          </button>
        );
      })}
    </div>
  );
}

export default function WorkSettingsPage() {
  const { canEditSettings, canManage } = useWorkPermissions();
  const [coverage, setCoverage] = useState<Record<string, number>>({});
  const [form, setForm] = useState<Form | null>(null);
  const [nums, setNums] = useState<Record<string, string>>({});
  const [quick, setQuick] = useState("60, 180");
  const [bonusList, setBonusList] = useState("10000, 20000, 35000");
  const [radiusMult, setRadiusMult] = useState("2");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  function apply(w: Partial<WorkAdminSettings> | undefined) {
    const next = withDefaults(w);
    setForm(next);
    setQuick(next.scheduleQuickMinutes.join(", "));
    setBonusList(next.urgentBonusOptionsUgx.join(", "));
    setRadiusMult(String(next.boostWideRadiusMultiplier));
    setNums(Object.fromEntries((Object.keys(NUM) as NumKey[]).map((k) => [k, String(next[k])])));
  }

  useEffect(() => {
    api
      .workAdminGetSettings()
      .then((r) => apply(r.settings.work))
      .catch((err) => setError(errorMessage(err)));
    api.workAdminFixCoverage().then((r) => setCoverage(Object.fromEntries(r.trades.map((t) => [t.id, t.liveProviders])))).catch(() => {});
  }, []);

  if (!form) return error ? <ErrorNote message={error} /> : <p className="text-sm text-ink-500">Loading…</p>;

  const ro = !canEditSettings;
  const setBool = (k: BoolKey, v: boolean) => { setSaved(false); setForm({ ...form, [k]: v }); };
  const setList = <K extends "serviceTypes" | "pricingModes" | "matchingModes" | "providerKinds">(k: K, v: Form[K]) => { setSaved(false); setForm({ ...form, [k]: v }); };

  /** "30, 60, 180" -> [30, 60, 180]; null when it is not a list of up to four different whole minutes from 5 to 4320. */
  function parseQuick(text: string): number[] | null {
    const parts = text.split(",").map((t) => t.trim()).filter(Boolean);
    const hours = parts.map(Number);
    if (parts.length > 4 || hours.some((h) => !Number.isInteger(h) || h < 5 || h > 4320) || new Set(hours).size !== hours.length) return null;
    return hours.sort((a, b) => a - b);
  }

  function parseBonuses(text: string): number[] | null {
    const parts = text.split(",").map((t) => t.trim()).filter(Boolean);
    const vals = parts.map(Number);
    if (parts.length > 5 || vals.some((v) => !Number.isInteger(v) || v < 1000 || v > 1_000_000) || new Set(vals).size !== vals.length) return null;
    return vals.sort((a, b) => a - b);
  }

  function problem(): string | null {
    if (!form) return null;
    for (const k of Object.keys(NUM) as NumKey[]) {
      const spec = NUM[k];
      const n = Number(nums[k]);
      if (nums[k] === "" || !Number.isInteger(n) || n < spec.min || n > spec.max) return `${spec.label} must be a whole number from ${spec.min.toLocaleString()} to ${spec.max.toLocaleString()}.`;
    }
    const mult = Number(radiusMult);
    if (!Number.isFinite(mult) || mult < 1 || mult > 5) return "Wide-Net radius multiplier must be between 1 and 5.";
    if (parseBonuses(bonusList) === null) return "Express bonus options must be up to 5 different amounts from 1,000 to 1,000,000 UGX.";
    if (parseQuick(quick) === null) return "Quick times must be up to four different whole minutes from 5 to 4320, like 60, 180.";
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(form.scheduleTomorrowTime)) return "Choose a time for the Tomorrow option.";
    if (form.pricingModes.length === 0) return "Turn on at least one pricing mode.";
    if (form.matchingModes.length === 0) return "Turn on at least one matching mode.";
    if (form.providerKinds.length === 0) return "Allow at least one provider kind.";
    if (!form.matchingModes.includes(form.defaultMatching)) return "The default matching must be one that is switched on.";
    if (!form.fixTrades.length) return "Add at least one Fix trade.";
    for (const trade of form.fixTrades) {
      if (!/^[a-z0-9-]{2,32}$/.test(trade.id)) return "Each Fix trade needs a short id made of letters, numbers and dashes.";
      if (trade.questions.length < 2 || trade.questions.length > 6) return `${trade.name || "A trade"} needs 2 to 6 questions.`;
      if (trade.questions.some((q) => q.prompt.trim().length < 2 || q.chips.length < 2)) return `${trade.name || "A trade"} needs a question and at least two choices.`;
      if (trade.guideMinUgx != null && trade.guideMaxUgx != null && trade.guideMinUgx > trade.guideMaxUgx) {
        return `${trade.name}: market guide min cannot exceed max.`;
      }
    }
    return null;
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    const p = problem();
    if (p) return setError(p);
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const payload = {
        ...form,
        scheduleQuickMinutes: parseQuick(quick) ?? [],
        urgentBonusOptionsUgx: parseBonuses(bonusList) ?? [],
        boostWideRadiusMultiplier: Math.round(Number(radiusMult) * 10) / 10,
        ...Object.fromEntries((Object.keys(NUM) as NumKey[]).map((k) => [k, Number(nums[k])])),
      } as WorkAdminSettings;
      const res = await api.workAdminUpdateSettings(payload);
      apply(res.settings.work);
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const numField = (k: NumKey) => (
    <Field key={k} label={NUM[k].label} hint={`${NUM[k].hint ? `${NUM[k].hint}. ` : ""}${NUM[k].min.toLocaleString()} to ${NUM[k].max.toLocaleString()}`}>
      <input
        inputMode="numeric"
        disabled={ro}
        value={nums[k] ?? ""}
        onChange={(e) => { setSaved(false); setNums({ ...nums, [k]: e.target.value.replace(/[^\d]/g, "") }); }}
        className={inputCls}
      />
    </Field>
  );

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {ro && (
        <p className="text-xs text-ink-500">
          {canManage ? "Saving Work settings also needs the settings.manage permission, which you don't have." : "You can view these settings but not change them."}
        </p>
      )}

      <Fold title="Availability">
        <Toggle managed label="Peebee Work is on" hint="Master switch for customers and providers. Staff keep access to finish open jobs." checked={form.enabled} disabled={ro} onChange={(v) => setBool("enabled", v)} />
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-ink-500">Kinds of work customers can book</p>
          <Chips options={TYPES} value={form.serviceTypes} disabled={ro} onChange={(v) => setList("serviceTypes", v)} />
          <p className="text-xs text-ink-500">
            {TYPES.map((t) => `${label(t)} ${form.serviceTypes.includes(t) ? "on" : "off"}`).join(" · ")}
          </p>
        </div>
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-ink-500">Pricing modes</p>
          <Chips options={PRICING} value={form.pricingModes} disabled={ro} onChange={(v) => setList("pricingModes", v)} />
        </div>
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-ink-500">Matching modes</p>
          <Chips options={MATCHING} value={form.matchingModes} disabled={ro} onChange={(v) => setList("matchingModes", v)} />
          <p className="text-xs text-ink-500">If more than one is on, the customer chooses; otherwise the default is used.</p>
        </div>
        <Field label="Default matching">
          <Select disabled={ro} value={form.defaultMatching} onValueChange={(next) => { setSaved(false); setForm({ ...form, defaultMatching: next as WorkMatchingMode }); }} className={inputCls}>
            {MATCHING.map((m) => <option key={m} value={m}>{label(m)}</option>)}
          </Select>
        </Field>
      </Fold>

      <Fold title="Providers">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-ink-500">Who may register</p>
          <Chips options={KINDS} value={form.providerKinds} disabled={ro} onChange={(v) => setList("providerKinds", v)} />
        </div>
        {numField("individualMaxCategories")}
        <Toggle label="Require staff approval" hint="Providers must be approved before they can go online or take jobs." checked={form.requireApproval} disabled={ro} onChange={(v) => setBool("requireApproval", v)} />
        <Toggle label="Require ID & working zones on registration" hint="Rejects provider registrations without an ID document number and at least one working zone." checked={form.providerRequireVerification} disabled={ro} onChange={(v) => setBool("providerRequireVerification", v)} />
      </Fold>

      {SECTIONS.map((s) => (
        <section key={s.title} className="home-card space-y-3">
          <h2 className="text-sm font-bold text-ink">{s.title}</h2>
          <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">{s.keys.map(numField)}</div>
        </section>
      ))}

      <Fold title="Job boosting, aided discovery & Clean utility surcharges">
        <Toggle
          managed
          label="Job boosting & aided discovery"
          hint="Customers can boost open Fix/Clean jobs with Priority Spotlight, Wide-Net + Auto-Invite Top Pros, or an escrow-held Urgent Express Bonus."
          checked={form.boostEnabled}
          disabled={ro}
          onChange={(v) => setBool("boostEnabled", v)}
        />
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
          {numField("boostPriorityFeeUgx")}
          {numField("boostWideInviteFeeUgx")}
          <Field label="Wide-Net radius multiplier" hint="Expands search radius (1.0 to 5.0×, e.g. 2)">
            <input
              inputMode="decimal"
              disabled={ro}
              value={radiusMult}
              onChange={(e) => { setSaved(false); setRadiusMult(e.target.value.replace(/[^\d.]/g, "")); }}
              className={inputCls}
            />
          </Field>
          {numField("boostAutoInviteCount")}
        </div>
        <Field label="Urgent Express Bonus choices (UGX)" hint="Up to 5 comma-separated amounts held in escrow for the pro (1,000 to 1,000,000). Refunded if unclaimed.">
          <input
            disabled={ro}
            value={bonusList}
            onChange={(e) => { setSaved(false); setBonusList(e.target.value.replace(/[^\d,\s]/g, "")); }}
            className={inputCls}
          />
        </Field>
        {numField("urgentBonusCommissionPercent")}
        <Toggle
          label="Call-out Protected badge on Fix jobs"
          hint="Customers can hold the trade's call-out fee upfront in escrow to earn a Call-out Protected badge (counts 100% toward the chosen quote or refunds if no quotes arrive)."
          checked={form.calloutGuaranteeEnabled}
          disabled={ro}
          onChange={(v) => setBool("calloutGuaranteeEnabled", v)}
        />
        <Toggle
          label="Periodic Care Reminders"
          hint="Non-auto-charging maintenance reminders (car service, AC coil wash, solar panel clean, water tank scrub)."
          checked={form.careRemindersEnabled}
          disabled={ro}
          onChange={(v) => setBool("careRemindersEnabled", v)}
        />
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-3">
          {numField("cleanWaterFeeUgx")}
          {numField("cleanPowerFeeUgx")}
          {numField("cleanHaulAwayFeeUgx")}
        </div>
      </Fold>

      <Fold title="Provider cancellations, photos, chat and tracking">
        <Toggle
          label="Re-match when a provider cancels"
          hint="Offer the job to other providers instead of refunding the customer."
          checked={form.rematchOnProviderCancel}
          disabled={ro}
          onChange={(v) => setBool("rematchOnProviderCancel", v)}
        />
        {numField("maxRematches")}
        <Toggle managed label="Photos on jobs" checked={form.photosEnabled} disabled={ro} onChange={(v) => setBool("photosEnabled", v)} />
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
          {numField("maxPhotosPerJob")}
          {numField("maxPhotoKb")}
        </div>
        <Toggle managed label="Chat" hint="Customer and provider can message about a job." checked={form.chatEnabled} disabled={ro} onChange={(v) => setBool("chatEnabled", v)} />
        <Toggle managed label="Live tracking" hint="Customer sees the provider's location while the job is on." checked={form.trackingEnabled} disabled={ro} onChange={(v) => setBool("trackingEnabled", v)} />
      </Fold>

      <Fold title="Fix trades & Ugandan market price guides">
        <Toggle label="Finish code required" hint="The pro enters the code the customer shows them before the job can be marked done. On by default." checked={form.fixFinishCodeRequired} disabled={ro} onChange={(v) => setBool("fixFinishCodeRequired", v)} />
        <p className="text-xs text-ink-500">Edit each trade&apos;s Ugandan market labour benchmark (Min / Avg / Max UGX), call-out fee norm, care reminder cadence, and diagnostic questions. Changes take effect immediately for customers and pros.</p>
        <FixTradesEditor trades={form.fixTrades} disabled={ro} coverage={coverage} onChange={(fixTrades) => { setSaved(false); setForm({ ...form, fixTrades }); }} />
      </Fold>

      <Fold title="Quick times when scheduling">
        <p className="text-xs text-ink-500">Choices a customer can tap when they book for later, on the Hive home and the booking page. Only times inside the minimum lead time and days ahead above are shown.</p>
        <Field label="Minutes from now" hint="Up to four durations in minutes, from 5 to 4320 (3 days), separated by commas. 60 shows as “In 1 hour”, 180 as “In 3 hours”. Leave empty for none.">
          <input disabled={ro} value={quick} onChange={(e) => { setSaved(false); setQuick(e.target.value.replace(/[^\d,\s]/g, "")); }} className={inputCls} inputMode="numeric" />
        </Field>
        <Toggle managed label="Offer “Tomorrow”" hint="The following day, at the time below (the customer's local time)." checked={form.scheduleTomorrowEnabled} disabled={ro} onChange={(v) => setBool("scheduleTomorrowEnabled", v)} />
        <Field label="Tomorrow at" hint="Shown to customers with the time, like “Tomorrow 9:00 am”.">
          <TimePicker disabled={ro} value={form.scheduleTomorrowTime} onValueChange={(__val) => { setSaved(false); setForm({ ...form, scheduleTomorrowTime: __val }); }} className={inputCls} />
        </Field>
      </Fold>

      <Fold title="On-site checks">
        <p className="text-xs text-ink-500">
          Records where a provider is during a job, and flags a cancellation that comes after a long stay at the customer&apos;s address, so staff can look into possible off-app cash deals.
          A flag is a reason to look, not proof. Providers are told their location is recorded.
        </p>
        <Toggle managed label="On-site checks" hint="Off by default. Needs migration 0100 and live tracking to be on." checked={form.onsiteCheckEnabled} disabled={ro} onChange={(v) => setBool("onsiteCheckEnabled", v)} />
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
          {numField("onsiteRadiusM")}
          {numField("onsiteMinMinutes")}
        </div>
        <Field label="When a cancellation is flagged" hint="“Flag only” leaves the provider working until staff review it.">
          <Select disabled={ro} value={form.onsiteAction} onValueChange={(next) => { setSaved(false); setForm({ ...form, onsiteAction: next as "flag" | "suspend" }); }} className={inputCls}>
            <option value="flag">Flag only (staff review)</option>
            <option value="suspend">Flag and suspend the provider until reviewed</option>
          </Select>
        </Field>
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
          {numField("onsiteSuspendAfterFlags")}
          {numField("onsiteWindowDays")}
        </div>
        <Toggle label="Also flag jobs with no location at all" hint="The provider held the job that long, never shared a location, then it was cancelled." checked={form.onsiteFlagNoLocation} disabled={ro} onChange={(v) => setBool("onsiteFlagNoLocation", v)} />
        <Toggle label="Providers must share location to start a job" hint="They can only tap Start with a location update from the last few minutes. Location is only collected while a job is booked or in progress." checked={form.onsiteRequireLocation} disabled={ro} onChange={(v) => setBool("onsiteRequireLocation", v)} />
        {numField("locationRetentionDays")}
      </Fold>

      <ErrorNote message={error} />
      {saved && <p className="text-sm font-medium text-green">Saved.</p>}
      {!ro && (
        <button type="submit" disabled={busy} className="min-h-12 w-full rounded-[20px] bg-gold px-4 text-sm font-bold text-ink-gold shadow disabled:opacity-60">
          {busy ? "Saving…" : "Save settings"}
        </button>
      )}
    </form>
  );
}

function FixTradesEditor({ trades, disabled, coverage, onChange }: { trades: FixTrade[]; disabled: boolean; coverage: Record<string, number>; onChange: (trades: FixTrade[]) => void }) {
  function update(index: number, next: FixTrade) {
    onChange(trades.map((trade, i) => (i === index ? next : trade)));
  }

  function loadUgandanDefaults() {
    const byId = new Map(trades.map((t) => [t.id, t]));
    const merged: FixTrade[] = DEFAULT_FIX_TRADES.map((def) => {
      const existing = byId.get(def.id);
      byId.delete(def.id);
      return existing ? { ...def, enabled: existing.enabled } : def;
    });
    onChange([...merged, ...byId.values()].slice(0, 24));
  }

  return (
    <div className="space-y-4">
      {!disabled ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-3">
          <span className="text-xs text-ink-500">Sync all 9 researched 2026 Ugandan Fix trades &amp; Kampala UGX market guides</span>
          <button
            type="button"
            onClick={loadUgandanDefaults}
            className="rounded-full bg-gold px-3.5 py-1.5 text-xs font-bold text-ink-gold"
          >
            Load 9 Ugandan market defaults
          </button>
        </div>
      ) : null}

      {trades.map((trade, index) => (
        <div key={trade.id} className="space-y-3 rounded-2xl border border-[var(--border-faint)] p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-bold text-ink">{trade.name || "New trade"}{trade.enabled === false ? " · off" : ""}</p>
            <button type="button" disabled={disabled || trades.length < 2} onClick={() => onChange(trades.filter((_, i) => i !== index))} className="text-xs font-bold text-ink-500 disabled:opacity-40">Remove</button>
          </div>
          <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
            <Field label="Name">
              <input disabled={disabled} value={trade.name} onChange={(e) => update(index, { ...trade, name: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Tagline (shown on Fix home)">
              <input disabled={disabled} value={trade.tagline ?? ""} maxLength={160} onChange={(e) => update(index, { ...trade, tagline: e.target.value })} className={inputCls} />
            </Field>
          </div>
          <Toggle label="Trade is on" hint="Off hides it from customers. Pros can still be assigned the service." checked={trade.enabled !== false} disabled={disabled} onChange={(enabled) => update(index, { ...trade, enabled })} />
          <Toggle label="Popular" checked={trade.popular} disabled={disabled} onChange={(popular) => update(index, { ...trade, popular })} />
          {(coverage[trade.id] ?? 0) === 0 ? <p className="text-xs font-semibold text-ink">No live pro offers {trade.name || "this trade"} yet. Jobs for it will expire with no quotes until one does.</p> : <p className="text-xs text-ink-500">{coverage[trade.id]} live pro{coverage[trade.id] === 1 ? "" : "s"} offer this.</p>}

          <div className="grid grid-cols-2 gap-3 min-[520px]:grid-cols-4">
            <Field label="Call-out norm (UGX)">
              <input
                inputMode="numeric"
                disabled={disabled}
                value={trade.calloutDefaultUgx ?? ""}
                onChange={(e) => update(index, { ...trade, calloutDefaultUgx: e.target.value === "" ? undefined : Number(e.target.value.replace(/\D/g, "")) })}
                className={inputCls}
              />
            </Field>
            <Field label="Guide Min (UGX)">
              <input
                inputMode="numeric"
                disabled={disabled}
                value={trade.guideMinUgx ?? ""}
                onChange={(e) => update(index, { ...trade, guideMinUgx: e.target.value === "" ? undefined : Number(e.target.value.replace(/\D/g, "")) })}
                className={inputCls}
              />
            </Field>
            <Field label="Guide Avg (UGX)">
              <input
                inputMode="numeric"
                disabled={disabled}
                value={trade.guideAvgUgx ?? ""}
                onChange={(e) => update(index, { ...trade, guideAvgUgx: e.target.value === "" ? undefined : Number(e.target.value.replace(/\D/g, "")) })}
                className={inputCls}
              />
            </Field>
            <Field label="Guide Max (UGX)">
              <input
                inputMode="numeric"
                disabled={disabled}
                value={trade.guideMaxUgx ?? ""}
                onChange={(e) => update(index, { ...trade, guideMaxUgx: e.target.value === "" ? undefined : Number(e.target.value.replace(/\D/g, "")) })}
                className={inputCls}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-3">
            <Field label="Care reminder (days)" hint="Blank = none">
              <input
                inputMode="numeric"
                disabled={disabled}
                value={trade.careReminderDays ?? ""}
                onChange={(e) => update(index, { ...trade, careReminderDays: e.target.value === "" ? null : Number(e.target.value.replace(/\D/g, "")) })}
                className={inputCls}
              />
            </Field>
            <Field label="Photo prompt">
              <input disabled={disabled} value={trade.photoPrompt} maxLength={160} onChange={(e) => update(index, { ...trade, photoPrompt: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Voice prompt">
              <input disabled={disabled} value={trade.voicePrompt} maxLength={160} onChange={(e) => update(index, { ...trade, voicePrompt: e.target.value })} className={inputCls} />
            </Field>
          </div>

          {trade.questions.map((question, qi) => (
            <div key={question.id} className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-ink-500">Question {qi + 1}</span>
                {trade.questions.length > 2 ? (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => update(index, { ...trade, questions: trade.questions.filter((_, i) => i !== qi) })}
                    className="text-xs font-bold text-ink-500"
                  >
                    Remove question
                  </button>
                ) : null}
              </div>
              <Field label="Prompt">
                <input disabled={disabled} value={question.prompt} onChange={(e) => {
                  const questions = trade.questions.map((q, i) => i === qi ? { ...q, prompt: e.target.value } : q);
                  update(index, { ...trade, questions });
                }} className={inputCls} />
              </Field>
              <Field label="Choices" hint="Separate choices with commas (2 to 10).">
                <input disabled={disabled} value={question.chips.map((c) => c.label).join(", ")} onChange={(e) => {
                  const chips = e.target.value.split(",").map((lbl) => lbl.trim()).filter(Boolean).slice(0, 10).map((lbl) => ({ id: slugId(lbl), label: lbl }));
                  const questions = trade.questions.map((q, i) => i === qi ? { ...q, chips } : q);
                  update(index, { ...trade, questions });
                }} className={inputCls} />
              </Field>
            </div>
          ))}
          {trade.questions.length < 6 ? (
            <button type="button" disabled={disabled} onClick={() => update(index, { ...trade, questions: [...trade.questions, { id: `q${trade.questions.length + 1}`, prompt: "", chips: [] }] })} className="text-xs font-bold text-gold">Add a question</button>
          ) : null}
          <p className="text-xs text-ink-500">Service id {trade.serviceId}. Pros offer this service to see its jobs.</p>
        </div>
      ))}
      <button
        type="button"
        disabled={disabled || trades.length >= 24}
        onClick={() => {
          const id = `trade-${trades.length + 1}`;
          onChange([...trades, { id, name: "New trade", serviceId: `wsv_fix_${id}`, popular: false, enabled: true, calloutDefaultUgx: 15000, guideMinUgx: 30000, guideAvgUgx: 50000, guideMaxUgx: 120000, photoPrompt: "Add a photo of the problem", voicePrompt: "Or explain it in a voice note", questions: [
            { id: "q1", prompt: "What is the problem?", chips: [{ id: "one", label: "One" }, { id: "two", label: "Two" }] },
            { id: "q2", prompt: "Where is it?", chips: [{ id: "inside", label: "Inside" }, { id: "outside", label: "Outside" }] },
          ] }]);
        }}
        className="text-sm font-bold text-gold disabled:opacity-40"
      >
        Add a trade
      </button>
    </div>
  );
}
