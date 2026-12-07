"use client";

import {
  DEFAULT_TRADE_BLUEPRINTS,
  formatVehicleSpec,
  sumQuoteItems,
  type WorkJob,
  type WorkPublicSettings,
  type WorkQuoteBreakdown,
  type WorkQuoteItemKind,
  type WorkQuoteLineItem,
  type WorkQuoteQuestion,
  type WorkScopeRevision,
  type WorkStaffMember,
} from "@peebee/shared";
import { Bookmark, Car, CheckSquare, Flame, MessageSquare, Phone, Plus, Rocket, Send, ShieldCheck, Square, Trash2, Wrench } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { StatusBadge } from "../../../components/StatusBadge";
import { api, errorMessage } from "../../../lib/api";
import { JobChat } from "../../../components/JobChat";
import { JobPhotos } from "../../../components/JobPhotos";
import { ShareLocation } from "../../../components/ShareLocation";
import { estimatedEarnings, parseDbTime, ugx, whenLabel } from "../../../lib/format";
import Link from "next/link";

const INCLUDE_CHIPS = ["Call-out & diagnosis", "Genuine / quality parts", "Full test & safety check", "Site clean-up"];
const EXCLUDE_CHIPS = ["Spare parts (quoted after inspection)", "Wall plastering / paint touch-up", "Generator / external water"];
const WARRANTY_OPTIONS = [0, 7, 14, 30, 90] as const;

const PARTS_POLICY_COPY: Record<string, string> = {
  customer_has_parts: "Customer already has parts — quote labour only",
  pro_supplies_parts: "Customer wants you to supply & itemise parts + labour",
  inspect_first: "Inspect first before buying parts",
};

export default function JobPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [job, setJob] = useState<WorkJob | null>(null);
  const [role, setRole] = useState<"owner" | "staff">("owner");
  const [questions, setQuestions] = useState<WorkQuoteQuestion[]>([]);
  const [revisions, setRevisions] = useState<WorkScopeRevision[]>([]);
  const [staff, setStaff] = useState<WorkStaffMember[]>([]);
  const [flags, setFlags] = useState<WorkPublicSettings | null>(null);

  // Quote composer state
  const [quoteMode, setQuoteMode] = useState<"quick" | "itemised">("itemised");
  const [quote, setQuote] = useState("");
  const [eta, setEta] = useState("");
  const [offerMsg, setOfferMsg] = useState("");
  const [lines, setLines] = useState<WorkQuoteLineItem[]>([
    { label: "Diagnosis & repair labour", kind: "labour", qty: 1, unitUgx: 50000 },
  ]);
  const [includes, setIncludes] = useState<string[]>(["Call-out & diagnosis", "Full test & safety check"]);
  const [excludes, setExcludes] = useState<string[]>([]);
  const [warrantyDays, setWarrantyDays] = useState<number>(14);

  // Pre-booking Q&A reply
  const [qaReply, setQaReply] = useState("");

  // On-site v2 scope revision state
  const [showRevForm, setShowRevForm] = useState(false);
  const [revReason, setRevReason] = useState("");
  const [revLines, setRevLines] = useState<WorkQuoteLineItem[]>([
    { label: "", kind: "parts", qty: 1, unitUgx: 0 },
  ]);

  // Completion state
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  const [partsNote, setPartsNote] = useState("");
  const [checkedItems, setCheckedItems] = useState<string[]>([]);

  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.workProviderJob(id);
      setJob(res.job);
      setRole(res.role);
      setQuestions(res.questions ?? []);
      setRevisions(res.revisions ?? []);
      if (res.job.fix?.priceGuide?.avgUgx) {
        setLines((cur) =>
          cur.length === 1 && cur[0]?.unitUgx === 50000
            ? [{ label: `${res.job.fix?.subserviceName || res.job.service.name} labour`, kind: "labour", qty: 1, unitUgx: res.job.fix!.priceGuide!.avgUgx }]
            : cur,
        );
      }
      if (res.role === "owner") api.workStaff().then((s) => setStaff(s.staff.filter((m) => m.status === "active"))).catch(() => {});
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [id]);

  useEffect(() => { load(); }, [load]); // eslint-disable-line react-hooks/set-state-in-effect -- load this job after mount
  useEffect(() => { api.workCatalog().then((r) => setFlags(r.settings)).catch(() => {}); }, []);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
    } catch (err) {
      setError(errorMessage(err));
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (!job) return error ? <div className="rounded-2xl bg-red-500/10 p-3 text-base font-bold text-red-600" role="alert">{error}</div> : <p className="text-base text-ink-500">Loading…</p>;

  const owner = role === "owner";
  const btn = "w-full min-h-16 rounded-2xl bg-gold text-xl font-black text-ink-gold shadow transition active:scale-[0.98] disabled:opacity-50";
  const validLines = lines.filter((l) => l.label.trim().length > 0 && l.qty > 0 && l.unitUgx >= 0);
  const itemisedTotal = sumQuoteItems(validLines);
  const quoteNum = quoteMode === "itemised" ? itemisedTotal : Number(quote);
  const laundry = job.laundry ?? null;
  const fix = job.fix ?? null;
  const vehicleText = formatVehicleSpec(fix?.vehicle);
  const tradeChecklist =
    (fix?.tradeId && DEFAULT_TRADE_BLUEPRINTS[fix.tradeId]?.checklist) ||
    ["Work inspected & completed safely", "Tested with customer", "Work area left clean"];
  const hasPendingRevision = revisions.some((r) => r.status === "pending");

  function buildBreakdown(): WorkQuoteBreakdown | null {
    if (quoteMode !== "itemised" || validLines.length === 0) return null;
    return {
      items: validLines.map((l) => ({ ...l, label: l.label.trim() })),
      includes,
      excludes,
      warrantyDays: warrantyDays > 0 ? warrantyDays : null,
    };
  }

  function toggleChip(list: string[], setList: (v: string[]) => void, val: string) {
    setList(list.includes(val) ? list.filter((x) => x !== val) : [...list, val]);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="mb-1 flex flex-wrap items-center gap-1.5">
            {job.boosted ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-gold px-2.5 py-0.5 text-xs font-black text-ink-gold">
                <Rocket className="h-3.5 w-3.5" aria-hidden />
                {job.boostTier === "wide_invite" ? "Wide-Net Priority" : "Priority"}
              </span>
            ) : null}
            {(job.urgentBonusUgx ?? 0) > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-gold bg-gold/15 px-2.5 py-0.5 text-xs font-black text-gold">
                <Flame className="h-3.5 w-3.5" aria-hidden />
                +{ugx(job.urgentBonusUgx ?? 0)} express bonus
              </span>
            ) : null}
            {job.calloutGuaranteed ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-gold/40 bg-gold/10 px-2.5 py-0.5 text-xs font-bold text-gold">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
                Call-out Protected
              </span>
            ) : null}
          </div>
          <h1 className="text-xl font-black text-ink">
            {fix?.subserviceName ? `${job.service.name}: ${fix.subserviceName}` : `${job.service.name}${job.quantity > 1 ? ` × ${job.quantity}` : ""}`}
          </h1>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {owner && job.status === "open" ? (
            <button
              type="button"
              aria-pressed={Boolean(job.savedByMe)}
              aria-label={job.savedByMe ? "Unsave job" : "Save job"}
              onClick={() => void run(() => api.workToggleSavedJob(job.id))}
              className={`grid h-10 w-10 place-items-center rounded-full border ${
                job.savedByMe ? "border-gold bg-gold/15 text-gold" : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink-500"
              }`}
            >
              <Bookmark className="h-4 w-4" aria-hidden />
            </button>
          ) : null}
          <StatusBadge status={job.status} />
        </div>
      </div>

      {error && <div className="rounded-2xl bg-red-500/10 p-3 text-base font-bold text-red-600" role="alert">{error}</div>}

      <section className="home-card space-y-2 p-4 text-base font-medium text-ink-500">
        {job.address ? (
          <p><span className="font-black text-ink">Where: </span>{job.address}{job.area && job.area !== job.address ? ` (${job.area})` : ""}</p>
        ) : (
          <p>
            <span className="font-black text-ink">Area: </span>
            {job.area || "Nearby area"}
            {job.distanceKm != null ? ` · about ${job.distanceKm} km away` : ""}
            <span className="block text-sm text-ink-500">Exact address is shared once the customer picks your quote.</span>
          </p>
        )}
        <p><span className="font-black text-ink">When: </span>{fix?.scheduledLabel || whenLabel(job.scheduledFor)}</p>
        {job.details && !fix && <p><span className="font-black text-ink">Details: </span>{job.details}</p>}
        {job.pricingMode === "quote" && job.priceUgx === 0
          ? <p><span className="font-black text-ink">Call-out fee: </span>{ugx(job.calloutFeeUgx)}</p>
          : <p><span className="font-black text-ink">You earn: </span>{ugx(estimatedEarnings(job))} <span>({ugx(job.priceUgx)} less {job.commissionPercent}%{(job.urgentBonusUgx ?? 0) > 0 ? ` + ${ugx(job.urgentBonusUgx ?? 0)} bonus` : ""})</span></p>}
        {job.workerName && <p><span className="font-black text-ink">Assigned to: </span>{job.workerName}</p>}
        {job.customer && (
          <p className="flex items-center gap-1.5">
            <span className="font-black text-ink">Customer: </span>{job.customer.name}
            {job.customer.phone && <a href={`tel:${job.customer.phone}`} className="ml-1 inline-flex items-center gap-1 font-black text-gold"><Phone className="h-3.5 w-3.5" aria-hidden />{job.customer.phone}</a>}
          </p>
        )}
        {job.disputeReason && <p className="text-red-600"><span className="font-black">Reported problem: </span>{job.disputeReason}</p>}
      </section>

      {fix ? (
        <section className="home-card space-y-3 p-4" aria-label="Customer technical brief">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-black uppercase tracking-wider text-ink-500">Technical brief</h2>
            {fix.subserviceGroup === "roadside" ? (
              <span className="rounded-full bg-ink px-2.5 py-0.5 text-xs font-bold text-cream">Urgent Roadside</span>
            ) : null}
          </div>

          {vehicleText ? (
            <div className="flex items-start gap-2 rounded-2xl bg-[rgb(var(--surface-muted))] p-3">
              <Car className="mt-0.5 h-5 w-5 shrink-0 text-gold" aria-hidden />
              <div className="text-sm">
                <p className="font-black text-ink">{vehicleText}</p>
                {fix.vehicle?.drivable && fix.vehicle.drivable !== "not_sure" ? (
                  <p className="text-xs text-ink-500">
                    Drivability: {fix.vehicle.drivable === "no" ? "Immobilised / won't move" : fix.vehicle.drivable === "limp" ? "Starts / limps with fault" : "Drivable"}
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          {fix.answers.length > 0 ? (
            <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {fix.answers.map((a) => (
                <div key={`${a.question}-${a.answer}`} className="rounded-2xl bg-[rgb(var(--surface-muted))] p-2.5 text-sm">
                  <dt className="text-xs font-bold text-ink-500">{a.question}</dt>
                  <dd className="font-bold text-ink">{a.answer}</dd>
                </div>
              ))}
            </dl>
          ) : null}

          {fix.partsPolicy && PARTS_POLICY_COPY[fix.partsPolicy] ? (
            <p className="flex items-center gap-2 text-sm font-bold text-ink">
              <Wrench className="h-4 w-4 shrink-0 text-gold" aria-hidden />
              {PARTS_POLICY_COPY[fix.partsPolicy]}
            </p>
          ) : null}

          {fix.utilities ? (
            <p className="text-xs font-semibold text-ink-500">
              Site utilities: Water ({fix.utilities.water === "provider_brings" ? "Bring water" : fix.utilities.water === "on_site" ? "On site" : "N/A"}) · Power ({fix.utilities.power === "provider_brings" ? "Bring generator/power" : fix.utilities.power === "on_site" ? "UMEME/Yaka on site" : "N/A"})
            </p>
          ) : null}

          {fix.accessNotes ? <p className="text-sm text-ink"><span className="font-bold">Site access: </span>{fix.accessNotes}</p> : null}
          {fix.note ? <p className="text-sm text-ink"><span className="font-bold">Customer note: </span>{fix.note}</p> : null}

          {fix.priceGuide ? (
            <div className="rounded-2xl border border-gold/40 bg-gold/10 p-3 text-xs">
              <p className="font-black text-gold">Kampala market labour benchmark ({fix.priceGuide.unitLabel})</p>
              <p className="mt-0.5 text-ink">
                Typical range: <strong>{ugx(fix.priceGuide.minUgx)} – {ugx(fix.priceGuide.maxUgx)}</strong> (avg {ugx(fix.priceGuide.avgUgx)})
              </p>
            </div>
          ) : null}
        </section>
      ) : null}

      {owner && staff.length > 0 && ["assigned", "booked"].includes(job.status) && (
        <section className="home-card space-y-2 p-4">
          <label className="block space-y-1">
            <span className="text-base font-bold text-ink-500">Assign to a team member</span>
            <select defaultValue="" disabled={busy} onChange={(e) => e.target.value && run(() => api.workAssignWorker(job.id, e.target.value))} className="w-full text-lg font-medium text-ink outline-none">
              <option value="" disabled>Choose…</option>
              {staff.map((m) => <option key={m.user_id} value={m.user_id}>{m.name}</option>)}
            </select>
          </label>
        </section>
      )}

      {job.hasVoiceNote ? <VoiceNote jobId={job.id} /> : null}

      {owner && ((job.status === "open" && job.matchingMode === "customer_picks" && job.pricingMode === "quote") || (job.status === "assigned" && job.pricingMode === "quote")) && (
        <section className="home-card space-y-3 p-4">
          {job.status === "open" && job.expiresAt ? <QuoteClock expiresAt={job.expiresAt} now={now} /> : null}
          {job.quotesFull ? <p className="text-lg font-bold text-ink" role="status">Quotes are full.</p> : null}

          <div className="filter-bar flex gap-1 rounded-2xl bg-[rgb(var(--surface-muted))] p-1" role="tablist" aria-label="Quote style">
            <button
              type="button"
              role="tab"
              aria-selected={quoteMode === "itemised"}
              onClick={() => setQuoteMode("itemised")}
              className={`min-h-11 flex-1 rounded-xl text-sm font-bold ${quoteMode === "itemised" ? "bg-gold text-ink-gold" : "text-ink-500"}`}
            >
              Itemised (Wins 2× more)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={quoteMode === "quick"}
              onClick={() => setQuoteMode("quick")}
              className={`min-h-11 flex-1 rounded-xl text-sm font-bold ${quoteMode === "quick" ? "bg-gold text-ink-gold" : "text-ink-500"}`}
            >
              Quick Total
            </button>
          </div>

          {quoteMode === "itemised" ? (
            <div className="space-y-3">
              <div className="space-y-2">
                {lines.map((line, idx) => (
                  <div key={idx} className="space-y-2 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-3">
                    <div className="flex items-center gap-2">
                      <select
                        value={line.kind}
                        onChange={(e) => setLines(lines.map((l, i) => (i === idx ? { ...l, kind: e.target.value as WorkQuoteItemKind } : l)))}
                        aria-label="Line type"
                        className="rounded-xl border border-[var(--border-faint)] px-2.5 py-2 text-xs font-bold text-ink"
                      >
                        <option value="labour">Labour</option>
                        <option value="parts">Parts</option>
                        <option value="fee">Call-out / Fee</option>
                      </select>
                      <input
                        value={line.label}
                        onChange={(e) => setLines(lines.map((l, i) => (i === idx ? { ...l, label: e.target.value } : l)))}
                        placeholder="e.g. Brake pads (front pair)"
                        className="min-w-0 flex-1 rounded-xl border border-[var(--border-faint)] px-3 py-2 text-sm font-semibold text-ink"
                      />
                      {lines.length > 1 ? (
                        <button
                          type="button"
                          aria-label="Remove line"
                          onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                          className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-500"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden />
                        </button>
                      ) : null}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="field-box rounded-xl px-3 py-1.5">
                        <span className="mr-2 text-xs font-bold text-ink-500">Qty</span>
                        <input
                          inputMode="numeric"
                          value={String(line.qty)}
                          onChange={(e) => setLines(lines.map((l, i) => (i === idx ? { ...l, qty: Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1) } : l)))}
                          className="w-full text-sm font-bold text-ink"
                        />
                      </label>
                      <label className="field-box rounded-xl px-3 py-1.5">
                        <span className="mr-2 text-xs font-bold text-ink-500">UGX</span>
                        <input
                          inputMode="numeric"
                          value={line.unitUgx ? String(line.unitUgx) : ""}
                          onChange={(e) => setLines(lines.map((l, i) => (i === idx ? { ...l, unitUgx: Number(e.target.value.replace(/\D/g, "")) || 0 } : l)))}
                          placeholder="0"
                          className="w-full text-sm font-bold text-ink"
                        />
                      </label>
                    </div>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => setLines([...lines, { label: "", kind: "parts", qty: 1, unitUgx: 0 }])}
                  className="inline-flex min-h-10 items-center gap-1.5 text-sm font-bold text-gold"
                >
                  <Plus className="h-4 w-4" aria-hidden /> Add parts or labour line
                </button>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-bold text-ink-500">What&apos;s included</p>
                <div className="flex flex-wrap gap-1.5">
                  {INCLUDE_CHIPS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={includes.includes(c)}
                      onClick={() => toggleChip(includes, setIncludes, c)}
                      className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${
                        includes.includes(c) ? "border-gold bg-gold/15 text-gold" : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink-500"
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-bold text-ink-500">Exclusions (if any)</p>
                <div className="flex flex-wrap gap-1.5">
                  {EXCLUDE_CHIPS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={excludes.includes(c)}
                      onClick={() => toggleChip(excludes, setExcludes, c)}
                      className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${
                        excludes.includes(c) ? "border-gold bg-gold/15 text-gold" : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink-500"
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-bold text-ink-500">Workmanship warranty</p>
                <div className="filter-bar flex gap-1.5 overflow-x-auto pb-1">
                  {WARRANTY_OPTIONS.map((w) => (
                    <button
                      key={w}
                      type="button"
                      aria-pressed={warrantyDays === w}
                      onClick={() => setWarrantyDays(w)}
                      className="min-h-9 rounded-full px-3 text-xs font-bold"
                    >
                      {w === 0 ? "No warranty" : `${w} days`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between rounded-2xl bg-[rgb(var(--surface-muted))] px-4 py-3">
                <span className="text-sm font-bold text-ink-500">Itemised total</span>
                <span className="text-xl font-black text-gold">{ugx(itemisedTotal)}</span>
              </div>
            </div>
          ) : (
            <label className="field-box block rounded-2xl px-4 py-3">
              <span className="text-base font-bold text-ink-500">Your quote (UGX){job.service.type === "fix" && flags?.fixMinQuoteUgx ? ` · at least ${ugx(flags.fixMinQuoteUgx)}` : ""}</span>
              <input inputMode="numeric" value={quote} onChange={(e) => setQuote(e.target.value.replace(/\D/g, ""))} className="w-full border-0 bg-transparent p-0 text-lg font-medium text-ink outline-none" aria-label="Your quote in UGX" />
            </label>
          )}

          {job.status === "open" ? (
            <>
              <label className="field-box block rounded-2xl px-4 py-3">
                <span className="text-base font-bold text-ink-500">Minutes until you arrive</span>
                <input inputMode="numeric" value={eta} onChange={(e) => setEta(e.target.value.replace(/\D/g, ""))} className="w-full border-0 bg-transparent p-0 text-lg font-medium text-ink outline-none" aria-label="Minutes until you arrive" />
              </label>
              <label className="field-box block rounded-2xl px-4 py-3">
                <span className="text-base font-bold text-ink-500">Short note to customer (optional)</span>
                <input value={offerMsg} onChange={(e) => setOfferMsg(e.target.value)} maxLength={240} placeholder="e.g. Carrying OBD2 scanner & Toyota brake pads" className="w-full border-0 bg-transparent p-0 text-base font-medium text-ink outline-none" />
              </label>
              <button
                type="button"
                disabled={busy || !quoteNum || (job.service.type === "fix" && !!flags?.fixMinQuoteUgx && quoteNum < flags.fixMinQuoteUgx) || !!job.quotesFull}
                onClick={() =>
                  run(() =>
                    api.workOfferOnJob(job.id, {
                      priceUgx: quoteNum,
                      ...(eta ? { etaMinutes: Number(eta) } : {}),
                      ...(offerMsg.trim() ? { message: offerMsg.trim() } : {}),
                      quoteBreakdown: buildBreakdown(),
                    }),
                  )
                }
                className={btn}
              >
                {job.quotesFull ? "Quotes are full" : job.myOffer ? `Update quote (${ugx(quoteNum)})` : `Send quote (${ugx(quoteNum)})`}
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={busy || !quoteNum}
              onClick={() => run(() => api.workQuote(job.id, quoteNum, buildBreakdown()))}
              className={btn}
            >
              Send quote ({ugx(quoteNum)})
            </button>
          )}
        </section>
      )}

      {owner && job.status === "open" && (questions.length > 0 || job.myOffer) ? (
        <section className="home-card space-y-3 p-4" aria-label="Customer quote questions">
          <h2 className="flex items-center gap-2 text-base font-black text-ink">
            <MessageSquare className="h-5 w-5 text-gold" aria-hidden />
            Pre-booking Q&amp;A
          </h2>
          {questions.length === 0 ? (
            <p className="text-sm text-ink-500">If the customer asks a question about your quote before booking, it will appear here.</p>
          ) : (
            <div className="space-y-2">
              {questions.map((q) => (
                <div
                  key={q.id}
                  className={`rounded-2xl p-3 text-sm ${
                    q.senderKind === "provider" ? "bg-gold/15 text-ink" : "bg-[rgb(var(--surface-muted))] text-ink"
                  }`}
                >
                  <span className="block text-xs font-bold text-ink-500">{q.senderKind === "provider" ? "You" : "Customer"}</span>
                  <p>{q.body}</p>
                </div>
              ))}
            </div>
          )}
          {job.myOffer ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (qaReply.trim().length < 2 || busy) return;
                const body = qaReply.trim();
                setQaReply("");
                void run(() => api.workReplyOfferQuestion(job.id, body));
              }}
              className="field-box gap-2 px-3 py-2"
            >
              <input
                value={qaReply}
                onChange={(e) => setQaReply(e.target.value)}
                maxLength={400}
                placeholder="Reply about scope, parts or timing (no phone numbers)"
                className="min-w-0 flex-1 text-sm text-ink"
              />
              <button
                type="submit"
                disabled={busy || qaReply.trim().length < 2}
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gold text-ink-gold disabled:opacity-40"
                aria-label="Send reply"
              >
                <Send className="h-4 w-4" aria-hidden />
              </button>
            </form>
          ) : null}
        </section>
      ) : null}

      {job.status === "booked" && flags?.trackingEnabled && !job.arrivedAt && !laundry && (
        <button type="button" disabled={busy} onClick={() => run(() => api.workArrived(job.id))} className="w-full min-h-14 rounded-2xl border border-[var(--border-faint)] text-lg font-black text-ink transition active:scale-[0.98] disabled:opacity-50">I&apos;ve arrived</button>
      )}
      {job.status === "booked" && job.arrivedAt && <p className="text-base font-black text-green">Arrived. The customer knows.</p>}
      {job.status === "booked" && !laundry && <button type="button" disabled={busy} onClick={() => run(() => api.workStartJob(job.id))} className={btn}>Start job</button>}

      {laundry && <LaundryStages job={job} busy={busy} btn={btn} run={run} />}

      {revisions.length > 0 && !laundry ? (
        <section className="home-card space-y-2 p-4" aria-label="Scope revisions">
          <h2 className="text-sm font-black uppercase tracking-wider text-ink-500">Additional work (v2)</h2>
          {revisions.map((r) => (
            <div key={r.id} className="space-y-1 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-3 text-sm">
              <div className="flex items-center justify-between font-bold">
                <span>v{r.version} · +{ugx(r.extraUgx)}</span>
                <span className={r.status === "approved" ? "text-green" : "text-gold"}>
                  {r.status === "pending" ? "Awaiting customer approval" : r.status === "approved" ? "Approved & funded in escrow" : "Declined (stick to v1)"}
                </span>
              </div>
              <p className="text-ink-500">{r.reason}</p>
            </div>
          ))}
        </section>
      ) : null}

      {job.status === "in_progress" && !laundry && (
        <>
          {!hasPendingRevision ? (
            <section className="home-card space-y-3 p-4">
              {!showRevForm ? (
                <button
                  type="button"
                  onClick={() => setShowRevForm(true)}
                  className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-base font-bold text-ink"
                >
                  <Plus className="h-4 w-4 text-gold" aria-hidden /> Discovered extra parts/work? Propose v2
                </button>
              ) : (
                <div className="space-y-3">
                  <p className="text-base font-black text-ink">Propose additional on-site work (v2)</p>
                  <p className="text-xs text-ink-500">Customer approves and locks the extra funds in Peebee escrow before you proceed. Original v1 scope stays protected.</p>
                  <textarea
                    rows={2}
                    maxLength={400}
                    value={revReason}
                    onChange={(e) => setRevReason(e.target.value)}
                    placeholder="Explain what you found on inspection (e.g. worn tie-rod end needs replacing)"
                    className="w-full rounded-2xl border border-[var(--border-faint)] p-3 text-sm text-ink"
                  />
                  {revLines.map((rl, idx) => (
                    <div key={idx} className="grid grid-cols-[6rem_1fr_7rem] gap-2">
                      <select
                        value={rl.kind}
                        onChange={(e) => setRevLines(revLines.map((x, i) => (i === idx ? { ...x, kind: e.target.value as WorkQuoteItemKind } : x)))}
                        className="rounded-xl border border-[var(--border-faint)] px-2 py-2 text-xs font-bold text-ink"
                      >
                        <option value="parts">Parts</option>
                        <option value="labour">Labour</option>
                      </select>
                      <input
                        value={rl.label}
                        onChange={(e) => setRevLines(revLines.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))}
                        placeholder="Item name"
                        className="rounded-xl border border-[var(--border-faint)] px-3 py-2 text-sm text-ink"
                      />
                      <input
                        inputMode="numeric"
                        value={rl.unitUgx ? String(rl.unitUgx) : ""}
                        onChange={(e) => setRevLines(revLines.map((x, i) => (i === idx ? { ...x, unitUgx: Number(e.target.value.replace(/\D/g, "")) || 0 } : x)))}
                        placeholder="UGX"
                        className="rounded-xl border border-[var(--border-faint)] px-3 py-2 text-sm font-bold text-ink"
                      />
                    </div>
                  ))}
                  <div className="flex items-center justify-between">
                    <button type="button" onClick={() => setRevLines([...revLines, { label: "", kind: "parts", qty: 1, unitUgx: 0 }])} className="text-xs font-bold text-gold">
                      + Add line
                    </button>
                    <span className="text-sm font-black text-gold">Extra: {ugx(sumQuoteItems(revLines))}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => setShowRevForm(false)} className="min-h-12 rounded-2xl border border-[var(--border-faint)] text-sm font-bold text-ink">
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busy || revReason.trim().length < 5 || sumQuoteItems(revLines.filter((l) => l.label.trim() && l.unitUgx > 0)) <= 0}
                      onClick={() =>
                        run(async () => {
                          const clean = revLines.filter((l) => l.label.trim() && l.unitUgx > 0).map((l) => ({ ...l, label: l.label.trim() }));
                          await api.workProposeRevision(job.id, { reason: revReason.trim(), items: clean });
                          setShowRevForm(false);
                          setRevReason("");
                          setRevLines([{ label: "", kind: "parts", qty: 1, unitUgx: 0 }]);
                        })
                      }
                      className="min-h-12 rounded-2xl bg-gold text-sm font-black text-ink-gold disabled:opacity-50"
                    >
                      Send v2 for approval
                    </button>
                  </div>
                </div>
              )}
            </section>
          ) : null}

          <section className="home-card space-y-3 p-4">
            <div className="space-y-2">
              <p className="text-sm font-black uppercase tracking-wider text-ink-500">Completion checklist</p>
              {tradeChecklist.map((item) => {
                const on = checkedItems.includes(item);
                return (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setCheckedItems(on ? checkedItems.filter((x) => x !== item) : [...checkedItems, item])}
                    className={`flex w-full items-center gap-2.5 rounded-2xl border p-3 text-left text-sm font-semibold ${
                      on ? "border-gold bg-gold/10 text-ink" : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink-500"
                    }`}
                  >
                    {on ? <CheckSquare className="h-5 w-5 shrink-0 text-gold" aria-hidden /> : <Square className="h-5 w-5 shrink-0 text-ink-500" aria-hidden />}
                    <span>{item}</span>
                  </button>
                );
              })}
            </div>

            {job.service.type === "fix" ? (
              <label className="block space-y-1">
                <span className="text-sm font-bold text-ink-500">Parts fitted / serials / warranty note (optional)</span>
                <input
                  value={partsNote}
                  onChange={(e) => setPartsNote(e.target.value)}
                  maxLength={300}
                  placeholder="e.g. Fitted genuine Denso plugs & 4L Toyota 5W-30"
                  className="w-full rounded-2xl border border-[var(--border-faint)] px-3 py-2.5 text-sm font-medium text-ink"
                />
              </label>
            ) : null}

            <label className="block space-y-1">
              <span className="text-base font-bold text-ink-500">Handover note for the customer (optional)</span>
              <textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className="w-full resize-none rounded-2xl border border-[var(--border-faint)] text-base font-medium text-ink outline-none" />
            </label>
            {job.service.type === "fix" && flags?.fixFinishCodeRequired !== false && (
              <label className="field-box block rounded-2xl px-4 py-3">
                <span className="text-base font-bold text-ink-500">Finish code from the customer</span>
                <input inputMode="numeric" autoComplete="one-time-code" maxLength={4} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 4))} className="w-full border-0 bg-transparent p-0 text-3xl font-black tracking-widest text-ink outline-none" aria-label="Finish code" />
              </label>
            )}
            <button
              type="button"
              disabled={busy || (job.service.type === "fix" && flags?.fixFinishCodeRequired !== false && code.length !== 4)}
              onClick={() =>
                run(() =>
                  api.workCompleteJob(job.id, note.trim() || undefined, code || undefined, {
                    ...(checkedItems.length > 0 ? { checklist: checkedItems } : {}),
                    ...(partsNote.trim() ? { partsNote: partsNote.trim() } : {}),
                  }),
                )
              }
              className={btn}
            >
              Mark as finished
            </button>
          </section>
        </>
      )}

      {job.status === "completed" && <p className="text-base font-medium text-ink-500">Finished. Paid when the customer confirms{job.confirmBy ? `, or automatically ${whenLabel(job.confirmBy)}` : ""}.</p>}
      {job.status === "settled" && <p className="text-base font-black text-green">Paid out to your wallet.</p>}

      {flags?.trackingEnabled && !laundry && <ShareLocation jobId={job.id} active={["booked", "in_progress"].includes(job.status)} />}
      {flags?.photosEnabled && <JobPhotos jobId={job.id} canAdd={["booked", "in_progress", "completed"].includes(job.status)} maxPhotos={flags.maxPhotosPerJob} />}
      {flags?.chatEnabled && job.status !== "open" && <div id="chat" />}
      {flags?.chatEnabled && job.status !== "open" && <JobChat jobId={job.id} canSend={["assigned", "quoted", "booked", "in_progress", "completed", "disputed"].includes(job.status)} />}

      {owner && ["assigned", "quoted", "booked"].includes(job.status) && (
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            if (!confirm("Cancel this job? It may be offered to another provider, or the customer refunded.")) return;
            setBusy(true);
            setError(null);
            try {
              await api.workProviderCancel(job.id);
              // The job is no longer yours, so there is nothing left to show here.
              router.push("/jobs");
            } catch (err) {
              setError(errorMessage(err));
              setBusy(false);
              await load();
            }
          }}
          className="w-full min-h-14 rounded-2xl border border-red-500/40 text-lg font-black text-red-600 transition active:scale-[0.98] disabled:opacity-50"
        >
          Cancel job
        </button>
      )}
    </div>
  );
}

function QuoteClock({ expiresAt, now }: { expiresAt: string; now: number }) {
  const left = parseDbTime(expiresAt).getTime() - now;
  if (left <= 0) return <p className="text-lg font-bold text-ink" role="status">The quote window has closed.</p>;
  const mins = Math.floor(left / 60_000);
  const secs = Math.floor((left % 60_000) / 1000);
  return <p className="text-lg font-bold text-ink" role="timer">{mins}:{String(secs).padStart(2, "0")} left to quote</p>;
}

function VoiceNote({ jobId }: { jobId: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;
    api.workVoiceBlob(jobId).then((blob) => {
      if (cancelled) return;
      url = URL.createObjectURL(blob);
      setSrc(url);
    }).catch(() => { if (!cancelled) setError("The voice note couldn't be played. Try again."); });
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [jobId]);
  return (
    <section className="home-card space-y-2 p-4">
      <h2 className="text-base font-black uppercase tracking-wider text-ink-500">Voice note</h2>
      {error ? <p className="text-base font-bold text-red-600" role="alert">{error}</p> : null}
      {src ? <audio controls src={src} className="w-full" /> : !error ? <p className="text-base text-ink-500">Loading the voice note…</p> : null}
    </section>
  );
}

type ManualStage = "received" | "washing" | "ready" | "delivery_requested" | "out_for_delivery" | "delivered";
const STAGE_STEPS: { from: string; to: ManualStage; label: string; hint: string }[] = [
  { from: "booked", to: "received", label: "Bags received", hint: "Confirm when the bags arrive." },
  { from: "received", to: "washing", label: "Start washing", hint: "Check the bags first. Anything outside the bag policy can be flagged." },
  { from: "washing", to: "ready", label: "Packed back in the bags", hint: "Pack the clean clothes back into the same bags they came in." },
  { from: "ready", to: "delivery_requested", label: "Request delivery", hint: "A Peebee rider is sent to collect the bags and take them home." },
  { from: "delivery_requested", to: "out_for_delivery", label: "Handed to rider", hint: "Tap when the rider has the bags." },
];

/** Laundry, like a food order: riders carry the customer's bags both ways. One button for each stage the customer follows. */
function LaundryStages({ job, busy, btn, run }: { job: WorkJob; busy: boolean; btn: string; run: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [pin, setPin] = useState("");
  const l = job.laundry!;
  if (!["booked", "in_progress"].includes(job.status)) return null;
  const check = `/jobs/${encodeURIComponent(job.id)}/bag-check`;
  const noBag = l.hasApprovedBag === false;
  const unwashed = l.policy?.kind === "counter" && l.policy.status === "return_as_is";
  const bagBadge = l.hasApprovedBag == null ? null : (
    <p className={`home-card p-4 text-base font-bold ${noBag ? "text-ink" : "text-ink-500"}`}>
      {noBag ? "No Peebee bag. You can send a new price after you check the laundry." : "Sent in approved Peebee bags."}
    </p>
  );
  if (l.stage === "received" && l.policy?.status === "awaiting_approval") {
    return l.policy.kind === "counter"
      ? <p role="status" className="home-card p-4 text-base font-bold text-ink">Waiting for the customer to approve the new price of {ugx(l.goodsUgx + l.policy.extraUgx)}, or to have the laundry returned unwashed.</p>
      : <p role="status" className="home-card p-4 text-base font-bold text-ink">Waiting for the customer to approve {ugx(l.policy.extraUgx)} for items outside the bag policy, or to have them returned as they are.</p>;
  }
  if (l.stage === "received" && unwashed) {
    return (
      <section className="space-y-3">
        <p className="text-base font-medium text-ink-500">The customer asked for the laundry back unwashed. Pack it back in the bags.</p>
        <button type="button" disabled={busy} onClick={() => run(() => api.workLaundryStage(job.id, "ready"))} className={btn}>Packed back in the bags</button>
      </section>
    );
  }
  if (l.stage === "out_for_delivery") {
    // With a rider leg, the customer's handover PIN marks it delivered and pays you; without one, you mark it.
    return l.legs?.delivery
      ? <p className="home-card p-4 text-base font-medium text-ink-500">On its way. You&apos;re paid when the customer receives the bags.</p>
      : <button type="button" disabled={busy} onClick={() => run(() => api.workLaundryStage(job.id, "delivered"))} className={btn}>Delivered</button>;
  }
  const next = STAGE_STEPS.find((s) => s.from === l.stage);
  if (!next) return null;
  const pickup = l.legs?.pickup;
  const pickupDone = pickup && ["Handover", "Settle"].includes(pickup.stage);
  const needsCode = next.to === "received" && !!pickup && !pickupDone;
  const riderOnTheWay = needsCode && !["Deliver", "Arrived", "PickedUp"].includes(pickup.stage);
  return (
    <section className="space-y-3">
      {["booked", "received"].includes(l.stage) ? bagBadge : null}
      <p className="text-base font-medium text-ink-500">{
        needsCode
          ? (riderOnTheWay
            ? "A rider is bringing the bags. When they arrive, ask for the 4-digit code and confirm."
            : "Ask the rider for the 4-digit code, then confirm the bags arrived.")
          : next.hint
      }{l.policy?.status === "return_as_is" && l.stage === "received" ? " The flagged items go back as they are." : ""}</p>
      {needsCode ? (
        <>
          <label htmlFor="laundry-receive-pin" className="block text-base font-bold text-ink">Receive code</label>
          <input
            id="laundry-receive-pin"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={4}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
            placeholder="1234"
            className="min-h-14 w-full rounded-2xl border border-[var(--border-faint)] px-4 text-center text-2xl font-bold tracking-[0.4em] outline-none focus:border-gold"
          />
          <button type="button" disabled={busy || pin.length !== 4 || riderOnTheWay} onClick={() => run(() => api.workLaundryStage(job.id, "received", pin))} className={btn}>Bags received</button>
        </>
      ) : (
        <button type="button" disabled={busy} onClick={() => run(() => api.workLaundryStage(job.id, next.to))} className={btn}>{next.label}</button>
      )}
      {l.stage === "received" && l.policy?.status === "none" ? (
        noBag
          ? <Link href={`/jobs/${encodeURIComponent(job.id)}/counter`} className="flex min-h-14 w-full items-center justify-center rounded-2xl border border-[var(--border-faint)] text-lg font-black text-ink">Send a new price</Link>
          : <Link href={check} className="flex min-h-14 w-full items-center justify-center rounded-2xl border border-[var(--border-faint)] text-lg font-black text-ink">Doesn&apos;t fit bag policy</Link>
      ) : null}
    </section>
  );
}
