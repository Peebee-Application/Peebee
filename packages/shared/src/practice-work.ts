/**
 * Hive (Peebee Work: Clean, Laundry, Fix) in practice mode: a browser-local
 * stand-in for /v1/work. It serves the real seeded catalogue and prices,
 * sample nearby-provider pins, and keeps practice bookings in localStorage.
 * Nothing here books a real provider, holds real money or contacts anyone.
 */

import { DEFAULT_FIX_TRADES } from "./fix-trades.js";
import { practiceWalletRefund, practiceWalletSpend } from "./practice-wallet.js";
import { practiceModuleOn } from "./modules.js";
import { DEFAULT_CLEAN_UTILITY_FEES, DEFAULT_TRADE_BLUEPRINTS, DEFAULT_WORK_BOOST_CONFIG, readWorkFixUpfront, workFixUpfrontMatches, workFixUpfrontTotal } from "./work-blueprints.js";

type Json = Record<string, any>;
const KEY = "peebee_practice_work_v1";
const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const err = (status: number, error: string, message: string) => ok({ error, message }, status);
const iso = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString();

type Svc = [id: string, type: "clean" | "laundry" | "fix", category: string, name: string, description: string, mode: "fixed" | "quote", unit: string, price: number, callout: number, max?: number];
/** Same ids, names and prices as the seeded catalogue (migrations 0098/0099/0187). */
export const PRACTICE_WORK_SERVICES: Svc[] = [
  ["wsv_clean_house_standard", "clean", "house", "Standard home clean", "Dusting, floors, kitchen and bathrooms, per bedroom", "fixed", "bedroom", 35000, 0, 10],
  ["wsv_clean_house_deep", "clean", "house", "Deep home clean", "Top-to-bottom clean including appliances and windows, per bedroom", "fixed", "bedroom", 60000, 0, 10],
  ["wsv_clean_move", "clean", "house", "Move-in / move-out clean", "Empty home, priced after the provider looks", "quote", "job", 0, 10000],
  ["wsv_clean_office", "clean", "office", "Office clean", "Desks, floors, kitchenette and washrooms", "fixed", "50 m² block", 80000, 0, 20],
  ["wsv_clean_car_wash", "clean", "car", "Car wash (inside and out)", "At your home or office", "fixed", "car", 25000, 0, 5],
  ["wsv_clean_sofa", "clean", "household", "Sofa / upholstery cleaning", "Shampoo and extraction", "fixed", "seat", 15000, 0, 12],
  ["wsv_clean_fumigation_home", "clean", "fumigation", "Home fumigation (cockroaches & bedbugs)", "Licensed indoor & perimeter pest treatment, per bedroom", "fixed", "bedroom", 60000, 0, 10],
  ["wsv_clean_fumigation_termites", "clean", "fumigation", "Termite, rodent & bee control", "Targeted compound, roof or ant-hill treatment; priced after inspection", "quote", "job", 0, 15000],
  ["wsv_clean_compound_slash", "clean", "compound", "Compound slashing, edging & sweeping", "Lawn mowing / brush-cutter slashing & sweeping per standard 50×100 ft plot", "fixed", "plot", 45000, 0, 6],
  ["wsv_clean_hedge_garden", "clean", "compound", "Hedge trimming & flower-bed weeding", "Ornamental hedge shaping, pruning & garden bed tidy-up", "fixed", "visit", 40000, 0, 4],
  ["wsv_clean_water_tank", "clean", "household", "Overhead water tank wash & disinfection", "Drain, scrub sediment & chlorine-rinse up to 2,000L tank", "fixed", "tank", 100000, 0, 6],
  ["wsv_laundry_wash_kg", "laundry", "wash_fold", "Everyday clothes, wash and fold", "Washed, tumble dried and folded, per kg", "fixed", "kg", 5000, 0, 30],
  ["wsv_laundry_wash_bag", "laundry", "wash_fold", "Full laundry bag (about 6 kg)", "Washed, dried and folded", "fixed", "bag", 25000, 0, 5],
  ["wsv_laundry_suit", "laundry", "dry_clean", "2-piece suit", "Solvent clean and steam press", "fixed", "suit", 18000, 0, 10],
  ["wsv_laundry_duvet_single", "laundry", "bulky", "Single or medium duvet", "Deep wash and high-heat dry", "fixed", "piece", 20000, 0, 6],
  ["wsv_fix_plumbing", "fix", "plumbing", "Plumbing repair", "Leaking pipe, tap, clogged sink or toilet; priced after the provider looks", "quote", "job", 0, 20000],
  ["wsv_fix_electrical", "fix", "electrical", "Electrical repair", "Socket fault, breaker, lighting or short circuit; priced after the provider looks", "quote", "job", 0, 25000],
  ["wsv_fix_appliance", "fix", "appliances", "Appliance repair", "Fridge, washing machine, microwave or stove; priced after the provider looks", "quote", "job", 0, 30000],
  ["wsv_fix_tap_replace", "fix", "plumbing", "Tap replacement (labour)", "Fit a tap you have bought", "fixed", "tap", 25000, 0, 6],
  ["wsv_fix_socket_replace", "fix", "electrical", "Socket or switch replacement (labour)", "Replace a socket or switch", "fixed", "point", 15000, 0, 10],
];

const service = (s: Svc) => ({
  id: s[0], type: s[1], category: s[2], name: s[3], description: s[4], pricingMode: s[5], unitLabel: s[6],
  unitPriceUgx: s[7], calloutFeeUgx: s[8], minQuantity: 1, maxQuantity: s[9] ?? 1,
});

const settings = () => ({
  enabled: true, serviceTypes: ["clean", "laundry", "fix"], pricingModes: ["fixed", "quote"], matchingModes: ["broadcast", "customer_picks", "admin_assigns"],
  defaultMatching: "broadcast", photosEnabled: practiceModuleOn("hive.work.photos"), maxPhotosPerJob: 6, maxPhotoKb: 900, chatEnabled: practiceModuleOn("hive.work.chat"), trackingEnabled: practiceModuleOn("hive.work.tracking"),
  quoteValidHours: 24, freeCancelMinutes: 10, lateCancelFeePercent: 20, autoConfirmHours: 24, disputeWindowHours: 48, minLeadMinutes: 60, maxAdvanceDays: 14,
  boost: DEFAULT_WORK_BOOST_CONFIG,
  cleanWaterFeeUgx: DEFAULT_CLEAN_UTILITY_FEES.waterFeeUgx,
  cleanPowerFeeUgx: DEFAULT_CLEAN_UTILITY_FEES.powerFeeUgx,
  cleanHaulAwayFeeUgx: DEFAULT_CLEAN_UTILITY_FEES.haulAwayFeeUgx,
});

/** Sample pins: offsets in ~cells from the customer, by trade. Coarse on purpose, like the live endpoint. */
const PIN_OFFSETS: Array<["clean" | "laundry" | "fix", number, number]> = [
  ["clean", -0.006, -0.009], ["clean", 0.008, 0.006], ["clean", -0.011, 0.004], ["clean", 0.004, -0.013],
  ["laundry", 0.010, -0.004], ["laundry", -0.004, 0.012],
  ["fix", 0.013, 0.010], ["fix", -0.009, -0.002],
];

type State = { jobs: Json[]; reminders?: Json[] };
function load(): State {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? "") as State;
    return { jobs: Array.isArray(raw.jobs) ? raw.jobs : [], reminders: Array.isArray(raw.reminders) ? raw.reminders : [] };
  } catch {
    return { jobs: [], reminders: [] };
  }
}
function save(s: State) { try { window.localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage full or blocked */ } }

const PROVIDER = { id: "practice-provider", kind: "individual", name: "Ruth N. (practice)", bio: "Sample provider for practice mode.", rating: 4.9, ratingCount: 128, jobsCompleted: 312 };

/** Moves a practice job along on its own so the live card and tracking can be tried. */
function advance(job: Json): Json {
  if (job.status !== "open" || job.matchingMode === "customer_picks") return job;
  const age = Date.now() - new Date(job.createdAt).getTime();
  if (age < 8000) return job;
  const assigned: Json = {
    ...job, status: job.pricingMode === "quote" ? "quoted" : "booked", provider: PROVIDER, assignedAt: iso(),
    providerLocation: job.lat != null ? { lat: job.lat + 0.006, lng: job.lng - 0.004, updatedAt: iso() } : null,
  };
  if (job.pricingMode === "quote") { assigned.priceUgx = job.calloutFeeUgx + 25000; assigned.quoteExpiresAt = iso(24 * 3600_000); }
  return assigned;
}
function actionsFor(job: Json): string[] {
  if (job.status === "open" && job.matchingMode === "customer_picks") return ["cancel", "choose_provider"];
  if (job.status === "open") return ["cancel"];
  if (job.status === "quoted") return ["accept_quote", "decline_quote", "cancel"];
  if (job.status === "booked" || job.status === "in_progress") return ["cancel", "report_problem"];
  if (job.status === "completed") return ["confirm", "report_problem"];
  if (job.status === "settled" && job.rating == null) return ["rate"];
  return [];
}

export function practiceWorkRequest(path: string, method: string, body: Json, query: URLSearchParams): Response {
  if (method === "GET" && path === "/v1/work/catalog") {
    const type = query.get("type");
    return ok({ services: PRACTICE_WORK_SERVICES.filter((s) => !type || s[1] === type).map(service), settings: settings() });
  }
  if (method === "GET" && path === "/v1/work/nearby") {
    const lat = Number(query.get("lat")), lng = Number(query.get("lng"));
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return ok({ radiusKm: 10, total: 0, counts: { clean: 0, laundry: 0, fix: 0 }, pins: [] });
    const pins = PIN_OFFSETS.map(([type, dy, dx]) => ({ type, lat: Math.round((lat + dy) * 1e5) / 1e5, lng: Math.round((lng + dx) * 1e5) / 1e5 }));
    return ok({ radiusKm: 10, total: 16, counts: { clean: 9, laundry: 3, fix: 4 }, pins, practice: true });
  }

  const state = load();
  state.jobs = state.jobs.map((job) => {
    if (job.practiceFixFunds && job.status === "open" && Date.parse(job.expiresAt ?? "") <= Date.now()) {
      const held = Number(job.heldUgx || 0);
      if (held > 0) practiceWalletRefund(held, "Practice Fix: quote window expired");
      return { ...job, status: "expired", heldUgx: 0, cancelReason: "The quote window ended." };
    }
    return advance(job);
  });
  save(state);

  if (method === "GET" && path === "/v1/work/care-reminders") return ok({ reminders: state.reminders ?? [] });
  if (method === "POST" && path === "/v1/work/care-reminders") {
    const reminder = {
      id: `practice-rem-${Date.now().toString(36)}`,
      serviceType: body.serviceType === "clean" ? "clean" : "fix",
      tradeId: body.tradeId ?? null,
      subserviceId: body.subserviceId ?? null,
      title: String(body.title ?? "Scheduled care"),
      area: body.area ?? null,
      cadenceDays: Number(body.cadenceDays) || 90,
      nextDueAt: iso((Number(body.cadenceDays) || 90) * 86_400_000),
      status: "active",
      prefill: body.prefill ?? {},
    };
    state.reminders = [...(state.reminders ?? []), reminder];
    save(state);
    return ok({ reminder }, 201);
  }
  const remMatch = /^\/v1\/work\/care-reminders\/([^/]+)\/([^/]+)$/.exec(path);
  if (method === "POST" && remMatch) {
    const rem = (state.reminders ?? []).find((r) => r.id === decodeURIComponent(remMatch[1]!));
    if (!rem) return err(404, "not_found", "Reminder not found");
    const act = remMatch[2];
    if (act === "skip") rem.nextDueAt = iso((Number(rem.cadenceDays) || 90) * 86_400_000);
    else rem.status = act === "pause" ? "paused" : act === "resume" ? "active" : "cancelled";
    save(state);
    return ok({ ok: true, reminder: rem });
  }

  if (method === "GET" && path === "/v1/work/jobs") return ok({ jobs: [...state.jobs].reverse().map((j) => ({ ...j, actions: actionsFor(j) })) });

  if (method === "POST" && path === "/v1/work/jobs") {
    const s = PRACTICE_WORK_SERVICES.find((x) => x[0] === body.serviceId);
    if (!s) return err(400, "unknown_service", "Choose a service.");
    const qty = Math.max(1, Number(body.quantity) || 1);
    const waterExtra = body.waterSource === "provider" ? DEFAULT_CLEAN_UTILITY_FEES.waterFeeUgx : 0;
    const powerExtra = body.powerSource === "provider" ? DEFAULT_CLEAN_UTILITY_FEES.powerFeeUgx : 0;
    const haulExtra = body.wasteHandling === "haul_away" ? DEFAULT_CLEAN_UTILITY_FEES.haulAwayFeeUgx : 0;
    const bonus = Number(body.urgentBonusUgx) || 0;
    const price = s[5] === "fixed" ? s[7] * qty + waterExtra + powerExtra + haulExtra + bonus : s[8] + bonus;
    const job = {
      id: `practice-work-${Date.now().toString(36)}`, status: "open", customer: null, service: { id: s[0], type: s[1], name: s[3] },
      pricingMode: s[5], matchingMode: body.matchingMode ?? "broadcast", quantity: qty, details: String(body.details ?? ""),
      address: String(body.address ?? "Practice address"), area: body.area ?? null, lat: body.lat ?? null, lng: body.lng ?? null,
      scheduledFor: body.scheduledFor ?? null, unitPriceUgx: s[7], calloutFeeUgx: s[8], priceUgx: price, heldUgx: price,
      commissionPercent: 0, commissionUgx: 0, expiresAt: iso(30 * 60_000), quoteExpiresAt: null, confirmBy: null, provider: null, workerName: null,
      rating: null, review: null, cancelReason: null, cancelledBy: null, disputeReason: null, resolutionNote: null,
      createdAt: iso(), assignedAt: null, startedAt: null, completedAt: null, settledAt: null,
      boostTier: body.boostTier && body.boostTier !== "none" ? body.boostTier : null,
      boosted: Boolean(body.boostTier && body.boostTier !== "none"),
      urgentBonusUgx: bonus,
      practice: true,
    };
    state.jobs.push(job);
    save(state);
    return ok({ job, actions: actionsFor(job) }, 201);
  }

  if (method === "GET" && path === "/v1/work/fix/config") {
    return ok({
      quoteWindowMinutes: 20, maxQuotes: 5, minLeadMinutes: 30, maxAdvanceDays: 30,
      trades: DEFAULT_FIX_TRADES, photosEnabled: true, voiceEnabled: false, boost: DEFAULT_WORK_BOOST_CONFIG,
    });
  }
  if (method === "POST" && path === "/v1/work/fix/jobs") {
    const existing = body.idempotencyKey && state.jobs.find((job) => job.practiceFixRequestKey === body.idempotencyKey);
    if (existing) return ok({ job: existing, actions: actionsFor(existing), repeated: true });
    const trade = DEFAULT_FIX_TRADES.find((t) => t.id === body.tradeId) ?? DEFAULT_FIX_TRADES[0];
    const bp = trade ? DEFAULT_TRADE_BLUEPRINTS[trade.id] : undefined;
    const sub = body.subserviceId ? bp?.subservices.find((s) => s.id === body.subserviceId) : undefined;
    const avg = sub?.guideAvgUgx ?? trade?.guideAvgUgx ?? 50_000;
    const offers = [
      {
        id: "practice-offer-1", priceUgx: avg, etaMinutes: 20, distanceKm: 2.1, version: 1,
        message: "Ready nearby with tools and parts.",
        provider: { id: "p-musa", kind: "individual", name: "Musa K.", bio: "Certified Kampala technician", rating: 4.8, ratingCount: 32, jobsCompleted: 48 },
        quoteBreakdown: {
          items: [
            { label: `${sub?.name ?? trade?.name ?? "Repair"} labour`, kind: "labour", qty: 1, unitUgx: Math.round(avg * 0.65) },
            { label: "Consumables & fittings", kind: "parts", qty: 1, unitUgx: avg - Math.round(avg * 0.65) },
          ],
          includes: ["On-site test", "Clean-up after work"],
          excludes: [],
          warrantyDays: 30,
        },
        questions: [],
      },
      {
        id: "practice-offer-2", priceUgx: Math.max(25_000, Math.round(avg * 0.88)), etaMinutes: 35, distanceKm: 4.0, version: 1,
        message: "Can inspect and complete today.",
        provider: { id: "p-aisha", kind: "individual", name: "Aisha N.", bio: "Mobile repair specialist", rating: 4.9, ratingCount: 18, jobsCompleted: 29 },
        quoteBreakdown: {
          items: [{ label: `${sub?.name ?? trade?.name ?? "Service"} labour`, kind: "labour", qty: 1, unitUgx: Math.max(25_000, Math.round(avg * 0.88)) }],
          includes: ["Inspection included"],
          excludes: ["Replacement parts if needed"],
          warrantyDays: 14,
        },
        questions: [],
      },
    ];
    const boost = DEFAULT_WORK_BOOST_CONFIG;
    const bonus = boost.enabled && Number.isSafeInteger(body.urgentBonusUgx) ? Math.max(0, Number(body.urgentBonusUgx)) : 0;
    const calloutHold = body.calloutGuarantee && boost.calloutGuaranteeEnabled ? (sub?.calloutUgx ?? trade?.calloutDefaultUgx ?? 0) : 0;
    const boostFee = !boost.enabled ? 0 : body.boostTier === "wide_invite" ? boost.wideInviteFeeUgx
      : body.boostTier === "priority" ? boost.priorityFeeUgx : 0;
    const upfront = { inspectionUgx: calloutHold, expressUgx: bonus, spotlightUgx: boostFee };
    if (!workFixUpfrontMatches(readWorkFixUpfront(body.expectedUpfront), upfront)) {
      return ok({ error: "fix_upfront_changed", message: "Review the updated Practice amounts before posting.", upfront }, 409);
    }
    const due = workFixUpfrontTotal(upfront);
    if (due && !practiceWalletSpend(due, "Practice Fix: inspection, express bonus and visibility")) return err(402, "insufficient_wallet", "Your Practice wallet cannot cover the upfront costs.");
    const job = {
      id: `practice-fix-${crypto.randomUUID()}`, status: "open", practiceFixFunds: true, practiceFixRequestKey: body.idempotencyKey ?? null, boostFeeUgx: boostFee, customer: null, service: { id: trade?.serviceId ?? "wsv_fix_plumbing", type: "fix", name: trade?.name ?? "Plumbing" },
      pricingMode: "quote", matchingMode: "customer_picks", quantity: 1, details: String(body.note ?? ""),
      address: String(body.address ?? "Kisaasi, Kampala"), area: body.area ?? "Kisaasi", lat: body.lat ?? null, lng: body.lng ?? null,
      scheduledFor: body.scheduledFor ?? null, unitPriceUgx: 0, calloutFeeUgx: calloutHold, priceUgx: 0, heldUgx: calloutHold + bonus,
      commissionPercent: 15, commissionUgx: 0, expiresAt: iso(20 * 60_000), quoteExpiresAt: null, confirmBy: null, provider: null, workerName: null,
      rating: null, review: null, cancelReason: null, cancelledBy: null, disputeReason: null, resolutionNote: null,
      createdAt: iso(), assignedAt: null, startedAt: null, completedAt: null, settledAt: null,
      boostTier: body.boostTier && body.boostTier !== "none" ? body.boostTier : null,
      boosted: Boolean(body.boostTier && body.boostTier !== "none"),
      urgentBonusUgx: bonus,
      calloutGuaranteed: calloutHold > 0,
      revisions: [],
      finishCode: null, offerCount: offers.length, offers,
      fix: {
        tradeId: trade?.id ?? "plumbing",
        tradeName: trade?.name ?? "Plumbing",
        ...(sub ? { subserviceId: sub.id, subserviceName: sub.name, subserviceGroup: sub.group } : {}),
        answers: [],
        vehicle: body.vehicle ?? null,
        partsPolicy: body.partsPolicy ?? null,
        utilities: body.utilities ?? null,
        accessNotes: body.accessNotes ?? "",
        priceGuide: sub
          ? { minUgx: sub.guideMinUgx, avgUgx: sub.guideAvgUgx, maxUgx: sub.guideMaxUgx, calloutUgx: sub.calloutUgx, unitLabel: sub.unitLabel }
          : null,
        note: String(body.note ?? ""),
        timeBand: body.timeBand ?? "asap",
        placeLabel: String(body.placeLabel ?? ""),
        scheduledLabel: String(body.scheduledLabel ?? ""),
      },
      practice: true,
    };
    state.jobs.push(job);
    save(state);
    return ok({ job, actions: ["cancel", "choose_provider"] }, 201);
  }

  const m = /^\/v1\/work\/jobs\/([^/]+)(?:\/(.+))?$/.exec(path);
  if (m) {
    const job = state.jobs.find((j) => j.id === decodeURIComponent(m[1]!));
    if (!job) return err(404, "not_found", "Job not found");
    const sub = m[2] ?? "";
    const update = (patch: Json) => { Object.assign(job, patch); save(state); return ok({ ok: true, job }); };
    if (method === "GET" && sub === "") {
      return ok({ job, actions: actionsFor(job), offers: job.offers ?? [], revisions: job.revisions ?? [], timeline: [{ action: "created", actor_kind: "customer", created_at: job.createdAt }] });
    }
    if (method === "POST" && sub === "boost") {
      const tier = body.tier && body.tier !== "none" ? body.tier : (job.boostTier ?? "priority");
      const bonus = Math.max(Number(job.urgentBonusUgx) || 0, Number(body.urgentBonusUgx) || 0);
      Object.assign(job, { boostTier: tier, boosted: true, urgentBonusUgx: bonus, expiresAt: iso(30 * 60_000) });
      save(state);
      return ok({ ok: true, job, chargedUgx: 0, invitedProviders: tier === "wide_invite" ? 4 : 0 });
    }
    const qaMatch = /^offers\/([^/]+)\/questions$/.exec(sub);
    if (method === "POST" && qaMatch) {
      const offer = (job.offers ?? []).find((o: Json) => o.id === decodeURIComponent(qaMatch[1] ?? ""));
      if (!offer) return err(404, "offer_not_found", "Offer not found");
      const q = { id: `pq-${Date.now()}`, offerId: offer.id, senderKind: "customer", body: String(body.body ?? ""), createdAt: iso() };
      const autoReply = { id: `pr-${Date.now() + 1}`, offerId: offer.id, senderKind: "provider", body: "Yes — genuine parts & 30-day workmanship warranty included.", createdAt: iso(1000) };
      offer.questions = [...(offer.questions ?? []), q, autoReply];
      save(state);
      return ok({ question: q }, 201);
    }
    const revMatch = /^revisions\/([^/]+)\/decide$/.exec(sub);
    if (method === "POST" && revMatch) {
      const rev = (job.revisions ?? []).find((r: Json) => r.id === decodeURIComponent(revMatch[1] ?? ""));
      if (!rev) return err(404, "not_found", "Revision not found");
      rev.status = body.decision === "approve" ? "approved" : "declined";
      rev.decidedAt = iso();
      if (rev.status === "approved") {
        job.heldUgx = Number(job.heldUgx || 0) + Number(rev.extraUgx || 0);
        job.priceUgx = Number(job.priceUgx || 0) + Number(rev.extraUgx || 0);
      }
      save(state);
      return ok({ ok: true, job });
    }
    const picked = /^offers\/([^/]+)\/select$/.exec(sub);
    if (method === "POST" && picked) {
      const offer = (job.offers ?? []).find((o: Json) => o.id === decodeURIComponent(picked[1] ?? ""));
      if (!offer) return err(404, "offer_not_found", "That offer is no longer available.");
      if (job.practiceFixFunds) {
        if (job.practiceSelectedOffer === offer.id && job.status === "booked") return ok({ ok: true, job, repeated: true });
        if (job.status !== "open") return err(409, "not_open", "This job is no longer open.");
        if (body.priceUgx !== offer.priceUgx || body.version !== offer.version) {
          return ok({ error: "quote_changed", message: "Review the latest Practice quote before confirming.", priceUgx: offer.priceUgx, version: offer.version }, 409);
        }
        const total = Number(offer.priceUgx) + Number(job.urgentBonusUgx || 0);
        const held = Number(job.heldUgx || 0);
        const extra = Math.max(0, total - held);
        if (extra && !practiceWalletSpend(extra, "Practice Fix: balance of selected quote")) return err(402, "insufficient_wallet", "Your Practice wallet cannot cover this quote.");
        return update({ status: "booked", heldUgx: held + extra, priceUgx: total, practiceSelectedOffer: offer.id, provider: offer.provider, finishCode: "4821", assignedAt: iso(), bookedAt: iso() });
      }
      const total = Number(offer.priceUgx) + Number(job.urgentBonusUgx || 0);
      return update({ status: "booked", heldUgx: total, priceUgx: total, provider: offer.provider, finishCode: "4821", assignedAt: iso(), bookedAt: iso() });
    }
    if (method === "GET" && (sub === "photos")) return ok({ photos: [] });
    if (method === "GET" && sub.startsWith("messages")) return ok({ messages: [] });
    if (method === "POST" && sub === "cancel") {
      if (!job.practiceFixFunds) return update({ status: "cancelled", cancelledBy: "customer", cancelReason: body.reason ?? null });
      if (job.status === "cancelled") return ok({ ok: true, job, repeated: true });
      if (!["open", "booked", "in_progress"].includes(job.status)) return err(409, "cannot_cancel", "This job can no longer be cancelled.");
      const held = Number(job.heldUgx || 0);
      const policy = settings();
      const late = job.status !== "open" && Date.now() - Date.parse(job.assignedAt ?? "") > policy.freeCancelMinutes * 60_000;
      const refund = held - (late ? Math.round(held * policy.lateCancelFeePercent / 100) : 0);
      if (refund > 0) practiceWalletRefund(refund, "Practice Fix: job cancelled");
      return update({ status: "cancelled", heldUgx: 0, cancelledBy: "customer", cancelReason: body.reason ?? null });
    }
    if (method === "POST" && sub === "quote/accept") return update({ status: "booked", heldUgx: job.priceUgx });
    if (method === "POST" && sub === "quote/decline") return update({ status: "cancelled", cancelledBy: "customer" });
    if (method === "POST" && sub === "confirm") return update({ status: "settled", settledAt: iso() });
    if (method === "POST" && sub === "dispute") return update({ status: "disputed", disputeReason: body.reason ?? "" });
    if (method === "POST" && sub === "rate") return update({ rating: Number(body.rating) || null, review: body.review ?? null });
    if (method === "POST" && sub === "messages") return ok({ message: { id: `pm-${Date.now()}`, from: "customer", body: String(body.body ?? ""), createdAt: iso() } });
  }
  return err(400, "practice_unsupported", "That action is outside this practice scenario. Your live account was not changed.");
}

export function resetPracticeWork() {
  try { window.localStorage.removeItem(KEY); } catch { /* nothing to clear */ }
}
