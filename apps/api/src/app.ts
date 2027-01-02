import { saccoLiveAdmin } from "./sacco-live/admin.js";
import {spacesRoutes} from "./spaces/routes.js";
import { identityRoutes } from "./identity/routes.js";
import {securityRoutes} from "./security/routes.js";
import { providerWorkspaceRoutes } from "./providers/routes.js";
import { providerWorkspaceScope } from "./providers/scope.js";
import {accountToolsRoutes} from './account-tools/routes.js';
import { attentionRoutes } from "./orders/attention.js";
import { Hono } from "hono";
import { withMoneyAlertWait } from "./wallet/alerts.js";
import { publicReceiptRoutes } from "./public/receipts.js";
import { websiteMaintenanceRoutes } from "./website-maintenance/routes.js";
import { uiToolkitRoutes } from "./settings/ui-toolkit.js";
import { publicShareRoutes } from "./public/share-routes.js";
import { onboardingRoutes } from "./onboarding/routes.js";
import { cors } from "hono/cors";
import { mobileNumberRoutes } from "./account/mobile-numbers.js";
import { adminRoutes } from "./admin/routes.js";
import { financialGuestRoutes } from "./admin/financial-guests.js";
import { platformMapRoutes } from "./admin/platform-map.js";
import { segmentRoutes } from "./admin/segments.js";
import { financialRoutes } from "./marketplace/financial-routes.js";
import { refundReviewRoutes } from "./admin/refund-review-routes.js";
import { callRoutes } from "./calls/routes.js";
import { carRoutes } from "./car/routes.js";
import { moveAdminRoutes, moveRoutes } from "./car/move.js";
import { carpoolRoutes } from "./car/carpool.js";
import { rideshareRouteRoutes } from "./car/rideshare-routes.js";
import { dealRoutes } from "./car/deals.js";
import { selfDriveRoutes } from "./car/selfdrive.js";
import { carAdminRoutes } from "./car/admin-routes.js";
import { customerWithdrawalAdminRoutes, customerWithdrawalRoutes } from "./wallet/customer-withdrawals.js";
import { applyRounding } from "./costing/config.js";
import { costingAdminRoutes } from "./costing/admin-routes.js";
import { offersAdminRoutes } from "./offers/admin-routes.js";
import { receiptsAdminRoutes } from "./receipts/admin-routes.js";
import { receiptImageRoutes } from "./receipts/receipt-image-routes.js";
import { offersRoutes } from "./offers/routes.js";
import { authRoutes } from "./auth/routes.js";
import { locationRoutes } from "./locations/routes.js";
import { passengerRoutes } from "./passengers/routes.js";
import { aiKeyRoutes } from "./speech/ai-keys-routes.js";
import { emailKeyRoutes } from "./verify/email-key-routes.js";
import { tripRoutes } from "./passengers/trips.js";
import { merchantRoutes } from "./merchants/routes.js";
import { orderRoutes } from "./orders/routes.js";
import { relayRoutes } from "./relay/routes.js";
import { publicTaxipressRoutes, taxipressRoutes } from "./taxipress/routes.js";
import {travelCreditRoutes} from './travel-credit/routes.js';
import { taxibeeServiceRoutes } from './taxibee/services.js';
import { ticketCodeRoutes } from "./taxipress/ticket-share.js";
import { relayStationRoutes } from "./relay/station-routes.js";
import { paymentRoutes } from "./payments/routes.js";
import { pushRoutes } from "./push/routes.js";
import { restaurantChatRoutes } from "./restaurants/chat.js";
import { customerRestaurantRoutes } from "./restaurants/customer.js";
import { nearbyFoodRoutes } from "./restaurants/nearby.js";
import { menuRoutes } from "./restaurants/menu.js";
import { coverRoutes } from "./restaurants/covers.js";
import { backgroundRoutes } from "./restaurants/backgrounds.js";
import { signatureRoutes } from "./restaurants/signature.js";
import { logoRoutes } from "./restaurants/logos.js";
import { foodFeedbackRoutes } from "./restaurants/feedback.js";
import { restaurantRoutes } from "./restaurants/routes.js";
import { sellerOrderRoutes } from "./restaurants/seller-orders.js";
import { riderRoutes } from "./riders/routes.js";
import { supportChatRoutes } from "./support-chat/routes.js";
import { aiFeatureRoutes } from "./ai/routes.js";
import { learningAiAdminRoutes } from "./learn-studio/learning-ai-routes.js";
import { imageProviderRoutes } from "./learn-studio/image-provider-routes.js";
import { peebeeCourseStudioAdminRoutes } from "./learn-studio/peebee-studio-routes.js";
import { adminProfessionalStudioRoutes } from "./learn-studio/professional-routes.js";
import { videoMediaAdminRoutes } from "./learn-studio/video-media-admin-routes.js";
import { settingsRoutes } from "./settings/routes.js";
import { publicMapsRoutes } from "./maps/public-routes.js";
import { homeRoutes } from "./home/routes.js";
import { homeWeatherRoutes } from "./home/weather.js";
import { appUpdatesAdminRoutes, appUpdatesRoutes } from "./app-updates/routes.js";
import { practiceRoutes } from "./practice/routes.js";
import { primeDemoAccounts } from "./practice/people.js";
import { practiceScope } from "./practice/scope.js";
import { publicStaleMiddleware } from "./lib/stale-public.js";
import { speechRoutes } from "./speech/routes.js";
import { stageAdminRoutes, stageRoutes } from "./stages/routes.js";
import { userRoutes } from "./users/routes.js";
import { accountDeletionRoutes } from "./users/account-deletion.js";
import { verifyRoutes } from "./verify/routes.js";
import { voiceRoutes } from "./voice/routes.js";
import { walletAccountRoutes } from "./wallet/accounts-routes.js";
import { purposeAccountRoutes } from "./wallet/purpose-accounts.js";
import { clearanceRequestRoutes } from "./wallet/clearance-requests.js";
import { walletRoutes } from "./wallet/routes.js";
import { billRoutes } from "./bills/routes.js";
import { providerTransferRoutes } from "./wallet/provider-transfers.js";
import { walletsRoutes } from "./wallet/wallets.js";

import { gasRoutes } from "./gas/routes.js";
import { marketplaceRoutes } from "./marketplace/routes.js";
import { groceriesRoutes } from "./groceries/routes.js";
import { hardwareRoutes } from "./hardware/routes.js";
import { wholesaleRoutes } from "./wholesale/routes.js";
import { productExtrasRoutes } from "./marketplace/product-extras.js";
import { requireAuth, resolveOptionalAuth } from "./auth/middleware.js";
import { merchantStorePlanGuard } from "./marketplace/plans.js";
import { videoRoutes } from "./video/routes.js";
import { videoAdminRoutes } from "./video/admin-routes.js";
import { streamImportsRoutes } from "./stream-imports/routes.js";
import { adsRoutes } from "./ads/routes.js";
import { adsAdminRoutes } from "./ads/admin-routes.js";
import { channelsRoutes } from "./channels/routes.js";
import { creatorRoutes } from "./channels/creator-routes.js";
import { liveRoutes } from "./channels/live-routes.js";
import { causesRoutes } from "./channels/causes-routes.js";
import { clarionUpdatesRoutes } from "./channels/clarion-updates-routes.js";
import { clarionEngagementRoutes } from "./channels/clarion-engagement.js";
import { circleFinanceRoutes } from "./clarion-circles/finance-routes.js";
import { circleLedgerRoutes } from "./clarion-circle-ledger/routes.js";
import { clarionCirclesRoutes } from "./clarion-circles/routes.js";
import { celebrationRoutes } from "./celebrations/routes.js";
import { projectFinanceRoutes } from "./clarion-projects/finance-routes.js";
import { clarionProjectsRoutes } from "./clarion-projects/routes.js";
import { clarionGroupsRoutes } from "./clarion-groups/routes.js";
import { clarionPetitionsRoutes } from "./clarion-petitions/routes.js";
import { clarionEnterpriseAdminRoutes } from "./clarion-enterprise/admin-routes.js";
import { clarionEnterpriseGroupRoutes } from "./clarion-enterprise/group-routes.js";
import { clarionPassbookRoutes } from "./clarion-enterprise/passbook-routes.js";
import { clarionCashbookRoutes } from "./clarion-enterprise/cashbook-routes.js";
import { clarionGroupsProRoutes } from "./clarion-enterprise/groups-pro-routes.js";
import { clarionUssdRoutes } from "./clarion-ussd/routes.js";
import { mediaRoutes } from "./channels/media.js";
import { channelsAdminRoutes } from "./channels/admin-routes.js";
import { guestRoutes } from "./guest/routes.js";
import { servicesPlatformRoutes } from "./services-platform/routes.js";
import { stayRoutes } from "./stay/routes.js";
import { phoneProofRoutes } from "./public/phone-proof-routes.js";
import { merchantPortalRoutes } from "./merchant-portal/routes.js";
import { workRoutes } from "./work/routes.js";
import { talentRoutes } from "./talent/routes.js";
import { talentFileRoutes } from "./talent/hire-files.js";
import { pharmacyRoutes } from "./pharmacy/routes.js";
import { careRoutes } from "./care/routes.js";
import { educationAdminRoutes } from "./education/admin.js";
import { schoolInterimReportRoutes } from "./schools/interim-reports.js";
import { schoolFormalResultsRoutes } from "./schools/formal-results.js";
import { schoolClassroomCommissioningRoutes } from "./schools/classroom-commissioning.js";
import { schoolPrivateClassroomRoutes } from "./schools/private-classroom.js";
import { schoolClassroomReadinessRoutes } from "./schools/classroom-readiness.js";
import { schoolAcademicAttendanceRoutes } from "./schools/academic-attendance.js";
import { schoolAcademicAccountRoutes } from "./schools/academic-account-roles.js";
import { schoolAcademicTimetableRoutes } from "./schools/academic-timetable.js";
import { schoolSubscriptionCycleRoutes } from "./schools/subscription-cycles.js";
import { schoolSubscriptionRoutes } from "./schools/subscription-routes.js";
import { schoolAdmissionRoutes } from "./schools/admission-routes.js";
import { schoolAcademicCalendarRoutes } from "./schools/academic-calendar.js";
import {schoolStaffAppointmentRoutes} from "./schools/staff-appointments.js";
import {schoolSessionLessonRoutes} from "./schools/session-lessons.js";
import {schoolAcademicGuardianRoutes} from "./schools/academic-guardians.js";
import {schoolCampusResearchRoutes} from "./schools/campus-research.js";
import {schoolCampusProgrammeRoutes} from "./schools/campus-programmes.js";
import {schoolTuitionRoutes} from "./schools/school-tuition.js";
import {schoolAcademicStatementRoutes} from "./schools/academic-statements.js";
import {schoolFormalProgressionRoutes} from "./schools/formal-progression.js";
import { sproutsCareRoutes } from "./schools/sprouts/care-routes.js";
import { schoolLiveAuthorizationRoutes } from "./schools/live-authorization.js";
import { schoolLiveBillingRoutes } from "./schools/live-billing.js";
import { schoolClassroomConnectRoutes } from "./schools/classroom-connect.js";
import { tvRoutes } from "./education/classroom.js";
import { educationRoutes } from "./education/routes.js";
import { learnStudioRoutes } from "./learn-studio/routes.js";

/** Hono app shared by the Node entry (local dev) and the Cloudflare Worker entry. */
const app = new Hono();

const devOrigins = [
  "http://localhost:3014", // unified provider gateway
  "http://localhost:3000",
  "http://localhost:3001",
  "http://localhost:3002", // apps/admin dev server
  "http://localhost:3003", // apps/restaurant dev server
  "http://localhost:3005", // apps/merchant dev server
  "http://localhost:3006", // apps/partner dev server
  "http://localhost:3007", // sales onboarding
  "http://localhost:3008", // apps/gas dev server
  "http://localhost:3009", // apps/work dev server
  "http://localhost:3011", // apps/learn dev server
];

const defaultOrigins = [
  "https://provider.peebee.online",
  "https://peebee.online",
  "https://www.peebee.online",
  "https://stores.peebee.online", // merchant sign-up site
  "https://app.peebee.online",
  "https://customer.peebee.online", // the previous address; still redirects here
  "https://rider.peebee.online",
  "https://admin.peebee.online",
  "https://food.peebee.online",
  "https://restaurant.peebee.online",
  "https://merchant.peebee.online",
  "https://car.peebee.online",
  "https://partner.peebee.online",
  "https://sales.peebee.online",
  "https://gas.peebee.online",
  "https://pharmacy.peebee.online",
  "https://work.peebee.online",
  "https://learn.peebee.online",
  "https://tv.peebee.online",
];

/** Origins of the bundled mobile apps (Capacitor serves the UI from inside the
 * app under the hostname set in each app's capacitor.config.ts). These are
 * always allowed, whatever CORS_ORIGINS lists. */
const nativeAppOrigins = [
  "https://app.peebee.online",
  "capacitor://app.peebee.online",
  "https://mobile.peebee.online",
  "capacitor://mobile.peebee.online",
  "https://app.peebee.local",
  "capacitor://app.peebee.local",
];

/** Anything a developer runs on their own machine can call the API from the
 * browser — which is exactly what you want locally, and exactly what you
 * don't want in production, where it means any page a victim opens on their
 * own laptop can talk to the live API as them. Localhost is allowed only
 * when ENVIRONMENT says development, whatever CORS_ORIGINS happens to list. */
function isLocalhost(origin: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(origin.trim());
}

app.use("*", (c, next) => {
  const isDev = (process.env.ENVIRONMENT ?? "development") === "development";
  const configured = (process.env.CORS_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const base = configured.length > 0 ? configured : defaultOrigins;
  const web = isDev ? [...new Set([...base, ...devOrigins])] : base.filter((o) => !isLocalhost(o));
  const allowOrigins = [...web, ...nativeAppOrigins];

  return cors({
    origin: (origin) => {
      if (!origin) return undefined;
      if (allowOrigins.includes(origin)) return origin;
      return undefined;
    },
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "X-Chat-Secret", "X-Merchant-Id", "X-File-Name", "X-Phone-Proof", "X-Upload-Length", "X-Learn-Upload-Session", "X-Security-Grant", "X-Provider-Service", "X-Provider-Account"],
    exposeHeaders: ["X-Peebee-Stale", "X-Peebee-Stale-At"],
  })(c, next);
});

app.get("/", (c) =>
  c.json({
    service: "peebee-api",
    message: "bootstrap",
    health: "/health",
    v1: "/v1",
  }),
);

app.get("/health", (c) =>
  c.json({
    ok: true,
    service: "peebee-api",
    env: process.env.ENVIRONMENT ?? "development",
  }),
);

app.get("/v1", (c) =>
  c.json({
    name: "peebee-api",
    version: "0.1.0",
    status: "live",
    note: "Auth, orders, matching, mobile money escrow via Yo! Payments (mock by default), chat, rider verification",
    endpoints: [
      "POST /v1/auth/register",
      "POST /v1/auth/login",
      "POST /v1/auth/logout",
      "GET /v1/auth/me",
      "POST /v1/auth/verify/request",
      "POST /v1/auth/verify/confirm",
      "GET /v1/auth/verify/confirm-link",
      "POST /v1/auth/password/reset/request",
      "POST /v1/auth/password/reset/confirm",
      "POST /v1/auth/password/change",
      "PUT /v1/me/matching-preference",
      "POST /v1/lists",
      "GET /v1/lists/recent",
      "GET /v1/lists/:id",
      "POST /v1/orders",
      "GET /v1/orders/active",
      "GET /v1/orders/:id",
      "POST /v1/orders/:id/voice-note",
      "GET /v1/orders/:id/voice-note",
      "GET /v1/order-photos/config",
      "POST /v1/order-photos/uploads",
      "POST /v1/orders/:id/photos",
      "GET /v1/orders/:id/photos",
      "GET /v1/orders/:id/photos/:photoId",
      "POST /v1/orders/:id/match",
      "POST /v1/orders/:id/claim",
      "POST /v1/orders/:id/apply",
      "GET /v1/orders/:id/applicants",
      "POST /v1/orders/:id/applicants/:riderId/select",
      "POST /v1/orders/:id/cancel",
      "POST /v1/orders/:id/fund",
      "POST /v1/orders/:id/substitutions",
      "POST /v1/orders/:id/substitutions/:subId/decision",
      "POST /v1/orders/:id/substitutions/batch",
      "POST /v1/orders/:id/substitutions/batch/:batchId/decision",
      "POST /v1/orders/:id/fee-proposals",
      "POST /v1/orders/:id/fee-proposals/:proposalId/decision",
      "POST /v1/orders/:id/deliver",
      "POST /v1/orders/:id/arrived",
      "POST /v1/orders/:id/handover",
      "POST /v1/orders/:id/settle",
      "POST /v1/orders/:id/rate",
      "GET /v1/orders/:id/chat",
      "POST /v1/orders/:id/chat",
      "GET /v1/chat/media/:messageId",
      "GET /v1/chat/threads",
      "GET /v1/chat/threads/:counterpartId",
      "POST /v1/orders/:id/chat/read",
      "POST /v1/push/subscribe",
      "POST /v1/push/unsubscribe",
      "GET /v1/payments/:id/refresh",
      "POST /v1/payments/yo/callback",
      "POST /v1/payments/flutterwave/callback",
      "GET /v1/wallet",
      "POST /v1/wallet/topup",
      "GET /v1/wallet/topups/:id/refresh",
      "POST /v1/riders/apply",
      "POST /v1/riders/status",
      "GET /v1/riders/me",
      "GET /v1/riders/me/orders",
      "GET /v1/riders/jobs/available",
      "GET /v1/riders/jobs/:id/preview",
      "POST /v1/riders/profile-photo",
      "GET /v1/riders/:userId/photo",
      "POST /v1/users/me/profile-photo",
      "DELETE /v1/users/me/profile-photo",
      "GET /v1/users/:userId/photo",
      "GET /v1/admin/riders",
      "GET /v1/admin/riders/:userId/id-document",
      "POST /v1/admin/riders/:userId/verify",
      "GET /v1/admin/stats",
      "GET /v1/admin/stats/orders",
      "GET /v1/admin/integrations",
      "GET /v1/admin/customers",
      "GET /v1/admin/customers/:id",
      "POST /v1/admin/orders/:id/refund-to-wallet",
      "GET /v1/admin/orders",
      "POST /v1/admin/users/:id/status",
      "GET /v1/admin/staff",
      "GET /v1/admin/staff/roles",
      "POST /v1/admin/staff",
      "POST /v1/admin/staff/:id/role",
      "POST /v1/admin/staff/:id/status",
      "POST /v1/admin/staff/:id/reset-password",
      "GET /v1/admin/activity",
      "POST /v1/admin/activity/:id/revert",
      "GET /v1/locations",
      "POST /v1/locations",
      "DELETE /v1/locations/:id",
      "GET /v1/passengers",
      "POST /v1/passengers",
      "DELETE /v1/passengers/:id",
      "GET /v1/trips/:token",
      "GET /v1/settings",
      "PUT /v1/admin/settings",
      "POST /v1/voice/transcribe",
      "POST /v1/voice/describe-image",
    ],
  }),
);

// Public, anonymous weather is independent of the account, D1 and practice worlds.
app.route("/", homeWeatherRoutes);

// Last-good public JSON when D1 or a handler fails. Registered outside the database
// middleware so a down database still has a copy to serve. See lib/stale-public.ts.
app.use("/v1/*", publicStaleMiddleware());
// Requests made with a practice session token are answered from the practice database; see practice/scope.ts.
app.use("/v1/*", practiceScope);
app.use("/v1/*", providerWorkspaceScope);
// Money alerts run after the response. waitUntil keeps them alive on a Worker.
app.use("/v1/*", async (c, next) => {
  await withMoneyAlertWait((promise) => {
    try { c.executionCtx.waitUntil(promise); } catch { void promise; }
  }, () => next());
});
// Accounts marked as demo (users.is_demo) stay out of the live platform's matching and lists; see practice/people.ts.
app.use("/v1/*", async (_c, next) => {
  await primeDemoAccounts();
  await next();
});
// Every price, fee and discount in a request is rounded by the admin's rule (Admin → Pricing → Rounding).
app.use("/v1/*", async (_c, next) => {
  await applyRounding().catch(() => undefined);
  await next();
});
// Phones check/download updates without a user token; publishing uses its own token.
// Register before shared /v1 routers with catch-all sign-in middleware.
// Financial guest access authenticates with its own invite session. Register it
// before the authenticated routers mounted on the shared /v1 prefix.
app.route("/v1/forecast-guest", financialGuestRoutes);
app.route("/v1", appUpdatesRoutes);
// Signed, public receipt-email images (email clients load images without a session).
app.route("/v1", receiptImageRoutes);
app.route("/v1/identity", identityRoutes);
app.route("/v1/security", securityRoutes);
app.route("/v1/auth", authRoutes);
app.route("/v1", onboardingRoutes);
app.route("/v1/auth", verifyRoutes);
// Public (token-gated) trip page for rides booked for someone else — mounted
// before the authenticated /v1 routers on purpose.
app.route("/v1/trips", tripRoutes);
// Public ticket page for a Taxipress ticket code (a traveller with no smartphone, or not on Peebee) — also before the sign-in routers.
app.route("/v1/taxipress-ticket", ticketCodeRoutes);
app.route("/v1", publicTaxipressRoutes);
app.route("/v1", publicMapsRoutes);
app.route('/v1',taxibeeServiceRoutes);
app.route('/v1',accountToolsRoutes);
// Visitor chat authenticates with its own capability; staff routes have explicit guards.
app.route("/v1", supportChatRoutes);
app.route("/v1/gas", relayStationRoutes);
app.route("/v1/gas", gasRoutes);
// Public, sign-in-free data for shared links; before the order routes' catch-all sign-in.
app.route("/v1", publicShareRoutes);
app.route("/v1", publicReceiptRoutes);
// Website maintenance: public status and "notify me" sign-up (no session), plus its guarded admin page.
app.route("/v1", websiteMaintenanceRoutes);
// UI Toolkit control center: public config + immutable R2 font serving, plus guarded admin endpoints.
app.route("/v1", uiToolkitRoutes);
app.use("/v1/merchants/me/*", requireAuth, merchantStorePlanGuard);
app.route("/v1", marketplaceRoutes);
app.route("/v1", groceriesRoutes);
app.route("/v1", hardwareRoutes);
app.route("/v1", wholesaleRoutes);
app.route("/v1", productExtrasRoutes);
app.route("/v1", guestRoutes);
app.route("/v1", videoRoutes);
app.route("/v1", videoAdminRoutes);
app.route("/v1", streamImportsRoutes);
app.route("/v1", adsRoutes);
app.route("/v1", adsAdminRoutes);
app.route("/v1", mediaRoutes);
app.route("/v1", channelsRoutes);
app.route("/v1", creatorRoutes);
app.route("/v1", liveRoutes);
app.route("/v1", causesRoutes);
app.route("/v1", clarionUpdatesRoutes);
app.route("/v1", clarionEngagementRoutes);
app.route("/v1", clarionCirclesRoutes);
app.route("/v1", circleFinanceRoutes);
app.route("/v1", saccoLiveAdmin);
app.route("/v1", circleLedgerRoutes);
app.route("/v1", celebrationRoutes);
app.route("/v1", clarionGroupsRoutes);
app.route("/v1", clarionProjectsRoutes);
app.route("/v1", projectFinanceRoutes);
app.route("/v1", clarionPetitionsRoutes);
app.route("/v1", clarionEnterpriseAdminRoutes);
app.route("/v1", clarionEnterpriseGroupRoutes);
app.route("/v1", clarionPassbookRoutes);
app.route("/v1", clarionCashbookRoutes);
app.route("/v1", clarionGroupsProRoutes);
app.route("/v1", clarionUssdRoutes);
app.route("/v1", channelsAdminRoutes);
app.route("/v1/services-platform", servicesPlatformRoutes);
app.route("/v1/spaces", spacesRoutes);
app.route("/v1/stay", stayRoutes);
app.route("/v1", phoneProofRoutes);
app.route("/v1", merchantPortalRoutes);
app.route("/v1/work", workRoutes);
app.route("/v1/talent", talentRoutes);
// Signed, expiring addresses for private Hire documents (owner and staff only); no session needed.
app.route("/v1", talentFileRoutes);
app.route("/v1/pharmacy", pharmacyRoutes);
app.route("/v1/care", careRoutes);
app.route("/v1/education", educationRoutes);
app.route("/v1", educationAdminRoutes);
app.route("/v1", schoolSubscriptionRoutes);
app.route("/v1", schoolSubscriptionCycleRoutes);
app.route("/v1", schoolAcademicTimetableRoutes);
app.route("/v1", schoolAcademicAccountRoutes);
app.route("/v1", schoolAcademicAttendanceRoutes);
app.route("/v1", schoolClassroomReadinessRoutes);
app.route("/v1", schoolPrivateClassroomRoutes);
app.route("/v1", schoolClassroomCommissioningRoutes);
app.route("/v1", schoolFormalResultsRoutes);
app.route("/v1", schoolInterimReportRoutes);
app.route("/v1", schoolAdmissionRoutes);
app.route("/v1", schoolAcademicCalendarRoutes);
app.route("/v1", schoolStaffAppointmentRoutes);
app.route("/v1", schoolSessionLessonRoutes);
app.route("/v1", schoolFormalProgressionRoutes);
app.route("/v1", schoolAcademicStatementRoutes);
app.route("/v1", schoolTuitionRoutes);
app.route("/v1", schoolCampusProgrammeRoutes);
app.route("/v1", schoolCampusResearchRoutes);
app.route("/v1", schoolAcademicGuardianRoutes);
app.route("/v1", sproutsCareRoutes);
app.route("/v1", schoolLiveAuthorizationRoutes);
app.route("/v1", schoolLiveBillingRoutes);
app.route("/v1", schoolClassroomConnectRoutes);
app.route("/v1/tv", tvRoutes);
app.route("/v1/learn", learnStudioRoutes);
app.use("/api/learn/*", practiceScope);
app.use("/api/learn/*", providerWorkspaceScope);
app.use("/api/learn/*", async (_c, next) => {
  await applyRounding().catch(() => undefined);
  await next();
});
app.route("/api/learn", learnStudioRoutes);
// Payment webhooks (Yo!, Flutterwave) authenticate via provider secrets, and
// POST /v1/practice/session works signed-out; all other routes in both routers
// apply requireAuth/adminGuard explicitly. Mount before orderRoutes' catch-all.
app.route("/v1", paymentRoutes);
app.route("/v1", practiceRoutes);
app.route("/v1", imageProviderRoutes);
app.route("/api", imageProviderRoutes);
app.route("/v1", orderRoutes);
app.route("/v1", relayRoutes);
app.route("/v1", taxipressRoutes);
app.route('/v1',travelCreditRoutes);
app.route("/v1", pushRoutes);
app.route("/v1", riderRoutes);
app.route("/v1", restaurantRoutes);
app.route("/v1", sellerOrderRoutes);
app.route("/v1", menuRoutes);
app.route("/v1", coverRoutes);
app.route("/v1", backgroundRoutes);
app.route("/v1", signatureRoutes);
app.route("/v1", logoRoutes);
app.route("/v1", foodFeedbackRoutes);
app.route("/v1", customerRestaurantRoutes);
app.route("/v1", nearbyFoodRoutes);
app.route("/v1", restaurantChatRoutes);
app.route("/v1", userRoutes);
app.route("/v1", accountDeletionRoutes);
app.route("/v1", locationRoutes);
app.route("/v1", passengerRoutes);
app.route("/v1", aiKeyRoutes);
app.route("/v1", aiFeatureRoutes);
app.route("/v1", learningAiAdminRoutes);
app.route("/v1", peebeeCourseStudioAdminRoutes);
app.route("/v1/admin/learn-studio", adminProfessionalStudioRoutes);
app.route("/v1/admin/learn-studio/media", videoMediaAdminRoutes);
app.route("/v1", appUpdatesAdminRoutes);
app.route("/v1", emailKeyRoutes);
app.route("/v1", mobileNumberRoutes);
app.route("/v1", callRoutes);
app.route("/v1", attentionRoutes);
app.route("/v1", settingsRoutes);
app.route("/v1", homeRoutes);
app.route("/v1", speechRoutes);
app.route("/v1", walletRoutes);
app.route("/v1", billRoutes);
app.route("/v1", providerTransferRoutes);
app.route("/v1", walletAccountRoutes);
app.route("/v1", purposeAccountRoutes);
app.route("/v1", clearanceRequestRoutes);
app.route("/v1", moveRoutes);
app.route("/v1", carRoutes);
app.route("/v1", carpoolRoutes);
app.route("/v1", rideshareRouteRoutes);
app.route("/v1", dealRoutes);
app.route("/v1", selfDriveRoutes);
app.route("/v1", moveAdminRoutes);
app.route("/v1", carAdminRoutes);
app.route("/v1", offersRoutes);
app.route("/v1", customerWithdrawalRoutes);
app.route("/v1", customerWithdrawalAdminRoutes);
app.route("/v1", offersAdminRoutes);
app.route("/v1", receiptsAdminRoutes);
app.route("/v1", costingAdminRoutes);
app.route("/v1", walletsRoutes);
app.route("/v1", providerWorkspaceRoutes);
app.route("/v1", stageRoutes);
app.route("/v1", stageAdminRoutes);
app.route("/v1", merchantRoutes);
// adminRoutes' admin gate is scoped to /admin/* (see admin/routes.ts), so
// mount order here is no longer load-bearing — it used to be registered as
// "*" on this shared /v1 router, which meant anything mounted after it
// inherited the admin-only check.
app.route("/v1", voiceRoutes);
app.route("/v1", adminRoutes);
app.route("/v1", platformMapRoutes);
app.route("/v1", segmentRoutes);
app.route("/v1", financialRoutes);
app.route("/v1", refundReviewRoutes);

/**
 * Anything a route throws ends up here. It is logged (Cloudflare → Workers → peebee-api → Logs), and a signed-in admin
 * is told what failed so a broken page can be diagnosed from a screenshot; everyone else gets the plain message.
 */
app.onError(async (error, c) => {
  console.error(`[api error] ${c.req.method} ${new URL(c.req.url).pathname}`, error);
  let message = "Something went wrong on our end. Please try again in a moment.";
  try {
    const user = await resolveOptionalAuth(c);
    if (user?.role === "admin") {
      message = `Server error (admin only): ${String((error as Error)?.message ?? error).slice(0, 300)} — ${c.req.method} ${new URL(c.req.url).pathname}`;
    }
  } catch {
    /* not signed in as admin */
  }
  return c.json({ error: "internal_error", message }, 500);
});

export default app;
