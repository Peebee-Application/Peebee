import {sweepBirthdayReminders} from "./celebrations/reminders.js";
import {sweepSpaces} from "./spaces/scheduled.js";
import { cleanIdentity } from "./identity/routes.js";
import app from "./app.js";
import { setAiBinding, type AiBinding } from "./ai/binding.js";
import { setD1Binding, type D1Database } from "./db/client.js";
import { renewSubscriptions } from "./riders/subscription.js";
import { renewProSubscriptions } from "./riders/pro-subscription.js";
import { sweepProviderOperations } from "./payments/reconciliation.js";
import { sweepPendingTopups } from "./wallet/topup-settle.js";
import { sweepPendingCustomerWithdrawals } from "./wallet/customer-withdrawals.js";
import { sweepPendingBillPayments } from "./bills/service.js";
import { pruneWalletIdempotency } from "./wallet/idempotency.js";
import { setR2Binding, type R2Bucket } from "./storage/r2.js";
import { sweepExpiredOrders } from "./orders/expiry.js";
import { sweepStuckFunding, sweepUnpaidAssignments } from "./orders/unpaid-release.js";
import { sweepScheduledRides } from "./car/scheduled.js";
import { sweepPlanCheckouts } from "./marketplace/plan-checkout.js";
import { releaseStaleSeats } from "./car/carpool.js";
import { releaseStaleBookings } from "./taxipress/bookings.js";
import { sweepScheduledDepartures } from "./taxipress/scheduled.js";
import { sweepRentalRequests } from "./car/selfdrive.js";
import { sweepWork } from "./work/scheduled.js";
import { sweepTalent } from "./talent/scheduled.js";
import { sweepCareRemindersAndWaitlist } from "./care/reminders-cron.js";
import { sweepChannels } from "./channels/scheduled.js";
import { sweepClarionCircleMeetings } from "./clarion-circles/scheduler.js";
import { sweepSaccoRepaymentReminders } from "./clarion-circles/optional-features.js";
import { sweepClarionPetitions } from "./clarion-petitions/service.js";
import { nudgeImporter } from "./stream-imports/search.js";
import { sweepImportQueue } from "./stream-imports/service.js";
import { sweepSupportChats } from "./support-chat/alerts.js";
import { sweepLearningJobs } from "./education/creator-ai.js";
import { sweepPeebeeCourseStudioJobs } from "./learn-studio/scheduled-jobs.js";
import { sweepLearnNarrationJobs } from "./learn-studio/narration.js";
import { sweepDurableLearnGeneration } from "./learn-studio/durable-generation.js";
import { sweepVideoToCourseJobs } from "./learn-studio/video-course-bundler.js";
import {sweepExpiredOriginalUploads} from "./learn-studio/original-resumable.js";
import {sweepPlayPassVerification} from "./learn-studio/play-pass.js";
import {sweepPlayCourseVerification} from "./learn-studio/play-courses.js";
import { expireStaleVouchers } from "./gas/vouchers.js";
import {closeExpired as closeExpiredTravelVouchers} from './travel-credit/service.js';
import { applyRounding } from "./costing/config.js";
import { sweepStaleReservations } from "./offers/service.js";
import { expireCredit } from "./offers/credit.js";
import { sweepInviteRewards } from "./offers/invite-rewards.js";
import { sweepDiscountWallets } from "./offers/discount-wallet.js";
import { sweepIncentives } from "./offers/incentives.js";
import { sweepStageEscalations, sweepStageFines, sweepElectionSessions } from "./stages/escalation.js";
import { sweepActivationMessages } from "./onboarding/service.js";
import { d1BackoffActive, isD1Overloaded, noteD1Overload, runOrBackoff, runSweepChain, selectSweepLane, type SweepLane } from "./lib/d1-load.js";
import { sweepServicePayments } from "./services-platform/payments.js";
import { sweepReceipts } from "./receipts/dispatcher.js";
import { sweepWebsiteNotify } from "./website-maintenance/notify.js";
import { sweepFoodHours } from "./restaurants/hours.js";
import { sweepSandboxCar } from "./car/sandbox-demo.js";
import { sweepSandboxRelay } from "./relay/sandbox-demo.js";
import { sweepBundleIssues } from "./orders/bundle-issues.js";
import { getPlatformEnvironment, practiceWorldRunning } from "./lib/settings.js";
import { runInPractice } from "./db/practice-context.js";
import { topUpDemoOrders } from "./practice/demo-customers.js";

/** Minimal local stand-in so we don't need @cloudflare/workers-types (which
 * conflicts with @types/node's DOM-lib globals) just for one field. */
type CfExecutionContext = { waitUntil(promise: Promise<unknown>): void; passThroughOnException(): void };

type WorkerEnv = Record<string, unknown> & {
  DB?: D1Database;
  RIDER_DOCS?: R2Bucket;
  AI?: AiBinding;
  FINANCIAL_ASSETS?: { fetch(request: Request): Promise<Response> };
};

async function serveFinancialAssets(request: Request, assets?: WorkerEnv["FINANCIAL_ASSETS"]) {
  if (!assets || (request.method !== "GET" && request.method !== "HEAD")) return new Response(null, { status: 404 });
  const response = await assets.fetch(request);
  const headers = new Headers(response.headers);
  headers.set("Content-Security-Policy", "default-src 'self'; frame-src https://admin.peebee.online; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  return new Response(response.body, { status: response.status, headers });
}

function bindEnv(env: WorkerEnv): void {
  for (const [key, value] of Object.entries(env)) {
    if (typeof value === "string") process.env[key] = value;
  }
  setD1Binding(env.DB);
  setR2Binding(env.RIDER_DOCS);
  setAiBinding(env.AI);
}

type SweepJob = { name: string; lane: SweepLane; run: () => Promise<void> };

/** Payment sweeps every two minutes. Everything else rotates through four
 * cohorts, so each still runs within eight minutes, one at a time. */
function heartbeatJobs(worldOn: boolean, sandboxOn: boolean): SweepJob[] {
  const jobs: SweepJob[] = [
    { name: "Combined delivery issue sweep", lane: "every", run: () => runOrBackoff("Combined delivery issue sweep failed:", () => sweepBundleIssues()) },
    { name: "Provider reconciliation sweep", lane: "every", run: () => runOrBackoff("Provider reconciliation sweep failed:", () => sweepProviderOperations(), (result) => console.log("Provider reconciliation sweep:", JSON.stringify(result))) },
    { name: "Wallet top-up sweep", lane: "every", run: () => runOrBackoff("Wallet top-up sweep failed:", () => sweepPendingTopups(), (result) => { const row = result as { checked: number }; if (row.checked > 0) console.log("Wallet top-up sweep:", JSON.stringify(result)); }) },
    { name: "Customer withdrawal sweep", lane: "every", run: () => runOrBackoff("Customer withdrawal sweep failed:", () => sweepPendingCustomerWithdrawals(), (result) => { const row = result as { checked: number }; if (row.checked > 0) console.log("Customer withdrawal sweep:", JSON.stringify(result)); }) },
    { name: "Bill payments sweep", lane: "rotating", run: () => runOrBackoff("Bill payments sweep failed:", () => sweepPendingBillPayments(), (result) => { const row = result as { checked: number }; if (row.checked > 0) console.log("Bill payments sweep:", JSON.stringify(result)); }) },
    { name: "Wallet idempotency cleanup", lane: "rotating", run: () => runOrBackoff("Wallet idempotency cleanup failed:", () => pruneWalletIdempotency()) },
    { name: "Stuck funding release sweep", lane: "every", run: () => runOrBackoff("Stuck funding release sweep failed:", () => sweepStuckFunding(), (result) => console.log("Stuck funding release sweep:", JSON.stringify(result))) },
    { name: "Unpaid assignment release sweep", lane: "every", run: () => runOrBackoff("Unpaid assignment release sweep failed:", () => sweepUnpaidAssignments(), (result) => console.log("Unpaid assignment release sweep:", JSON.stringify(result))) },
    { name: "Provider identity retention", lane: "rotating", run: () => runOrBackoff("Identity cleanup failed", cleanIdentity) },
    { name: "Learning job recovery", lane: "rotating", run: () => runOrBackoff("Learning job recovery failed", () => sweepLearningJobs()) },
    { name: "Peebee Course Studio scheduled jobs", lane: "rotating", run: () => runOrBackoff("Peebee Course Studio scheduled jobs failed:", () => sweepPeebeeCourseStudioJobs(), (result) => { const row = result as { ran: number }; if (row.ran > 0) console.log("Peebee Course Studio scheduled jobs:", JSON.stringify(result)); }) },
    { name: "Learn Video-to-Course sweep", lane: "rotating", run: () => runOrBackoff("Learn Video-to-Course sweep failed:", () => sweepVideoToCourseJobs(), (result) => { const row = result as { processed: number }; if (row.processed > 0) console.log("Learn Video-to-Course sweep:", JSON.stringify(result)); }) },
    { name:"Learn Play pass re-verification",lane:"rotating",run:()=>runOrBackoff("Learn Play verification deferred",()=>sweepPlayPassVerification()) },
    { name:"Learn Play course re-verification",lane:"rotating",run:()=>runOrBackoff("Learn Play course verification deferred",()=>sweepPlayCourseVerification()) },
    { name: "Expired original media upload cleanup", lane: "rotating", run: () => runOrBackoff("Expired original upload cleanup failed", () => sweepExpiredOriginalUploads()) },
    { name: "Learn narration recovery sweep", lane: "rotating", run: () => runOrBackoff("Learn narration recovery sweep failed:", () => sweepLearnNarrationJobs(), (result) => { const row = result as { resumed: number }; if (row.resumed > 0) console.log("Learn narration recovery sweep:", JSON.stringify(result)); }) },
    { name: "Food hours sweep", lane: "rotating", run: () => runOrBackoff("Food hours sweep failed:", () => sweepFoodHours()) },
    { name: "Service payment sweep", lane: "rotating", run: () => runOrBackoff("Service payment sweep failed:", () => sweepServicePayments()) },
    { name: "Activation message retry", lane: "rotating", run: () => runOrBackoff("Activation message retry failed", () => sweepActivationMessages()) },
    { name: "Transaction receipt sweep", lane: "rotating", run: () => runOrBackoff("Transaction receipt sweep failed:", () => sweepReceipts(), (result) => { const row = result as { sent: number }; if (row.sent > 0) console.log("Transaction receipt sweep:", JSON.stringify(result)); }) },
    // Finishes the "We're back" emails after website maintenance ends. Reads only cached settings while none are owed.
    { name: "Website back-online emails", lane: "rotating", run: () => runOrBackoff("Website back-online emails failed:", () => sweepWebsiteNotify(), (result) => { const row = result as { sent: number; failed: number }; if (row.sent > 0 || row.failed > 0) console.log("Website back-online emails:", JSON.stringify(result)); }) },
    { name: "Plan checkout sweep", lane: "rotating", run: () => runOrBackoff("Plan checkout sweep failed:", () => sweepPlanCheckouts(), (result) => { const row = result as { checked: number }; if (row.checked > 0) console.log("Plan checkout sweep:", JSON.stringify(result)); }) },
    { name: "Stage savings escalation sweep", lane: "rotating", run: () => runOrBackoff("Stage savings escalation sweep failed:", () => sweepStageEscalations(), (result) => console.log("Stage savings escalation sweep:", JSON.stringify(result))) },
    { name: "Stage savings fines sweep", lane: "rotating", run: () => runOrBackoff("Stage savings fines sweep failed:", () => sweepStageFines(), (result) => console.log("Stage savings fines sweep:", JSON.stringify(result))) },
    { name: "Job expiry sweep", lane: "rotating", run: () => runOrBackoff("Job expiry sweep failed:", () => sweepExpiredOrders(), (result) => console.log("Job expiry sweep:", JSON.stringify(result))) },
    { name: "Scheduled car ride sweep", lane: "rotating", run: () => runOrBackoff("Scheduled car ride sweep failed:", () => sweepScheduledRides(), (result) => console.log("Scheduled car ride sweep:", JSON.stringify(result))) },
    { name: "Carpool seat release sweep", lane: "rotating", run: () => runOrBackoff("Carpool seat release sweep failed:", () => releaseStaleSeats(), (seats) => console.log("Carpool seat release sweep:", seats)) },
    { name: "Taxipress seat release sweep", lane: "rotating", run: () => runOrBackoff("Taxipress seat release sweep failed:", () => releaseStaleBookings(), (seats) => console.log("Taxipress seat release sweep:", seats)) },
    { name: "Taxipress scheduled departure sweep", lane: "rotating", run: () => runOrBackoff("Taxipress scheduled departure sweep failed:", () => sweepScheduledDepartures(), (result) => { const row = result as { cancelled?: number; missed?: number }; if (row.cancelled || row.missed) console.log("Taxipress scheduled departure sweep:", JSON.stringify(result)); }) },
    { name: "Peebee Work sweep", lane: "rotating", run: () => runOrBackoff("Peebee Work sweep failed:", () => sweepWork(), (result) => console.log("Peebee Work sweep:", JSON.stringify(result))) },
    { name: "Peebee Hire sweep", lane: "rotating", run: () => runOrBackoff("Peebee Hire sweep failed:", () => sweepTalent(), (result) => console.log("Peebee Hire sweep:", JSON.stringify(result))) },
    { name: "Peebee Care reminders & waitlist sweep", lane: "rotating", run: () => runOrBackoff("Peebee Care sweep failed:", () => sweepCareRemindersAndWaitlist(), (result) => { const r = result as { reminders24h: number; reminders2h: number; waitlistExpired: number }; if (r.reminders24h || r.reminders2h || r.waitlistExpired) console.log("Peebee Care sweep:", JSON.stringify(r)); }) },
    { name: "Channels sweep", lane: "rotating", run: () => runOrBackoff("Channels sweep failed:", () => sweepChannels(), (result) => console.log("Channels sweep:", JSON.stringify(result))) },
    { name: "Clarion opted-in birthday reminders", lane: "rotating", run: () => runOrBackoff("Clarion birthday reminders failed:", () => sweepBirthdayReminders()) },
    { name: "Clarion Circle meetings sweep", lane: "every", run: () => runOrBackoff("Clarion Circle meetings sweep failed:", () => sweepClarionCircleMeetings(), (result) => { const r = result as { autoStarted: number; remindersDispatched: number; remindersFailed: number }; if (r.autoStarted > 0 || r.remindersDispatched > 0 || r.remindersFailed > 0) console.log("Clarion Circle meetings sweep:", JSON.stringify(result)); }) },
    { name: "SACCO repayment reminders sweep", lane: "rotating", run: () => runOrBackoff("SACCO repayment reminders sweep failed:", () => sweepSaccoRepaymentReminders(), (result) => { const r = result as { circlesReminded: number; stagesReminded: number }; if (r.circlesReminded > 0 || r.stagesReminded > 0) console.log("SACCO repayment reminders sweep:", JSON.stringify(result)); }) },
    { name: "Clarion Petitions handover sweep", lane: "rotating", run: () => runOrBackoff("Clarion Petitions handover sweep failed:", () => sweepClarionPetitions(), (result) => { const r = result as { missedHandoversFlagged: number }; if (r.missedHandoversFlagged > 0) console.log("Clarion Petitions handover sweep:", JSON.stringify(result)); }) },
    { name: "Support chat sweep", lane: "rotating", run: () => runOrBackoff("Support chat sweep failed:", () => sweepSupportChats(), (result) => { const row = result as { reminded: number }; if (row.reminded > 0) console.log("Support chat reminders:", row.reminded); }) },
    { name: "Fuel voucher expiry sweep", lane: "rotating", run: () => runOrBackoff("Fuel voucher expiry sweep failed:", () => expireStaleVouchers(), (n) => console.log("Fuel voucher expiry sweep:", n)) },
    { name: "Travel voucher expiry sweep", lane: "rotating", run: () => runOrBackoff("Travel voucher expiry sweep failed:", () => closeExpiredTravelVouchers()) },
    { name: "Self-drive request sweep", lane: "rotating", run: () => runOrBackoff("Self-drive request sweep failed:", () => sweepRentalRequests(), (n) => console.log("Self-drive request sweep:", n)) },
    { name: "Stage election sweep", lane: "rotating", run: () => runOrBackoff("Stage election sweep failed:", () => sweepElectionSessions(), (result) => console.log("Stage election sweep:", JSON.stringify(result))) },
    // Offers: release reservations that never got paid, expire old credit, clear rider discount wallets, pay period incentives.
    { name: "Offers sweep", lane: "rotating", run: () => runOrBackoff("Offers sweep failed:", () => Promise.all([sweepStaleReservations(), expireCredit(), sweepDiscountWallets(), sweepIncentives(), sweepInviteRewards()]), (result) => console.log("Offers sweep:", JSON.stringify(result))) },
    // Downloads stay on the free GitHub-hosted runner. This only asks that runner to start, then fails imports it never claims.
    { name: "Stream import queue", lane: "rotating", run: () => runOrBackoff("Stream import queue failed:", async () => {
      const result = await sweepImportQueue();
      const dispatched = result.due > 0 ? await nudgeImporter() : false;
      if (result.due > 0 || result.failed > 0) console.log("Stream import queue:", JSON.stringify({ ...result, dispatched }));
      return { ...result, dispatched };
    }) },
  ];
  // Practice on each person's device (the default) and a live platform need none of the demo-world work, which is most
  // of what this job reads. It runs only while Admin switched on the shared practice world, or the platform is in sandbox.
  if (worldOn) jobs.push({ name: "Practice top-up", lane: "rotating", run: () => runOrBackoff("Practice top-up failed:", () => runInPractice(() => topUpDemoOrders(4))) });
  if (sandboxOn) {
    jobs.push({ name: "Sandbox relay demo sweep", lane: "rotating", run: () => runOrBackoff("Sandbox relay demo sweep failed:", () => sweepSandboxRelay(), (steps) => console.log("Sandbox relay demo sweep:", steps)) });
    jobs.push({ name: "Sandbox car demo sweep", lane: "rotating", run: () => runOrBackoff("Sandbox car demo sweep failed:", () => sweepSandboxCar(), (steps) => console.log("Sandbox car demo sweep:", steps)) });
  }
  // The practice world's demo drivers and relay riders play their steps too, as they do in a sandbox platform.
  if (worldOn) jobs.push({ name: "Practice demo sweep", lane: "rotating", run: () => runOrBackoff("Practice demo sweep failed:", () => runInPractice(async () => { await sweepSandboxRelay(); await sweepSandboxCar(); })) });
  return jobs;
}

let heartbeatRunning = false;

async function runDailyRenewals(): Promise<void> {
  await runSweepChain([
    { name: "Subscription renewal sweep", run: () => runOrBackoff("Subscription renewal sweep failed:", () => renewSubscriptions(), (result) => console.log("Subscription renewal sweep:", JSON.stringify(result))) },
    { name: "Pro subscription renewal sweep", run: () => runOrBackoff("Pro subscription renewal sweep failed:", () => renewProSubscriptions(), (result) => console.log("Pro subscription renewal sweep:", JSON.stringify(result))) },
  ]);
}

async function runHeartbeat(): Promise<void> {
  try {
    await applyRounding();
  } catch (error) {
    if (isD1Overloaded(error)) {
      noteD1Overload();
      return;
    }
  }
  const worldOn = await practiceWorldRunning().catch((error) => {
    if (isD1Overloaded(error)) throw error;
    return false;
  });
  const sandboxOn = await getPlatformEnvironment().then((environment) => environment === "sandbox").catch((error) => {
    if (isD1Overloaded(error)) throw error;
    return false;
  });
  const tick = Math.floor(Date.now() / 120_000);
  await runSweepChain(selectSweepLane(heartbeatJobs(worldOn, sandboxOn), tick));
}

/** Cloudflare Worker entry. `env` carries Worker vars/secrets/bindings —
 * nodejs_compat gives us a `process` global, so mirror the string vars onto
 * process.env once per request and every existing `process.env.X` read in
 * the app keeps working unchanged. The D1 binding (`env.DB`) is registered
 * separately since it isn't a string. */
export default {
  fetch(request: Request, env: WorkerEnv, ctx: CfExecutionContext): Response | Promise<Response> {
    const url = new URL(request.url);
    if (url.hostname === "financials.peebee.online" && !url.pathname.startsWith("/v1/forecast-guest/")) {
      return serveFinancialAssets(request, env.FINANCIAL_ASSETS);
    }
    bindEnv(env);
    return app.fetch(request, env as never, ctx as never);
  },
  /** Cloudflare Cron Trigger. The two-minute heartbeat reconciles provider
   * operations whose callbacks were delayed or dropped. The daily trigger
   * additionally renews recurring rider subscriptions. Sweeps run one after
   * another, and the ones that are not watching a payment take turns, so they
   * do not all read D1 in the same 10-second window. An overloaded error
   * backs the rest of this tick off, and the next ticks, for a minute. */
  async scheduled(event: { cron?: string }, env: WorkerEnv, ctx: CfExecutionContext): Promise<void> {
    bindEnv(env);
    const isDaily = event.cron === "0 3 * * *";
    if (d1BackoffActive()) {
      console.warn("Skipping scheduled sweeps; D1 is backing off");
      return;
    }
    if (heartbeatRunning) {
      console.warn("Skipping overlapping scheduled sweep");
      return;
    }
    heartbeatRunning = true;
    // Separate scheduled work so a lengthy AI job never delays payment sweeps.
    ctx.waitUntil(runOrBackoff("Queued Learn generation failed:", () => sweepDurableLearnGeneration()));
    ctx.waitUntil(
      (async () => {
        await runHeartbeat();
        if (isDaily && !d1BackoffActive()) {
          await runDailyRenewals();
          await sweepSpaces();
        }
      })()
        .catch((error) => {
          if (isD1Overloaded(error)) noteD1Overload();
          else console.error("Scheduled sweep failed:", error);
        })
        .finally(() => { heartbeatRunning = false; }),
    );
  },
};
