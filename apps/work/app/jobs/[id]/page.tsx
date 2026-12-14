"use client";

import { providerHosted } from "@peebee/shared/provider-path";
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
import { Bookmark, Car, Check, ChevronDown, ChevronLeft, CircleCheck, Flame, MessageSquare, Phone, Plus, Rocket, Send, ShieldCheck, Timer, Trash2, Wrench } from "lucide-react";
import { ActionBar, Banner, CardHead, Field } from "../../../components/ui/WorkUI";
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

  if (!job) return error ? <Banner tone="err">{error}</Banner> : <p className="pv-card pv-empty-state">Loading…</p>;

  const owner = role === "owner";
  const btn = "pv-button pv-button--primary pv-button--block";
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

  const showComposer =
    owner && ((job.status === "open" && job.matchingMode === "customer_picks" && job.pricingMode === "quote") || (job.status === "assigned" && job.pricingMode === "quote"));
  const showFinish = job.status === "in_progress" && !laundry;
  const finishCodeNeeded = job.service.type === "fix" && flags?.fixFinishCodeRequired !== false;
  const offerDisabled = busy || !quoteNum || (job.service.type === "fix" && !!flags?.fixMinQuoteUgx && quoteNum < flags.fixMinQuoteUgx) || !!job.quotesFull;
  const sendOffer = () =>
    run(() =>
      api.workOfferOnJob(job.id, {
        priceUgx: quoteNum,
        ...(eta ? { etaMinutes: Number(eta) } : {}),
        ...(offerMsg.trim() ? { message: offerMsg.trim() } : {}),
        quoteBreakdown: buildBreakdown(),
      }),
    );
  const finish = () =>
    run(() =>
      api.workCompleteJob(job.id, note.trim() || undefined, code || undefined, {
        ...(checkedItems.length > 0 ? { checklist: checkedItems } : {}),
        ...(partsNote.trim() ? { partsNote: partsNote.trim() } : {}),
      }),
    );
  const hasTags = job.boosted || (job.urgentBonusUgx ?? 0) > 0 || job.calloutGuaranteed;

  return (
    <div className={providerHosted ? "wk-screen pz-page wk-job-detail" : "wk-screen"} style={providerHosted ? undefined : { gap: 18 }}>
      <div className="wk-job-aside">
      <div className="wk-stack" style={{ gap: 10 }}>
        <Link href="/jobs" className="pv-back">
          <ChevronLeft className="h-5 w-5" aria-hidden /> Jobs
        </Link>
        {hasTags ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {job.boosted ? (
              <span className="pv-badge pv-badge--solid">
                <Rocket className="h-3.5 w-3.5" aria-hidden />
                {job.boostTier === "wide_invite" ? "Wide-Net Priority" : "Priority"}
              </span>
            ) : null}
            {(job.urgentBonusUgx ?? 0) > 0 ? (
              <span className="pv-badge pv-badge--gold">
                <Flame className="h-3.5 w-3.5" aria-hidden />
                +{ugx(job.urgentBonusUgx ?? 0)} express bonus
              </span>
            ) : null}
            {job.calloutGuaranteed ? (
              <span className="pv-badge pv-badge--gold">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
                Call-out Protected
              </span>
            ) : null}
          </div>
        ) : null}
        <div className="flex items-start justify-between gap-2">
          <h1 className="pv-title min-w-0" style={{ marginTop: 0, fontSize: 28 }}>
            {fix?.subserviceName ? `${job.service.name}: ${fix.subserviceName}` : `${job.service.name}${job.quantity > 1 ? ` × ${job.quantity}` : ""}`}
          </h1>
          <div className="flex shrink-0 items-center gap-1.5 pt-1">
            {owner && job.status === "open" ? (
              <button
                type="button"
                aria-pressed={Boolean(job.savedByMe)}
                aria-label={job.savedByMe ? "Unsave job" : "Save job"}
                onClick={() => void run(() => api.workToggleSavedJob(job.id))}
                className="pv-icon-button"
              >
                <Bookmark className="h-[18px] w-[18px]" aria-hidden />
              </button>
            ) : null}
            <StatusBadge status={job.status} />
          </div>
        </div>
      </div>

      {error && <Banner tone="err">{error}</Banner>}

      <section className="pv-card pv-card--pad pv-card--stack wk-dl" style={{ gap: 8 }}>
        {job.address ? (
          <p><b>Where: </b>{job.address}{job.area && job.area !== job.address ? ` (${job.area})` : ""}</p>
        ) : (
          <p>
            <b>Area: </b>
            {job.area || "Nearby area"}
            {job.distanceKm != null ? ` · about ${job.distanceKm} km away` : ""}
            <span className="block text-[14.5px]">Exact address is shared once the customer picks your quote.</span>
          </p>
        )}
        <p><b>When: </b>{fix?.scheduledLabel || whenLabel(job.scheduledFor)}</p>
        {job.details && !fix && <p><b>Details: </b>{job.details}</p>}
        {job.pricingMode === "quote" && job.priceUgx === 0
          ? <p><b>Call-out fee: </b>{ugx(job.calloutFeeUgx)}</p>
          : <p><b>You earn: </b>{ugx(estimatedEarnings(job))} <span>({ugx(job.priceUgx)} less {job.commissionPercent}%{(job.urgentBonusUgx ?? 0) > 0 ? ` + ${ugx(job.urgentBonusUgx ?? 0)} bonus` : ""})</span></p>}
        {job.workerName && <p><b>Assigned to: </b>{job.workerName}</p>}
        {job.customer && (
          <p className="flex flex-wrap items-center gap-1.5">
            <b>Customer: </b>{job.customer.name}
            {job.customer.phone && <a href={`tel:${job.customer.phone}`} className="ml-1 inline-flex min-h-[36px] items-center gap-1 font-extrabold wk-gold-text"><Phone className="h-4 w-4" aria-hidden />{providerHosted ? "Call customer" : job.customer.phone}</a>}
          </p>
        )}
        {job.disputeReason && <p style={{ color: "var(--wk-danger)" }}><b style={{ color: "inherit" }}>Reported problem: </b>{job.disputeReason}</p>}
      </section>
      </div>
      <div className="wk-job-main">

      {fix ? (
        <section className="pv-card pv-card--pad pv-card--stack" aria-label="Customer technical brief">
          <div className="wk-sh">
            <h2 className="wk-sh-title">Technical brief</h2>
            {fix.subserviceGroup === "roadside" ? <span className="pv-badge pv-badge--ink">Urgent Roadside</span> : null}
          </div>

          {vehicleText ? (
            <div className="wk-tile-muted flex items-start gap-3">
              <Car className="mt-0.5 h-6 w-6 shrink-0 wk-gold-text" aria-hidden />
              <div>
                <p className="text-[17px] font-extrabold">{vehicleText}</p>
                {fix.vehicle?.drivable && fix.vehicle.drivable !== "not_sure" ? (
                  <p className="text-[14.5px] font-medium" style={{ color: "var(--wk-ink5)" }}>
                    Drivability: {fix.vehicle.drivable === "no" ? "Immobilised / won't move" : fix.vehicle.drivable === "limp" ? "Starts / limps with fault" : "Drivable"}
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          {fix.answers.length > 0 ? (
            <dl className="grid grid-cols-2 gap-2.5">
              {fix.answers.map((a) => (
                <div key={`${a.question}-${a.answer}`} className="wk-tile-muted">
                  <dt className="text-[13.5px] font-semibold leading-snug" style={{ color: "var(--wk-ink5)" }}>{a.question}</dt>
                  <dd className="text-[16px] font-extrabold">{a.answer}</dd>
                </div>
              ))}
            </dl>
          ) : null}

          {fix.partsPolicy && PARTS_POLICY_COPY[fix.partsPolicy] ? (
            <p className="flex items-center gap-2.5 text-[16px] font-bold">
              <Wrench className="h-5 w-5 shrink-0 wk-gold-text" aria-hidden />
              {PARTS_POLICY_COPY[fix.partsPolicy]}
            </p>
          ) : null}

          {fix.utilities ? (
            <p className="text-[14.5px] font-medium" style={{ color: "var(--wk-ink5)" }}>
              Site utilities: Water ({fix.utilities.water === "provider" ? "Bring water" : fix.utilities.water === "customer" ? "On site" : "N/A"}) · Power ({fix.utilities.power === "provider" ? "Bring generator/power" : fix.utilities.power === "customer" ? "UMEME/Yaka on site" : "N/A"})
            </p>
          ) : null}

          {fix.accessNotes ? <p className="text-[16px]"><b>Site access: </b>{fix.accessNotes}</p> : null}
          {fix.note ? <p className="text-[16px]"><b>Customer note: </b>{fix.note}</p> : null}

          {fix.priceGuide ? (
            <div className="wk-guide">
              <b>Kampala market labour benchmark ({fix.priceGuide.unitLabel})</b>
              <p className="mt-0.5">
                Typical range: <strong>{ugx(fix.priceGuide.minUgx)} – {ugx(fix.priceGuide.maxUgx)}</strong> (avg {ugx(fix.priceGuide.avgUgx)})
              </p>
            </div>
          ) : null}
        </section>
      ) : null}

      {owner && staff.length > 0 && ["assigned", "booked"].includes(job.status) && (
        <section className="pv-card pv-card--pad pv-card--stack">
          <Field label="Assign to a team member">
            <select defaultValue="" disabled={busy} onChange={(e) => e.target.value && run(() => api.workAssignWorker(job.id, e.target.value))}>
              <option value="" disabled>Choose…</option>
              {staff.map((m) => <option key={m.user_id} value={m.user_id}>{m.name}</option>)}
            </select>
          </Field>
        </section>
      )}

      {job.hasVoiceNote ? <VoiceNote jobId={job.id} /> : null}

      {showComposer && (
        <>
          <section className="pv-card pv-card--pad pv-card--stack">
            {job.status === "open" && job.expiresAt ? <QuoteClock expiresAt={job.expiresAt} now={now} /> : null}
            {job.quotesFull ? <p className="text-[17px] font-bold" role="status">Quotes are full.</p> : null}

            <div className="filter-bar pv-tabs" role="tablist" aria-label="Quote style">
              <button type="button" role="tab" aria-selected={quoteMode === "itemised"} onClick={() => setQuoteMode("itemised")}>
                Itemised (Wins 2× more)
              </button>
              <button type="button" role="tab" aria-selected={quoteMode === "quick"} onClick={() => setQuoteMode("quick")}>
                Quick Total
              </button>
            </div>

            {quoteMode === "itemised" ? (
              <>
                <div className="wk-stack">
                  {lines.map((line, idx) => (
                    <div key={idx} className="wk-line">
                      <div className="wk-line-top">
                        <label className="pv-field-box wk-select">
                          <select
                            value={line.kind}
                            onChange={(e) => setLines(lines.map((l, i) => (i === idx ? { ...l, kind: e.target.value as WorkQuoteItemKind } : l)))}
                            aria-label="Line type"
                          >
                            <option value="labour">Labour</option>
                            <option value="parts">Parts</option>
                            <option value="fee">Call-out / Fee</option>
                          </select>
                          <ChevronDown className="h-4 w-4" aria-hidden />
                        </label>
                        {lines.length > 1 ? (
                          <button
                            type="button"
                            aria-label="Remove line"
                            onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                            className="wk-del"
                          >
                            <Trash2 className="h-5 w-5" aria-hidden />
                          </button>
                        ) : null}
                      </div>
                      <Field label="Item" className="sm">
                        <input
                          value={line.label}
                          onChange={(e) => setLines(lines.map((l, i) => (i === idx ? { ...l, label: e.target.value } : l)))}
                          placeholder="e.g. Brake pads (front pair)"
                          aria-label="Item name"
                        />
                      </Field>
                      <div className="wk-inline">
                        <label className="pv-field">
                          <span>Qty</span>
                          <input
                            inputMode="numeric"
                            value={String(line.qty)}
                            onChange={(e) => setLines(lines.map((l, i) => (i === idx ? { ...l, qty: Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1) } : l)))}
                            aria-label="Quantity"
                          />
                        </label>
                        <label className="pv-field">
                          <span>UGX</span>
                          <input
                            inputMode="numeric"
                            value={line.unitUgx ? String(line.unitUgx) : ""}
                            onChange={(e) => setLines(lines.map((l, i) => (i === idx ? { ...l, unitUgx: Number(e.target.value.replace(/\D/g, "")) || 0 } : l)))}
                            placeholder="0"
                            aria-label="Unit price in UGX"
                          />
                        </label>
                      </div>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => setLines([...lines, { label: "", kind: "parts", qty: 1, unitUgx: 0 }])}
                    className="pv-link"
                  >
                    <Plus className="h-5 w-5" strokeWidth={2.8} aria-hidden /> Add parts or labour line
                  </button>
                </div>

                <div className="wk-stack" style={{ gap: 8 }}>
                  <p className="pv-label">What&apos;s included</p>
                  <div className="pv-pills">
                    {INCLUDE_CHIPS.map((c) => (
                      <button key={c} type="button" aria-pressed={includes.includes(c)} onClick={() => toggleChip(includes, setIncludes, c)} className="pv-pill pv-pill--sm">
                        {c}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="wk-stack" style={{ gap: 8 }}>
                  <p className="pv-label">Exclusions (if any)</p>
                  <div className="pv-pills">
                    {EXCLUDE_CHIPS.map((c) => (
                      <button key={c} type="button" aria-pressed={excludes.includes(c)} onClick={() => toggleChip(excludes, setExcludes, c)} className="pv-pill pv-pill--sm">
                        {c}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="wk-stack" style={{ gap: 8 }}>
                  <p className="pv-label">Workmanship warranty</p>
                  <div className="pv-pills">
                    {WARRANTY_OPTIONS.map((w) => (
                      <button key={w} type="button" aria-pressed={warrantyDays === w} onClick={() => setWarrantyDays(w)} className={`pv-pill pv-pill--sm ${warrantyDays === w ? "fill" : ""}`}>
                        {w === 0 ? "No warranty" : `${w} days`}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="wk-total">
                  <span>Itemised total</span>
                  <b>{ugx(itemisedTotal)}</b>
                </div>
              </>
            ) : (
              <Field label={`Your quote (UGX)${job.service.type === "fix" && flags?.fixMinQuoteUgx ? ` · at least ${ugx(flags.fixMinQuoteUgx)}` : ""}`}>
                <input inputMode="numeric" value={quote} onChange={(e) => setQuote(e.target.value.replace(/\D/g, ""))} aria-label="Your quote in UGX" />
              </Field>
            )}
          </section>

          {job.status === "open" ? (
            <div className="wk-stack">
              <Field label="Minutes until you arrive">
                <input inputMode="numeric" value={eta} onChange={(e) => setEta(e.target.value.replace(/\D/g, ""))} aria-label="Minutes until you arrive" />
              </Field>
              <Field label="Short note to customer (optional)">
                <input value={offerMsg} onChange={(e) => setOfferMsg(e.target.value)} maxLength={240} placeholder="e.g. Carrying OBD2 scanner & Toyota brake pads" />
              </Field>
            </div>
          ) : null}
        </>
      )}

      {owner && job.status === "open" && (questions.length > 0 || job.myOffer) ? (
        <section className="pv-card pv-card--pad pv-card--stack" aria-label="Customer quote questions">
          <CardHead icon={<MessageSquare className="h-5 w-5" aria-hidden />} title="Pre-booking Q&A" />
          {questions.length === 0 ? (
            <p className="wk-cap">If the customer asks a question about your quote before booking, it will appear here.</p>
          ) : (
            <div className="flex flex-col gap-2.5">
              {questions.map((q) => (
                <div key={q.id} className={`wk-bub ${q.senderKind === "provider" ? "you" : "them"}`}>
                  <small>{q.senderKind === "provider" ? "You" : "Customer"}</small>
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
              className="pv-field-box"
            >
              <input
                value={qaReply}
                onChange={(e) => setQaReply(e.target.value)}
                maxLength={400}
                placeholder="Reply about scope, parts or timing (no phone numbers)"
                aria-label="Reply to the customer"
                style={{ fontSize: 15 }}
              />
              <button type="submit" disabled={busy || qaReply.trim().length < 2} className="wk-send" aria-label="Send reply">
                <Send className="h-[18px] w-[18px]" aria-hidden />
              </button>
            </form>
          ) : null}
        </section>
      ) : null}

      {job.status === "booked" && flags?.trackingEnabled && !job.arrivedAt && !laundry && (
        <button type="button" disabled={busy} onClick={() => run(() => api.workArrived(job.id))} className="pv-button pv-button--block">I&apos;ve arrived</button>
      )}
      {job.status === "booked" && job.arrivedAt && <Banner tone="good">Arrived. The customer knows.</Banner>}
      {job.status === "booked" && !laundry && <button type="button" disabled={busy} onClick={() => run(() => api.workStartJob(job.id))} className={btn}>Start job</button>}

      {laundry && <LaundryStages job={job} busy={busy} btn={btn} run={run} />}

      {revisions.length > 0 && !laundry ? (
        <section className="pv-card pv-card--pad pv-card--stack" aria-label="Scope revisions">
          <h2 className="wk-sh-title">Additional work (v2)</h2>
          {revisions.map((r) => (
            <div key={r.id} className="wk-line" style={{ gap: 6 }}>
              <div className="flex flex-col gap-0.5 text-[16px] font-extrabold">
                <span>v{r.version} · +{ugx(r.extraUgx)}</span>
                <span className="text-[14.5px]" style={{ color: r.status === "approved" ? "var(--wk-green)" : "var(--wk-goldtext)" }}>
                  {r.status === "pending" ? "Awaiting customer approval" : r.status === "approved" ? "Approved & funded in escrow" : "Declined (stick to v1)"}
                </span>
              </div>
              <p className="wk-cap">{r.reason}</p>
            </div>
          ))}
        </section>
      ) : null}

      {showFinish && (
        <>
          {!hasPendingRevision ? (
            <section className="pv-card pv-card--pad pv-card--stack">
              {!showRevForm ? (
                <button type="button" onClick={() => setShowRevForm(true)} className="pv-link">
                  <Plus className="h-5 w-5" strokeWidth={2.8} aria-hidden /> Discovered extra parts/work? Propose v2
                </button>
              ) : (
                <div className="wk-stack">
                  <p className="text-[17px] font-[750]">Propose additional on-site work (v2)</p>
                  <p className="wk-cap">Customer approves and locks the extra funds in Peebee escrow before you proceed. Original v1 scope stays protected.</p>
                  <Field label="What you found" textarea>
                    <textarea
                      rows={2}
                      maxLength={400}
                      value={revReason}
                      onChange={(e) => setRevReason(e.target.value)}
                      placeholder="Explain what you found on inspection (e.g. worn tie-rod end needs replacing)"
                    />
                  </Field>
                  {revLines.map((rl, idx) => (
                    <div key={idx} className="wk-line">
                      <label className="pv-field-box wk-select" style={{ alignSelf: "flex-start" }}>
                        <select
                          value={rl.kind}
                          onChange={(e) => setRevLines(revLines.map((x, i) => (i === idx ? { ...x, kind: e.target.value as WorkQuoteItemKind } : x)))}
                          aria-label="Line type"
                        >
                          <option value="parts">Parts</option>
                          <option value="labour">Labour</option>
                        </select>
                        <ChevronDown className="h-4 w-4" aria-hidden />
                      </label>
                      <Field label="Item" className="sm">
                        <input
                          value={rl.label}
                          onChange={(e) => setRevLines(revLines.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))}
                          placeholder="Item name"
                          aria-label="Item name"
                        />
                      </Field>
                      <div className="wk-inline" style={{ gridTemplateColumns: "1fr" }}>
                        <label className="pv-field">
                          <span>UGX</span>
                          <input
                            inputMode="numeric"
                            value={rl.unitUgx ? String(rl.unitUgx) : ""}
                            onChange={(e) => setRevLines(revLines.map((x, i) => (i === idx ? { ...x, unitUgx: Number(e.target.value.replace(/\D/g, "")) || 0 } : x)))}
                            placeholder="0"
                            aria-label="Price in UGX"
                          />
                        </label>
                      </div>
                    </div>
                  ))}
                  <div className="wk-sh">
                    <button type="button" onClick={() => setRevLines([...revLines, { label: "", kind: "parts", qty: 1, unitUgx: 0 }])} className="pv-link" style={{ fontSize: 15 }}>
                      + Add line
                    </button>
                    <b className="text-[16px] wk-gold-text">Extra: {ugx(sumQuoteItems(revLines))}</b>
                  </div>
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
                    className="pv-button pv-button--primary pv-button--block sm"
                  >
                    Send v2 for approval
                  </button>
                  <button type="button" onClick={() => setShowRevForm(false)} className="pv-button pv-button--block">
                    Cancel
                  </button>
                </div>
              )}
            </section>
          ) : null}

          <section className="pv-card pv-card--pad pv-card--stack">
            <h2 className="wk-sh-title">Completion checklist</h2>
            <div className="wk-stack" style={{ gap: 8 }}>
              {tradeChecklist.map((item) => {
                const on = checkedItems.includes(item);
                return (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setCheckedItems(on ? checkedItems.filter((x) => x !== item) : [...checkedItems, item])}
                    className="select-card wk-svc"
                    style={{ alignItems: "center" }}
                  >
                    <b style={{ fontSize: 15.5 }}>{item}</b>
                    <span className="wk-check" aria-hidden>{on && <Check className="h-[15px] w-[15px]" strokeWidth={3.4} />}</span>
                  </button>
                );
              })}
            </div>

            {job.service.type === "fix" ? (
              <Field label="Parts fitted / serials / warranty note (optional)">
                <input
                  value={partsNote}
                  onChange={(e) => setPartsNote(e.target.value)}
                  maxLength={300}
                  placeholder="e.g. Fitted genuine Denso plugs & 4L Toyota 5W-30"
                />
              </Field>
            ) : null}

            <Field label="Handover note for the customer (optional)" textarea>
              <textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </section>
          {finishCodeNeeded && (
            <section className="pv-card pv-card--pad pv-card--stack">
              <Field label="Finish code from the customer">
                <input inputMode="numeric" autoComplete="one-time-code" maxLength={4} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 4))} className="wk-code" aria-label="Finish code" />
              </Field>
            </section>
          )}
        </>
      )}

      {job.status === "completed" && <p className="text-[16px] font-medium" style={{ color: "var(--wk-ink5)" }}>Finished. Paid when the customer confirms{job.confirmBy ? `, or automatically ${whenLabel(job.confirmBy)}` : ""}.</p>}
      {job.status === "settled" && <Banner tone="good">Paid out to your wallet.</Banner>}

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
          className="pv-button pv-button--danger pv-button--block"
        >
          Cancel job
        </button>
      )}

      {showComposer ? (
        <ActionBar onBack={() => router.back()}>
          {job.status === "open" ? (
            <button type="button" disabled={offerDisabled} onClick={sendOffer} className="wk-act">
              {job.quotesFull ? "Quotes are full" : job.myOffer ? `Update quote (${ugx(quoteNum)})` : `Send quote (${ugx(quoteNum)})`}
            </button>
          ) : (
            <button type="button" disabled={busy || !quoteNum} onClick={() => run(() => api.workQuote(job.id, quoteNum, buildBreakdown()))} className="wk-act">
              Send quote ({ugx(quoteNum)})
            </button>
          )}
        </ActionBar>
      ) : showFinish ? (
        <ActionBar onBack={() => router.back()}>
          <button type="button" disabled={busy || (finishCodeNeeded && code.length !== 4)} onClick={finish} className="wk-act">
            Mark as finished <CircleCheck className="h-[22px] w-[22px]" strokeWidth={2.4} aria-hidden />
          </button>
        </ActionBar>
      ) : null}
      </div>
    </div>
  );
}

function QuoteClock({ expiresAt, now }: { expiresAt: string; now: number }) {
  const left = parseDbTime(expiresAt).getTime() - now;
  if (left <= 0) return <p className="text-[17px] font-bold" role="status">The quote window has closed.</p>;
  const mins = Math.floor(left / 60_000);
  const secs = Math.floor((left % 60_000) / 1000);
  return (
    <p className="wk-row text-[17px] font-extrabold" style={{ gap: 8 }} role="timer">
      <Timer className="h-5 w-5 wk-gold-text" aria-hidden />
      {mins}:{String(secs).padStart(2, "0")} left to quote
    </p>
  );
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
    <section className="pv-card pv-card--pad pv-card--stack">
      <h2 className="wk-sh-title">Voice note</h2>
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
