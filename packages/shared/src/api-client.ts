import type { StageOfflineBootstrap,StageOfflineFlags,StageOfflineIntent,StageOfflineReceipt,StageOfflineInvitation } from "./rsla-offline.js";
import type { HostStayListing, StayBlock, StayBlockInput, StayCheckoutRequest, StayCheckoutTarget, StayListing, StayListingInput, StayQuote, StaySelection } from "./stay.js";
import {persistSecuritySession} from './security-session.js';
import {providerWorkspaceHeaders} from './provider-path.js';
import {completeSecurityCheck,openAccountSecurity} from './security-dialog.js';
import type { AttentionParty, AttentionSettings, AttentionSignal, FollowUpMessage, FollowUpMessagePreview } from "./attention.js";
import type { PublicReceipt } from "./receipt.js";
import type { ProductReviewSummary, SavedProductState } from "./product-feedback.js";
import type { AppUpdatesSettings, AppUpdatesUpdate } from "./app-updates.js";
import { applyModuleAvailability, rememberModuleAvailability, type ModuleSettingsUpdate, type ModuleSettings } from "./modules.js";
import { isPracticeStorageOn } from "./practice.js";
import { endServerPractice, isServerPractice, type PracticeSessionResult, type ServerRole } from "./practice-server.js";
import type { TaxipressAssistance, TaxipressLanguage, TaxipressLuggageType, TaxipressTaxiProfile, TaxipressAdminQueueEntry, TaxipressAdminRoute, TaxipressBoardingResult, TaxipressBooking, TaxipressConfig, TaxipressDriverView, TaxipressLineEntry, TaxipressOutcome, TaxipressQueueView, TaxipressRelayRoute, TaxipressReport, TaxipressSettings, TaxipressTaxi, PublicTaxipressTicket, TaxipressSendResult } from "./taxipress.js";
import type { BagTrip, RelayAdminOrder, RelayRouteStage, RelayMerchantOrder, RelayOpenLeg, RelayOperator, RelayOperatorParcels, RelayOperatorWallet, RelayQuote, RelayRoute, RelaySettings, RelayStation, RelayStationParcels, RelayTrack } from "./relay.js";
import type { AdminRole } from "./permissions.js";
import { workMethods, type WorkProviderProfile } from "./work-client.js";
import { workAdminMethods } from "./work-admin-client.js";
import { talentMethods } from "./talent-client.js";
import { talentAdminMethods } from "./talent-admin-client.js";
import { careMethods } from "./care-client.js";
import { purposeAccountMethods } from "./purpose-accounts-client.js";
import { clearanceRequestMethods } from "./clearance-client.js";
import { educationMethods } from "./education-client.js";
import { learningCreatorMethods } from "./learn-creator.js";
import { learnStudioMethods } from "./learn-studio-client.js";
import { videoAdsMethods } from "./video-ads-client.js";
import { channelsMethods, type LiveHostView, type LiveStoreItems } from "./channels-client.js";
import { clarionCirclesMethods } from "./clarion-circles-client.js";
import { clarionPetitionsMethods } from "./clarion-petitions-client.js";
import type { PracticeRole } from "./practice.js";
import type { StoreDetailsData } from "./store-hours.js";
import type {
  FareCounter,
  FareOffer,
  RideQuote,
  RideStop,
  RideStopInput,
  ActivityLogEntry,
  AdminMerchantSettlementAccount,
  AdminMerchant,
  AdminMerchantProfileResponse,
  AdminMerchantRange,
  AdminCustomer,
  AdminOrderRow,
  AdminRider,
  CarBookingInput,
  RidePassenger,
  AiKeyAddResult,
  AiKeyMode,
  AiKeysOverview,
  EmailKeySettings,
  EmailKeysOverview,
  SavedPassenger,
  SharedTrip,
  CarDriverActive,
  ChauffeurHire,
  VipBookingQuote,
  VipFleetProfile,
  VipInventory,
  VipRequirements,
  VipPricedExtra,
  CarDriverJob,
  CarMe,
  CarOwnerRides,
  DealTermsInput,
  DriverCar,
  DriverDeals,
  OwnerDeals,
  AdminRental,
  AdminSelfDriveRenterKyc,
  SelfDriveRenterKycProfile,
  SelfDriveResidenceMethod,
  OwnerRentalVehicle,
  Rental,
  RentalVehicle,
  RentalInspection,
  RentalInspectionSubmitInput,
  CarpoolMyTrip,
  CarpoolPublishInput,
  CarpoolTrip,
  CarpoolSeatHold,
  CarWallet,
  CarConfig,
  AdminCarBooking,
  AdminCarCategory,
  AdminCarCategoryInput,
  AdminCarPartner,
  AdminCarVehicle,
  AdminMoveClaim,
  AdminMoveQueueItem,
  MoveManifestInput,
  MoveQuoteResponse,
  AdminStats,
  AuthUser,
  AvailableJob,
  Call,
  CallProviderIdentity,
  CallsAdminSettings,
  ChatMessage,
  ChatThread,
  ChatThreadDetail,
  CreateListBody,
  CreateListResponse,
  CustomerRestaurantChatThread,
  CustomerWallet,
  CustomerWalletSummary,
  CustomerWalletsResponse,
  DeliverySettings,
  MarketplaceSettings,
  StoreCollection,
  StoreDiscount,
  StoreOutletInventoryRow,
  StoreDraftOrderItem,
  StoreDraftOrder,
  StorePosSaleItem,
  StorePosSale,
  StoreStockTransfer,
  StoreCustomerLoyalty,
  StoreSupplier,
  StorePurchaseOrderItem,
  StorePurchaseOrder,
  StoreBundleItem,
  StoreBundle,
  StoreWinbackCampaign,
  StorefrontSection,
  StoreSmsLog,
  StoreDigitalProduct,
  StoreDigitalFulfillment,
  StoreLmsCourse,
  StoreLmsEnrollment,
  StoreEliteAnalytics,
  GuestSettings,
  GuestConfig,
  OrderPhoto,
  OrderPhotosConfig,
  GuestCheckoutInput,
  GuestCheckoutResult,
  GuestTrack,
  FailedPayment,
  FeeProposal,
  FuelStationOutlet,
  FuelProduct,
  FuelOutletPrice,
  FuelCode,
  FuelReceipt,
  FuelShiftSummary,
  FuelStationManager,
  FuelPumpAttendant,
  FuelStationSalesSummary,
  FuelStationWithdrawal,
  FuelStationPayoutAccount,
  IntegrationsStatus,
  IceServer,
  IncomingCall,
  ListDetail,
  ListItem,
  ListSummary,
  JawgLightStyle,
  MapsAdminSettings,
  MapsProviderIdentity,
  MerchantBalance,
  Merchant,
  MerchantCategory,
  MerchantDispute,
  MerchantMember,
  MerchantOutlet,
  MerchantPaymentSummary,
  MerchantTransaction,
  MerchantCustodyApproval,
  MerchantProviderOperation,
  MerchantPayment,
  ListPurchaseBudget,
  MerchantReconciliationRow,
  MerchantSettlement,
  MerchantSettlementAccount,
  MatchingMode,
  NavMode,
  OrderDetail,
  CheckoutBreakdown,
  OrderEvent,
  OrderRow,
  OrderOverview,
  OrderOverviewRange,
  SdpDescription,
  OrderType,
  Payment,
  PaymentProviderIdentity,
  PaymentProfileInfo,
  PaymentRoutingOverview,
  PaymentRoutingResolution,
  PaymentRoutingRule,
  PaymentScopeType,
  PlatformEnvironment,
  Restaurant,
  AdminRestaurant,
  RestaurantStatus,
  RestaurantChatMessage,
  RestaurantChatThread,
  RestaurantMenu,
  MenuCategory,
  MenuItem,
  MenuItemBadge,
  MenuItemOption,
  MobileNumberPurpose,
  Rider,
  RiderApplicant,
  RiderApplicantProfile,
  RiderSubscriptionPayment,
  RiderSubscriptionView,
  RiderProSubscriptionPayment,
  RiderProSubscriptionView,
  SavedLocation,
  SavedMobileNumber,
  Stage,
  StageContribution,
  StageCashReview,
  StageFinanceAdjustment,
  StageDetail,
  AdminStageDetail,
  AdminStageSummary,
  StageElectionSessionDetail,
  StageLoan,
  StageInstallmentTerms,StageInstallmentFlags,StageReminderPreview,
  StageMemberRole,
  StageMessage,
  StageTransaction,
  StageLoanApprovalWorkflowRow,
  StageFineType,
  StageFineSchedule,
  StageMemberProfile,
  StageReports,
  StaffMember,
  UserStatus,
  Wallet,
  WalletLedgerEntry,
  WalletShares,
  WalletTopup,
  WalletUsageReport,
} from "./domain.js";

export type PracticeWorldCounts = { customers: number; riders: number; merchants: number; stores: number; products: number; restaurants: number; menuItems: number; orders: number };
/** `coverage` is how many demo rows each module has, by module key; a module at 0 has nothing to practise with. */
export type PracticeWorldStatus = { seeded: boolean; counts: PracticeWorldCounts; coverage?: Record<string, number>; platformEnvironment?: "live" | "sandbox" };

export type CreateApiClientOptions = {
  baseUrl: string;
  /** The admin app edits the raw settings; every other app gets them narrowed to what the Live or Practice switches allow. */
  rawSettings?: boolean;
  /** Optional fetch override (tests). */
  fetchImpl?: typeof fetch;
  /** Bearer token for authenticated requests. */
  getToken?: () => string | null | undefined;
  /**
   * Called when a request made *with* a token comes back 401 — the session
   * ended somewhere other than this browser. That happens on a normal
   * expiry, but also when the account is suspended, the password is reset,
   * or the session is signed out from another device.
   *
   * Without this the app keeps rendering the cached user while every call
   * behind it fails, which looks like the app is broken rather than like
   * being logged out. Not called for a failed sign-in (no token was sent).
   */
  onUnauthorized?: () => void;
};

/** One zod validation failure, as every route's `safeParse(...).error.issues`
 * already shapes them — kept minimal (just what's needed to point at the
 * field) rather than the full zod issue type, so this file doesn't need to
 * depend on zod itself. */
export type ApiValidationIssue = { path: (string | number)[]; message: string };

/** Thrown by the API client on any non-2xx response. Keeps the raw HTTP
 * status and the server's machine-readable error code (when it sent one)
 * separate from the human-readable message, so callers can map `code` to
 * friendly copy instead of showing "API 400: invalid_category" to users.
 * `issues` is populated whenever the server's 400 came from zod rejecting
 * the request body (every route uses the same `{ error: "invalid_body",
 * issues }` shape) — see friendlyErrorMessage, which turns it into an
 * actual field-level message instead of a generic "something went wrong". */
export class ApiError extends Error {
  status: number;
  code?: string;
  issues?: ApiValidationIssue[];
  /** Extra fields from the error body, such as a quote's new price. */
  details?: Record<string, unknown>;

  constructor(status: number, code: string | undefined, message: string, issues?: ApiValidationIssue[], details?: Record<string, unknown>) {
    super(`API ${status}: ${message}`);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.issues = issues;
    this.details = details;
  }
}

/** "deliveryRatePerKm" -> "Delivery rate per km", "0.msisdn" -> "Msisdn". */
function humanizeFieldPath(path: (string | number)[]): string {
  const field = path.filter((p) => typeof p === "string").pop();
  if (!field) return "";
  const spaced = String(field).replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** Known server error codes mapped to plain-English copy. Anything not
 * listed here falls back to a generic, still-friendly message rather than
 * surfacing the raw code or HTTP status to the user. */
const FRIENDLY_ERROR_MESSAGES: Record<string, string> = {
  not_found: "We couldn't find that. It may have been removed — please refresh and try again.",
  invalid_category: "That category no longer exists. Refresh the page and try again.",
  invalid_choice: "One of the options you picked is no longer available. Please review your order and try again.",
  item_unavailable: "That item is no longer available.",
  restaurant_closed: "This restaurant is currently closed.",
  restaurant_inactive: "This restaurant isn't accepting orders right now.",
  forbidden: "You don't have permission to do that.",
  unauthorized: "Please sign in again to continue.",
  validation_error: "Some information is missing or invalid. Please check the form and try again.",
  invalid_input: "Some information is missing or invalid. Please check the form and try again.",
  network_error: "Couldn't connect. Please check your internet connection and try again.",
  payment_provider_auth_failed:
    "Flutterwave rejected the saved secret key. Ask an admin to re-enter the correct Flutterwave Secret key.",
  payment_provider_account_not_ready:
    "Flutterwave has not enabled this account for live payments. Check account activation and Uganda payment methods in Flutterwave.",
  payment_provider_rejected: "Flutterwave rejected this payment request. Check the Flutterwave payment settings and try again.",
  payment_provider_unavailable: "Flutterwave is temporarily unavailable. Please try again in a moment.",
  payment_provider_not_configured:
    "No live payment provider is configured for this action. Your balance has not been changed.",
  merchant_custody_approval_required:
    "Record an active regulated custody and safeguarding approval before enabling live merchant payments.",
  merchant_withdrawals_frozen:
    "Merchant withdrawals are temporarily paused while balances are reconciled.",
  reconciliation_mismatch:
    "Withdrawals cannot be resumed until every merchant balance matches the immutable ledger.",
  merchant_not_active: "This merchant must be approved and active before requesting a settlement.",
  merchant_amount_mismatch: "The amount you confirmed does not match the rider's payment request.",
  merchant_purchase_required: "Record at least one confirmed merchant purchase before starting delivery.",
  merchant_confirmation_pending: "A merchant payment is still waiting for the shop to confirm the amount.",
  merchant_member_not_found: "That person must create a Peebee customer account with this email or phone before being added to the merchant team.",
  owner_cannot_be_removed: "The merchant owner cannot be removed from the team.",
  merchant_kyc_incomplete: "Registration, tax ID, owner ID and business registration document are required before activation.",
};

/** Turns any error from the API client into a message safe to show a user —
 * never a raw "API 400: xxx" string, and never a bare "something went
 * wrong" when the server actually said what was wrong with the request
 * (a validation failure names the field and the reason; every other 4xx
 * still surfaces the server's own message rather than a generic fallback,
 * as long as that message doesn't look like an internal error code). Use
 * this (or an app's local wrapper around it) at every UI call site instead
 * of `err.message`. */
export function friendlyErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code && FRIENDLY_ERROR_MESSAGES[err.code]) return FRIENDLY_ERROR_MESSAGES[err.code];
    if (err.issues && err.issues.length > 0) {
      const parts = err.issues.slice(0, 3).map((issue) => {
        const field = humanizeFieldPath(issue.path);
        return field ? `${field}: ${issue.message}` : issue.message;
      });
      return `Please check: ${parts.join("; ")}`;
    }
    // A "not available yet" or a provider problem is written for the person, so say it instead of a blanket apology.
    if (err.status === 503 || (err.status === 502 && err.code?.startsWith("provider_"))) {
      const written = err.message.replace(/^API \d+: /, "");
      if (written && written !== err.code && !/^[a-z0-9_]+$/.test(written)) return written;
    }
    if (err.status >= 500 && err.message.includes("Server error (admin only)")) return err.message.replace(/^API \d+: /, "");
    if (err.status >= 500) return "Something went wrong on our end. Please try again in a moment.";
    // The server's own message, when it wrote one — most 4xx handlers in
    // this codebase already pass a plain-English `message` alongside the
    // machine-readable `error` code (see json() below), and a 401/403 in
    // particular often has a specific, useful reason ("This account has
    // been suspended", "Your role doesn't include this action") that a
    // blanket "no permission" line would bury. Only a bare code with no
    // real message left over falls through to a generic line.
    const serverMessage = err.message.replace(/^API \d+: /, "");
    if (serverMessage && serverMessage !== err.code && !/^[a-z0-9_]+$/.test(serverMessage)) {
      return serverMessage;
    }
    if (err.status === 401 || err.status === 403) return "You don't have permission to do that.";
    if (err.status === 404) return FRIENDLY_ERROR_MESSAGES.not_found;
    return "Something went wrong. Please try again.";
  }
  if (err instanceof TypeError) return FRIENDLY_ERROR_MESSAGES.network_error;
  return "Something went wrong. Please try again.";
}

/** API client for peebee-api (apps/api on Render). */
export type PharmacyQuoteItem = { name: string; strength?: string; dosage?: string; quantity: number; unitPrice: number };

export type PharmacyPrescription = {
  id: string;
  customerName: string;
  customerPhone: string | null;
  pharmacyId: string;
  pharmacyName: string;
  hasImage: boolean;
  imagePath: string | null;
  patientNotes: string;
  patientAge: number | null;
  patientGender: string | null;
  status: "pending_review" | "priced_ready" | "dispensed" | "declined" | "cancelled";
  pharmacistNotes: string;
  dosageInstructions: string;
  quotedItems: PharmacyQuoteItem[];
  quotedTotalUgx: number;
  deliveryAddress: string;
  deliveryFeeUgx: number;
  createdAt: string;
  updatedAt: string;
};

/** Raw card details for Peebee's own card form. Sent over TLS for one request, never stored. */
export type CardInput = { number: string; cvv: string; expiryMonth: string; expiryYear: string };

/** What a direct card payment needs from the customer next. `redirect` is the bank's own 3-D Secure page. */
export type PaymentNextAction =
  | { type: "pin" }
  | { type: "avs" }
  | { type: "otp"; flowRef: string; message?: string }
  | { type: "redirect"; url: string };

/** Which methods a payment screen may offer. `card.direct` false = cards go to Flutterwave's hosted page. */
export type PaymentOptions = {
  card: { available: boolean; direct: boolean };
  mobileMoney: { direct: boolean };
};

export type CardContinueInput =
  | { otp: string; flowRef: string; returnUrl?: string }
  | { card: CardInput; authorization: { mode: "pin"; pin: string } | { mode: "avs"; address: string; city: string; state: string; country: string; zipcode: string }; returnUrl?: string };

export type TaxipressBookingInput = { queueId: string; seatHoldId?: string; seats?: number; payment?: "app" | "cash"; adults?: number; children?: number; childSeats?: number; luggage?: Partial<Record<TaxipressLuggageType, number>>; assistance?: TaxipressAssistance | null; language?: TaxipressLanguage | null; forSomeoneElse?: boolean; travellerName?: string | null; travellerPhone?: string | null; emergencyPhone?: string | null; openTicket?: boolean };
/** Admin → Settings → Transaction receipts (apps/api/src/receipts). */
export type TransactionReceiptStatus = "successful" | "pending" | "abandoned" | "unsuccessful";
export type TransactionReceiptAddonType = "upsell" | "cross_sell" | "discount" | "special_offer";
export type TransactionReceiptAddonItem = {
  id: string; type: TransactionReceiptAddonType; title: string; body: string; promoCode: string; ctaLabel: string; ctaUrl: string;
  imageUrl: string; module: string; status: TransactionReceiptStatus | "all"; enabled: boolean;
};
export type TransactionReceiptAddons = {
  enabled: boolean; upsells: boolean; discounts: boolean; specialOffers: boolean; smartSuggestions: boolean; maxPerEmail: number;
  items: TransactionReceiptAddonItem[];
};
export type TransactionReceiptConfig = {
  enabled: boolean; successful: boolean; pending: boolean; abandoned: boolean; unsuccessful: boolean;
  pendingAfterMinutes: number; abandonAfterMinutes: number; lookbackHours: number; includeSandbox: boolean;
  images: boolean; routeMap: boolean; addons: TransactionReceiptAddons;
};
export type TransactionReceiptsOverview = {
  config: TransactionReceiptConfig;
  defaults: TransactionReceiptConfig;
  ready: boolean;
  emailReady: boolean;
  migration: string;
  sources: string[];
  modules: string[];
  testModules: string[];
  recent: Array<{ sourceType: string; sourceId: string; status: TransactionReceiptStatus; email: string | null; amount: number; module: string | null; reference: string | null; outcome: string; error: string | null; createdAt: string }>;
  counts: Array<{ status: TransactionReceiptStatus; outcome: string; count: number }>;
};

export function createApiClient({ baseUrl, fetchImpl, getToken, onUnauthorized, rawSettings }: CreateApiClientOptions) {
  const root = baseUrl.replace(/\/$/, "");
  const f = fetchImpl ?? fetch;

  function authHeaders(): Record<string, string> {
    const token = getToken?.();
    return token ? { Authorization: `Bearer ${token}`, ...providerWorkspaceHeaders() } : {};
  }

  async function json<T>(res: Response, anonymous = false): Promise<T> {
    if (!res.ok) {
      // A practice session lasts a day. When it ends, the person goes back to their own session instead of being signed out.
      if (!anonymous && res.status === 401 && isServerPractice() && typeof window !== "undefined") {
        endServerPractice();
        window.location.replace("/");
      } else if (!anonymous && res.status === 401 && getToken?.()) onUnauthorized?.();
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      const code = typeof body.error === "string" ? body.error : undefined;
      const message = (typeof body.message === "string" ? body.message : undefined) ?? code ?? res.statusText;
      const issues = body.issues as ApiValidationIssue[] | undefined;
      const details = { ...body };
      delete details.error;
      delete details.message;
      delete details.issues;
      throw new ApiError(res.status, code, message, issues, Object.keys(details).length ? details : undefined);
    }
    return (await res.json()) as T;
  }

  const sessionChecks = new Map<string,Promise<any>>();
  const rotations = new Map<string,string>();
  const latestToken=(token:string):string=>{let current=token;for(let i=0;i<8&&rotations.has(current);i++)current=rotations.get(current)!;return current;};
  async function securityCall(path:string,data:object|undefined,headers:Record<string,string>,baseline:()=>string|null|undefined,rotate?:(next:any)=>void) {
    if (getToken?.() !== baseline()) throw new ApiError(409,'session_changed','The signed-in account changed.');
    const res=await f(root+'/v1/security'+path,{method:data?'POST':'GET',headers:{'Content-Type':'application/json',...headers},...(data?{body:JSON.stringify(data)}:{})});
    if (getToken?.() !== baseline()) { await res.body?.cancel(); throw new ApiError(409,'session_changed','The signed-in account changed.'); }
    const result=await json<any>(res);
    if(typeof result?.token==='string'&&result.user)rotate?.(result);
    return result;
  }
  async function request<T>(path: string, init?: RequestInit, anonymous = false): Promise<T> {
    let baseline=getToken?.();
    const headers:Record<string,string>={...(typeof FormData !== "undefined" && init?.body instanceof FormData?{}:{'Content-Type':'application/json'}),...Object.fromEntries(new Headers(anonymous?{}:authHeaders()).entries()),...Object.fromEntries(new Headers(init?.headers).entries())};
    for(let attempt=0;attempt<3;attempt++) {
      const response=await f(root+path,{...init,headers});
      if(!anonymous && getToken?.()!==baseline){
        const current=getToken?.(),authorization=headers.Authorization||headers.authorization||'';
        // Another request may just have completed MFA for this same session.
        // Retry an obsolete authentication response; never clear the new login.
        if(baseline&&current&&latestToken(baseline)===current&&authorization==='Bearer '+baseline){
          baseline=current;headers.Authorization='Bearer '+current;delete headers.authorization;
          if(response.status===401||response.status===428){await response.body?.cancel();continue;}
        }else{await response.body?.cancel();throw new ApiError(409,'session_changed','The signed-in account changed.');}
      }
      if(!anonymous&&response.status===428){
        const data=await response.clone().json().catch(()=>null);
        if(['security_verification_required','security_enrollment_required'].includes(data?.error)){
          const proofHeaders={Authorization:headers.Authorization||headers.authorization||''};
          const call=(p:string,b?:object)=>securityCall(p,b,proofHeaders,()=>baseline,next=>{
            const previous=proofHeaders.Authorization.replace(/^Bearer /,'');
            rotations.set(previous,next.token);if(rotations.size>64)rotations.delete(rotations.keys().next().value!);
            if(previous===baseline){persistSecuritySession(previous,next.token,next.user);baseline=getToken?.();}
            proofHeaders.Authorization='Bearer '+next.token;headers.Authorization='Bearer '+next.token;delete headers.authorization;
          });
          const session=data.error==='security_enrollment_required'||data.challenge?.purpose==='session';
          const key=headers.Authorization||headers.authorization||'';
          let pending=session?sessionChecks.get(key):undefined;
          if(!pending){pending=completeSecurityCheck(data,call);if(session)sessionChecks.set(key,pending);}
          let result;try{result=await pending;}finally{if(session)sessionChecks.delete(key);}
          const rotated=latestToken(key.replace(/^Bearer /,''));
          if(rotated!==key.replace(/^Bearer /,'')) {
            if(baseline===key.replace(/^Bearer /,'')&&getToken?.()===rotated)baseline=rotated;
            headers.Authorization='Bearer '+rotated;delete headers.authorization;
          }
          if(getToken?.()!==baseline)throw new ApiError(409,'session_changed','The signed-in account changed.');
          if(result?.grant)headers['x-security-grant']=result.grant;
          continue;
        }
      }
      const data=await json<T>(response,anonymous);
      // Complete MFA before handing an authentication result to a client UI.
      if(!anonymous&&path.startsWith('/v1/auth/')&&path!=='/v1/auth/me'&&typeof (data as any)?.token==='string'&&(data as any)?.user){
        const accepted=await request<{user:AuthUser}>('/v1/auth/me',{headers:{Authorization:'Bearer '+(data as any).token}});
        if(getToken?.()!==baseline)throw new ApiError(409,'session_changed','The signed-in account changed.');
        return {...data,token:latestToken((data as any).token),user:accepted.user};
      }
      return data;
    }
    throw new ApiError(428,'security_retry_required','Start this action again to complete security verification.');
  }

  async function activateRequestedProfile<T extends { token: string; user: AuthUser; riderStatus?: "pending_verification"; profileRequired?: "customer" | "rider"; showExploreWelcome?: boolean }>(
    result: T,
    role: "customer" | "rider" | "admin",
  ): Promise<{ token: string; user: AuthUser; riderStatus?: "pending_verification"; showExploreWelcome?: boolean }> {
    if (!result.profileRequired) return result;
    const profile = result.profileRequired;
    const copy = profile === "rider"
      ? "Add a rider profile to this Peebee account? This uses the same login, adds no admin access, and rider verification is still required."
      : "Add a customer profile to this Peebee account? This uses the same login and adds no admin access.";
    const accepted = typeof window !== "undefined" && window.confirm(copy);
    if (!accepted) {
      throw new ApiError(409, "profile_required", `A ${profile} profile is needed to continue in this app.`);
    }
    const activated = await request<{ token: string; user: AuthUser; riderStatus?: "pending_verification" }>("/v1/auth/profiles/activate", {
      method: "POST",
      headers: { Authorization: `Bearer ${result.token}` },
      body: JSON.stringify({ role, consent: true }),
    });
    return { ...activated, showExploreWelcome: result.showExploreWelcome };
  }

  return {
    stayListings: (area?: string) => request<{ listings: StayListing[] }>(`/v1/stay/listings${area ? `?area=${encodeURIComponent(area)}` : ""}`, undefined, true),
    stayQuote: (id: string, selection: StaySelection) => request<{ quote: StayQuote }>(`/v1/stay/listings/${encodeURIComponent(id)}/quote`, { method: "POST", body: JSON.stringify(selection) }, true),
    stayCheckoutCapabilities: () => request<{ checkoutReviewEnabled: boolean }>("/v1/stay/checkout-capabilities", undefined, true),
    createStayCheckout: (id: string, input: StayCheckoutRequest) => request<{ checkout: StayCheckoutTarget }>(`/v1/stay/listings/${encodeURIComponent(id)}/checkout`, { method: "POST", body: JSON.stringify(input) }),
    getStayCheckout: (id: string) => request<{ checkout: StayCheckoutTarget }>(`/v1/stay/checkout/${encodeURIComponent(id)}`),
    releaseStayCheckout: (id: string) => request<{ ok: boolean }>(`/v1/stay/checkout/${encodeURIComponent(id)}`, { method: "DELETE" }),
    stayHostListings: () => request<{ listings: HostStayListing[]; hostFeeBps: number }>("/v1/stay/host/listings"),
    createStayListing: (input: StayListingInput & { arrivalInstructions: string }) => request<{ listing: HostStayListing; ratePreview: { base: number; hostFeeBps: number; feeUgx: number; hostNetUgx: number; unit: "hour" | "night" } }>("/v1/stay/host/listings", { method: "POST", body: JSON.stringify(input) }),
    stayHostBlocks: (id: string) => request<{ blocks: StayBlock[] }>(`/v1/stay/host/listings/${encodeURIComponent(id)}/blocks`),
    addStayHostBlock: (id: string, input: StayBlockInput) => request<{ block: StayBlock }>(`/v1/stay/host/listings/${encodeURIComponent(id)}/blocks`, { method: "POST", body: JSON.stringify(input) }),
    removeStayHostBlock: (id: string, blockId: string) => request<{ ok: boolean }>(`/v1/stay/host/listings/${encodeURIComponent(id)}/blocks/${encodeURIComponent(blockId)}`, { method: "DELETE" }),
    spaces: <T>(path:string,body?:unknown)=>request<T>("/v1/spaces"+path,body===undefined?{}:{method:"POST",body:JSON.stringify(body)}),
    adminStayListings: () => request<{ listings: HostStayListing[] }>("/v1/stay/admin/listings"),
    adminSetStayListingStatus: (id: string, status: HostStayListing["status"]) => request<{ status: HostStayListing["status"] }>(`/v1/stay/admin/listings/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ status }) }),
    pharmacyStores: () => request<{ stores: Array<{ id:string; name:string; business:string; store:string; approval:string|null; review:string|null; feedback:string|null }> }>("/v1/pharmacy/applications"),
    submitPharmacyLicence: (body:FormData) => request<{ok:true}>("/v1/pharmacy/applications",{method:"POST",body}),
    pharmacyReviewQueue: () => request<{ applications: Array<{id:string; name:string; address:string; business:string; licence_number:string; submitted_at:string}> }>("/v1/pharmacy/admin/applications"),
    reviewPharmacyLicence: (id:string, decision:"approved"|"returned", feedback?:string) =>
      request<{ok:true}>("/v1/pharmacy/admin/applications/"+encodeURIComponent(id), {method:"POST", body:JSON.stringify({decision,feedback})}),
    async pharmacyLicencePhoto(id:string) {
      const response = await f(root+"/v1/pharmacy/admin/applications/"+encodeURIComponent(id)+"/photo", {headers:authHeaders(),cache:"no-store"});
      if (!response.ok) throw new Error("Could not load the licence photo.");
      return response.blob();
    },
    providerAccounts: () => request<import('./provider-workspaces.js').ProviderDirectory>('/v1/providers/accounts'),
    /** The one Provider profile: identity (never a phone number) plus each service's onboarding details. */
    providerProfile: () => request<import('./provider-profile.js').ProviderProfile>('/v1/providers/profile'),
    providerSession: (role: 'customer' | 'rider') => request<{token: string; user: AuthUser}>('/v1/providers/session', {method: 'POST', body: JSON.stringify({role})}),
    providerFuelSession: (accountId: string, kind:'manager'|'attendant') => request<{token:string; kind:'manager'|'attendant'; outletId:string}>('/v1/providers/fuel/session',{method:'POST',body:JSON.stringify({accountId,kind})}),
    providerConnectFuel: (fuelToken:string) => request<{ok:true}>('/v1/providers/fuel/connect',{method:'POST',body:JSON.stringify({fuelToken,consent:true})}),
    providerLogin: (identifier: string, password: string) => request<{token: string; user: AuthUser}>('/v1/auth/login', {method: 'POST', body: JSON.stringify({identifier,password,role:'customer'})}),
    getUnreadFollowUpMessage: () => request<{ message: FollowUpMessagePreview | null }>("/v1/attention/messages/unread"),
    getFollowUpMessages: (orderId: string, recipientId: string) => request<{ messages: FollowUpMessage[] }>(`/v1/orders/${encodeURIComponent(orderId)}/follow-up/messages/${encodeURIComponent(recipientId)}`),
    readFollowUpMessages: (orderId: string, recipientId: string) => request<{ ok: boolean }>(`/v1/orders/${encodeURIComponent(orderId)}/follow-up/messages/${encodeURIComponent(recipientId)}/read`, { method: "POST", body: "{}" }),
    sendFollowUpMessage: (orderId: string, recipientId: string, body: string) => request<{ ok: boolean }>(`/v1/orders/${encodeURIComponent(orderId)}/follow-up/messages`, { method: "POST", body: JSON.stringify({ recipientId, body }) }),
    getAttentionSettings: () => request<{ settings: AttentionSettings; available: boolean }>("/v1/attention/settings"),
    getFollowUp: (orderId: string) => request<{ parties: AttentionParty[]; active: boolean }>(`/v1/orders/${encodeURIComponent(orderId)}/follow-up`),
    startAttention: (orderId: string, input: { recipientId: string; reason: string; mode: "tap" | "hold" }) => request<{ id: string; settings: AttentionSettings }>(`/v1/orders/${encodeURIComponent(orderId)}/attention`, { method: "POST", body: JSON.stringify(input) }),
    attentionAction: (id: string, action: "stop" | "heartbeat" | "acknowledge") => request<{ ok: boolean }>(`/v1/attention/${encodeURIComponent(id)}/${action}`, { method: "POST", body: "{}" }),
    getIncomingAttention: () => request<{ signal: AttentionSignal | null; settings: AttentionSettings }>("/v1/attention/incoming"),
    adminSetAttention: (settings: AttentionSettings) => request<{ settings: AttentionSettings }>("/v1/admin/order-attention", { method: "PUT", body: JSON.stringify(settings) }),
    baseUrl: root,

    async getHealth(): Promise<{ ok: boolean; service?: string }> {
      return json(await f(`${root}/health`));
    },

    // Auth — registration accepts either a phone number or an email (at
    // least one is required); login accepts either as the identifier.
    async register(input: {
      phone?: string;
      email?: string;
      name: string;
      password: string;
      role?: "customer" | "rider";
      inviteCode?: string;
    }) {
      return request<{ token: string; user: AuthUser; riderStatus?: "pending_verification"; verifyDevCode?: string; inviteApplied?: boolean; inviteBenefits?: string[] }>(
        "/v1/auth/register",
        { method: "POST", body: JSON.stringify(input) },
      );
    },
    async login(input: { identifier: string; password: string; role?: "customer" | "rider" | "admin" }) {
      const role = input.role ?? "customer";
      const result = await request<{ token: string; user: AuthUser; profileRequired?: "customer" | "rider"; showExploreWelcome?: boolean }>("/v1/auth/login", {
        method: "POST",
        body: JSON.stringify({ ...input, role }),
      });
      return activateRequestedProfile(result, role);
    },
    /**
     * Ends the current session server-side. Dropping the token from local
     * storage only hides it from this browser — until the server records it
     * as revoked, a copy taken beforehand still works. Callers should clear
     * local storage regardless of whether this succeeds.
     */
    async manageAccountSecurity() {
      let baseline=getToken?.();const headers=authHeaders();
      return openAccountSecurity((path,data)=>securityCall(path,data,headers,()=>baseline,next=>{
        const previous=(headers.Authorization||'').replace(/^Bearer /,'');
        if(previous===baseline){persistSecuritySession(previous,next.token,next.user);baseline=getToken?.();}
        headers.Authorization='Bearer '+next.token;
      }));
    },
    getSecurityEvents:()=>request<{events:{id:string;created_at:string;actor_kind:string;event:string}[]}>('/v1/admin/security/events'),
    async getSecurityPolicy() { return request<{settings:Record<string,boolean|number>;ready:boolean}>('/v1/admin/security/policy'); },
    async setSecurityPolicy(settings:Record<string,boolean|number>) { return request<{settings:Record<string,boolean|number>}>('/v1/admin/security/policy',{method:'PUT',body:JSON.stringify(settings)}); },
    async logout() {
      return request<{ ok: true }>("/v1/auth/logout", { method: "POST" });
    },
    /** Sign in/up with Google — `idToken` is the credential Google Identity Services hands the client. */
    async googleAuth(idToken: string, role: "customer" | "rider" = "customer") {
      const result = await request<{ token: string; user: AuthUser; riderStatus?: "pending_verification"; profileRequired?: "customer" | "rider"; showExploreWelcome?: boolean }>("/v1/auth/google", {
        method: "POST",
        body: JSON.stringify({ idToken, role }),
      });
      return activateRequestedProfile(result, role);
    },
    async activateProfile(role: "customer" | "rider", token?: string) {
      return request<{ token: string; user: AuthUser; riderStatus?: "pending_verification" }>("/v1/auth/profiles/activate", {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: JSON.stringify({ role, consent: true }),
      });
    },
    async getAuthConfig() {
      return request<{ googleClientId: string | null }>("/v1/auth/config");
    },
    async me() {
      return request<{ user: AuthUser }>("/v1/auth/me");
    },

    // Onboarding verification (either phone or email confirms the account)
    async requestVerification(channel: "sms" | "email") {
      return request<{ sent: true; channel: "sms" | "email"; target: string; devCode?: string }>(
        "/v1/auth/verify/request",
        { method: "POST", body: JSON.stringify({ channel }) },
      );
    },
    async confirmVerification(channel: "sms" | "email", code: string) {
      return request<{ user: AuthUser }>("/v1/auth/verify/confirm", {
        method: "POST",
        body: JSON.stringify({ channel, code }),
      });
    },

    // Forgot password — public, works while signed out.
    async requestPasswordReset(identifier: string) {
      return request<{ sent: true; channel?: "sms" | "email"; target?: string; devCode?: string; retryAfterSeconds?: number }>(
        "/v1/auth/password/reset/request",
        { method: "POST", body: JSON.stringify({ identifier }) },
      );
    },
    async confirmPasswordReset(identifier: string, code: string, newPassword: string) {
      return request<{ token: string; user: AuthUser }>("/v1/auth/password/reset/confirm", {
        method: "POST",
        body: JSON.stringify({ identifier, code, newPassword }),
      });
    },

    /** Change password while signed in, given the current one — e.g. from an account settings
     * page. Returns a fresh token for this session (unaffected); every other signed-in session
     * is ended. */
    async changePassword(currentPassword: string, newPassword: string) {
      return request<{ token: string; user: AuthUser }>("/v1/auth/password/change", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
    },

    /** Whether the signed-in customer can delete their account now, and if not, why. */
    async accountUsername() {
      return request<import("./account-username.js").AccountUsername>("/v1/users/me/username");
    },
    async accountUsernameAvailable(u: string) {
      return request<import("./account-username.js").UsernameAvailability>(
        `/v1/users/me/username/available?u=${encodeURIComponent(u)}`,
      );
    },
    discoverySettings(settings?: import("./account-username.js").DiscoverySettings) {
      return request<import("./account-username.js").DiscoverySettings>("/v1/users/discovery/settings",
        settings ? { method: "PUT", body: JSON.stringify(settings) } : {});
    },
    async discoveryPhoto(id: string) {
      const response = await f(`${root}/v1/users/discovery/photo/${encodeURIComponent(id)}`, { headers: authHeaders() });
      if (!response.ok) throw new Error("Photo unavailable");
      return response.blob();
    },
    peopleMessages(peer = "") {
      return request<{messages: import("./account-username.js").PeopleMessage[]}>("/v1/users/discovery/messages?peer="+encodeURIComponent(peer));
    },
    sendPeopleMessage(peer: string, body: string, campaign?: string) {
      return request<{ok:boolean}>("/v1/users/discovery/messages",{method:"POST", body: JSON.stringify({peer,body,campaign})});
    },
    async searchAccountUsernames(username: string) {
      return request<{ profiles: import("./account-username.js").DiscoverableProfile[]; minPrefixLength: number }>(
        `/v1/users/discovery/search?q=${encodeURIComponent(username)}`,
      );
    },
    async accountProfileByUsername(username: string) {
      return request<{ profile: import("./account-username.js").DiscoverableProfile }>(
        `/v1/users/discovery/profiles/${encodeURIComponent(username)}`,
      );
    },
    async requestAccountContactChange(channel: "email" | "sms", target: string, password: string) {
      return request<{ id: string; target: string }>("/v1/account-tools/contact/request", {
        method: "POST", body: JSON.stringify({ channel, target, password }),
      });
    },
    async confirmAccountContactChange(id: string, code: string) {
      return request<{ user: AuthUser }>("/v1/account-tools/contact/confirm", {
        method: "POST", body: JSON.stringify({ id, code }),
      });
    },
    async saveAccountUsername(username: string) {
      return request<{ username: string }>("/v1/users/me/username", { method: "PATCH", body: JSON.stringify({ username }) });
    },
    async adminAccountUsernamePolicy() {
      return request<{ settings: import("./account-username.js").UsernamePolicy }>("/v1/admin/account-usernames");
    },
    async adminSetAccountUsernamePolicy(settings: import("./account-username.js").UsernamePolicy) {
      return request<{ settings: import("./account-username.js").UsernamePolicy }>("/v1/admin/account-usernames", { method: "PUT", body: JSON.stringify(settings) });
    },
    async accountDeletionStatus() {
      return request<{ enabled: boolean; blocker: string | null }>("/v1/users/me/deletion");
    },

    /** Permanently deletes the signed-in customer's account. `password` is required unless the account has none (Google sign-in). */
    async deleteAccount(password?: string) {
      return request<{ deleted: boolean }>("/v1/users/me/delete", {
        method: "POST",
        body: JSON.stringify({ confirm: "DELETE", password }),
      });
    },

    // Lists
    async createList(body: CreateListBody = {}) {
      return request<CreateListResponse>("/v1/lists", { method: "POST", body: JSON.stringify(body) });
    },
    async getHomeContext() {
      return request<{ history: import("./home-personalization.js").HomeHistoryEntry[] }>("/v1/home/context");
    },
    async getRecentLists(limit = 10) {
      return request<{ lists: ListSummary[] }>(`/v1/lists/recent?limit=${limit}`);
    },
    async getRecentPlaces() {
      return request<{ places: Array<{ area: string | null; address: string | null; lat: number | null; lng: number | null; last_at: string }> }>(
        "/v1/orders/recent-places",
      );
    },
    async resendOrder(orderId: string) {
      return request<{ order: OrderRow }>(`/v1/orders/${orderId}/resend`, { method: "POST" });
    },
    async getList(listId: string) {
      return request<ListDetail>(`/v1/lists/${listId}`);
    },

    // Voice notes — transcribes a recorded shopping list into items
    async transcribeVoiceNote(audio: Blob, options: { extractItems?: boolean } = {}) {
      const form = new FormData();
      form.append("audio", audio, "note.webm");
      if (options.extractItems === false) form.append("extractItems", "false");
      const res = await f(`${root}/v1/voice/transcribe`, {
        method: "POST",
        headers: authHeaders(),
        body: form,
      });
      return json<{ transcript: string; items: Array<{ name: string; quantity: number }> }>(res);
    },

    // Image search — identifies a product photo into concise search keywords
    async describeSearchImage(image: Blob) {
      const form = new FormData();
      form.append("image", image, "search.jpg");
      const res = await f(`${root}/v1/voice/describe-image`, {
        method: "POST",
        headers: authHeaders(),
        body: form,
      });
      return json<{ query: string }>(res);
    },

    // Orders
    async createOrder(input: {
      listId: string;
      type?: OrderType;
      /** A passenger ride rather than a goods parcel — only meaningful with type: "parcel". */
      isRide?: boolean;
      pickupArea?: string;
      pickupAddress?: string;
      pickupLat?: number;
      pickupLng?: number;
      destinationArea?: string;
      destinationAddress?: string;
      destinationLat?: number;
      destinationLng?: number;
      paymentRail?: "escrow" | "float";
      estimatedTotal?: number;
      expectedFare?: number;
      /** A ride booked for someone else. */
      passenger?: RidePassenger;
      /** Boda rides: ordered stops between pickup and destination. */
      stops?: RideStopInput[];
      /** Boda rides: Name your fare — the customer's own price, within the quote's band. */
      fareOffer?: number;
      /** A long parcel dropped at a petrol station: bring it to the door, or collect it there. */
      relayLastMile?: "door" | "collect" | "meet";
      /** A long goods parcel: by matatu relay (default when offered) or one boda all the way. */
      deliveryMode?: "rider" | "relay";
      /** With relayLastMile "meet": the stage where the customer meets the matatu. */
      relayMeetStageId?: string;
      parcelReview?: { amount: number; relayPlanKey?: string; lastMile?: "door" | "collect" | "meet" | "pending" };
      parcelRecipient?: { name: string; phone?: string };
      parcelMeta?: {
        count?: number;
        size?: "small" | "medium" | "large";
        weightKg?: number;
        fragile?: boolean;
        handlingClass?: string;
        declaredValue?: number;
        prohibitedAccepted?: boolean;
      };
    }, requestKey?: string) {
      return request<{ order: OrderRow }>("/v1/orders", { method: "POST", body: JSON.stringify(input), ...(requestKey ? { headers: { "Idempotency-Key": requestKey } } : {}) });
    },
    async getActiveOrder(scope?: "ride") {
      return request<{
        activeOrder: OrderRow | null;
        pendingFeeProposal: FeeProposal | null;
        rideStops?: RideStop[];
        fareOffer?: FareOffer | null;
        fareCounters?: FareCounter[];
      }>(scope === "ride" ? "/v1/orders/active?scope=ride" : "/v1/orders/active");
    },
    /** The app's boda quote through any stops, with the Name-your-fare band. */
    async getRideQuote(input: { pickupLat: number; pickupLng: number; destinationLat: number; destinationLng: number; stops?: Array<{ lat: number; lng: number }> }) {
      const params = new URLSearchParams({
        pickupLat: String(input.pickupLat),
        pickupLng: String(input.pickupLng),
        destinationLat: String(input.destinationLat),
        destinationLng: String(input.destinationLng),
      });
      if (input.stops?.length) params.set("stops", input.stops.map((s) => `${s.lat},${s.lng}`).join(";"));
      return request<RideQuote>(`/v1/rides/quote?${params}`);
    },
    /** Customer raises their offer (amount) or switches to the app's standard fare. */
    async raiseFareOffer(orderId: string, input: { amount: number } | { standard: true }, idempotencyKey?: string) {
      return request<{ order: OrderRow; fareOffer: FareOffer | null; fareCounters: FareCounter[] }>(`/v1/orders/${orderId}/fare-offer`, {
        method: "POST",
        body: JSON.stringify(input),
        headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      });
    },
    async getFareCounters(orderId: string) {
      return request<{ fareOffer: FareOffer | null; counters: FareCounter[] }>(`/v1/orders/${orderId}/fare-counters`);
    },
    /** Rider counters a customer's offer. Accepting the offer itself is the normal claim/apply. */
    async counterFareOffer(orderId: string, amount: number, idempotencyKey?: string) {
      return request<{ counter: { id: string; amount: number; expiresAt: string } }>(`/v1/orders/${orderId}/fare-counters`, {
        method: "POST",
        body: JSON.stringify({ amount }),
        headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      });
    },
    async getRideStops(orderId: string) {
      return request<{ stops: RideStop[] }>(`/v1/orders/${orderId}/stops`);
    },
    /** Rider: arrived at stop N (only the next pending stop, only while the passenger is aboard). */
    async arrivedAtStop(orderId: string, position: number) {
      return request<{ stops: RideStop[]; order: OrderRow }>(`/v1/orders/${orderId}/stops/${position}/arrived`, { method: "POST" });
    },
    /** Rider: leaving stop N for the next stop / the destination. */
    async continueFromStop(orderId: string, position: number) {
      return request<{ stops: RideStop[]; order: OrderRow }>(`/v1/orders/${orderId}/stops/${position}/continue`, { method: "POST" });
    },

    // Restaurant browsing + food checkout — see apps/api/src/restaurants/customer.ts.
    /** Dishes from open food businesses within `radiusKm` (straight line) of the customer,
     * featured first then nearest. Without lat/lng: open businesses' dishes, no distance. */
    async foodNearbyItems(params: { lat?: number | null; lng?: number | null; radiusKm?: number; q?: string } = {}) {
      const qs = new URLSearchParams();
      if (params.lat != null && params.lng != null) { qs.set("lat", String(params.lat)); qs.set("lng", String(params.lng)); }
      if (params.radiusKm != null) qs.set("radiusKm", String(params.radiusKm));
      if (params.q) qs.set("q", params.q);
      const query = qs.toString();
      return request<{ items: FoodNearbyItem[]; located: boolean; radiusKm: number; paused?: boolean }>(`/v1/food/nearby-items${query ? `?${query}` : ""}`);
    },
    /** Signature dishes across every venue of one type (the Eat venue homes), most ordered first.
     * Each entry carries the venue and the full dish with its options. */
    async foodSignatureDishes(type: import("./food-business.js").FoodBusinessType) {
      return request<{ dishes: FoodSignatureDish[]; paused?: boolean }>(`/v1/food/signature-dishes?type=${encodeURIComponent(type)}`);
    },
    /** Replace the venue's signature dishes list (order = display order). Empty clears it. */
    async setSignatureDishes(itemIds: string[]) {
      return request<{ itemIds: string[] }>("/v1/restaurants/me/menu/signature", { method: "PUT", body: JSON.stringify({ itemIds }) });
    },
    /** Venue background scene: `light` (daytime) or `dark` (optional evening version). */
    async uploadRestaurantBackground(file: Blob, variant: "light" | "dark") {
      const form = new FormData(); form.append("file", file, "background.jpg");
      const response = await f(`${root}/v1/restaurants/me/background?variant=${variant}`, { method: "POST", headers: authHeaders(), body: form });
      if (!response.ok) throw new Error(response.status === 503 ? "Venue backgrounds are being enabled. Please try again shortly." : "Could not save your background. Use a JPG, PNG or WebP image under 4 MB.");
      return response.json() as Promise<{ ok: true; variant: "light" | "dark"; key: string }>;
    },
    async removeRestaurantBackground(variant: "light" | "dark") {
      return request<{ ok: true }>(`/v1/restaurants/me/background?variant=${variant}`, { method: "DELETE" });
    },
    async restaurantBackgroundBlob(id: string, variant: "light" | "dark", revision?: string) {
      const response = await f(`${root}/v1/restaurants/${encodeURIComponent(id)}/background?variant=${variant}${revision ? `&v=${encodeURIComponent(revision)}` : ""}`, { headers: authHeaders() });
      if (!response.ok) throw new Error("Background unavailable");
      return response.blob();
    },
    async listRestaurants() {
      return request<{ restaurants: Restaurant[]; /** Food ordering is switched off by an admin. */ paused?: boolean }>("/v1/restaurants");
    },
    /**
     * The exact delivery fee for an order from a food business to a location. For one delivery
     * shared with another business (`alsoFrom`, its cart ordered together with this one) or with an
     * unpaid order (`bundleWith`), `shared` splits it into what each order is charged: the first
     * pickup's own delivery, and what this extra stop adds.
     */
    async getRestaurantDeliveryQuote(id: string, input: { lat?: number | null; lng?: number | null; alsoFrom?: string | null; bundleWith?: string | null }) {
      const params = new URLSearchParams();
      if (input.lat != null && input.lng != null) { params.set("lat", String(input.lat)); params.set("lng", String(input.lng)); }
      if (input.alsoFrom) params.set("alsoFrom", input.alsoFrom);
      if (input.bundleWith) params.set("bundleWith", input.bundleWith);
      return request<{
        deliveryFee: number;
        distanceKm: number | null;
        shared?: { firstPickup: { name: string; fee: number }; addedStop: { name: string; fee: number } };
      }>(`/v1/restaurants/${encodeURIComponent(id)}/delivery-quote?${params}`);
    },
    async getRestaurant(id: string) {
      return request<{ restaurant: Restaurant }>(`/v1/restaurants/${id}`);
    },
    async getRestaurantMenu(id: string) {
      return request<RestaurantMenu>(`/v1/restaurants/${id}/menu`);
    },
    /** Server computes every price from the menu — the client only ever
     * says *which* item/choices, never what they cost. */
    async orderFromRestaurant(
      restaurantId: string,
      input: {
        items: Array<{ menuItemId: string; quantity: number; choiceIds?: string[] }>;
        destinationArea?: string;
        destinationAddress?: string;
        destinationLat?: number;
        destinationLng?: number;
        paymentRail?: "escrow" | "float";
        bundleWithOrderId?: string;
        expectedTotal?: number;
      },
    ) {
      return request<{ order: OrderRow }>(`/v1/restaurants/${restaurantId}/order`, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async getDeliveryBundleCandidates() {
      return request<{ orders: Array<{ id: string; restaurant_id: string | null; restaurant_name: string | null; pickup_address: string | null; pickup_lat: number; pickup_lng: number; destination_lat: number; destination_lng: number; delivery_fee: number | null; estimated_total: number | null }> }>("/v1/orders/bundle-candidates");
    },
    async closeDeliveryBundleWindow(orderId: string) {
      return request<{ ok: boolean }>(`/v1/orders/${orderId}/bundle-window/close`, { method: "POST" });
    },
    async getOrder(orderId: string) {
      return request<OrderDetail>(`/v1/orders/${orderId}`);
    },
    // Relay delivery (boda -> matatu -> boda for long parcels).
    async getRelayQuote(input: { pickupLat: number; pickupLng: number; destinationLat: number; destinationLng: number; pickupName?: string; destinationName?: string }) {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(input)) if (value != null && value !== "") params.set(key, String(value));
      return request<{
        relay: RelayQuote | null;
        /** One boda all the way, along the road. */ boda?: { distanceKm: number; fee: number };
        /** "Direct" is promised in under this many hours (admin setting). */ directMaxHours?: number;
      }>(`/v1/relay/quote?${params}`);
    },
    async trackRelayOrder(orderId: string) {
      return request<RelayTrack>(`/v1/relay/orders/${encodeURIComponent(orderId)}/track`);
    },
    /** Waiting at the petrol station: send a rider to the door, paying the last leg from the wallet. */
    async sendRelayRider(orderId: string, opts?: { idempotencyKey?: string; expectedFee?: number }) {
      return request<{ orderId: string; charged: number; intentId?: string; status?: string }>(
        `/v1/relay/orders/${encodeURIComponent(orderId)}/send-rider`,
        {
          method: "POST",
          body: JSON.stringify(opts?.expectedFee != null ? { expectedFee: opts.expectedFee } : {}),
          ...(opts?.idempotencyKey ? { headers: { "Idempotency-Key": opts.idempotencyKey } } : {}),
        },
      );
    },
    async confirmParcelPickup(orderId: string, pickupCode: string) {
      return request<{ ok: boolean; custodyState: string }>(`/v1/orders/${encodeURIComponent(orderId)}/parcel-pickup`, {
        method: "POST",
        body: JSON.stringify({ pickupCode }),
      });
    },
    async reportParcelIncident(orderId: string, input: { kind: import("./relay.js").ParcelIncidentKind; notes?: string; evidence?: Record<string, unknown> }) {
      return request<{ incident: import("./relay.js").ParcelIncident }>(`/v1/relay/orders/${encodeURIComponent(orderId)}/incidents`, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async adminRetryRelaySettlement(orderId: string) {
      return request<{ orderId: string; legsSettled: number; orderSettled: boolean; remainingPending: number }>(
        `/v1/admin/relay/orders/${encodeURIComponent(orderId)}/retry-settlement`,
        { method: "POST", body: "{}" },
      );
    },
    async adminListParcelIncidents(filters?: { status?: string; environment?: string }) {
      const q = new URLSearchParams(Object.entries(filters ?? {}).filter((x): x is [string, string] => typeof x[1] === "string" && x[1].length > 0));
      return request<{ incidents: import("./relay.js").ParcelIncident[]; ready: boolean }>(`/v1/admin/relay/incidents${q.size ? `?${q}` : ""}`);
    },
    async adminResolveParcelIncident(incidentId: string, input: { status: "investigating" | "resolved" | "closed"; resolutionNote: string }) {
      return request<{ incident: import("./relay.js").ParcelIncident }>(`/v1/admin/relay/incidents/${encodeURIComponent(incidentId)}/resolve`, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async adminCompensateParcelIncident(incidentId: string, input: { amount: number; note: string }) {
      return request<{ incident: import("./relay.js").ParcelIncident }>(`/v1/admin/relay/incidents/${encodeURIComponent(incidentId)}/compensate`, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async adminReconcileRelayBag(bundleId: string) {
      return request<{ bundleId: string; children: Array<{ orderId: string; stage: string; leg1Status: string | null; leg2Status: string | null; leg3Status: string | null }>; reconciledTransitions: number }>(
        `/v1/admin/relay/bags/${encodeURIComponent(bundleId)}/reconcile`,
        { method: "POST", body: "{}" },
      );
    },
    async listMerchantRelayOrders() {
      return request<{ orders: RelayMerchantOrder[] }>("/v1/relay/merchant/orders");
    },
    // Peebee Gas (pump attendant / station manager session)
    async gasRelayParcels() {
      return request<RelayStationParcels>("/v1/gas/relay/parcels");
    },
    async gasRelayParcel(orderId: string) {
      return request<Omit<RelayTrack, "order"> & { order: { id: string; stage: string; destinationArea: string | null } }>(`/v1/gas/relay/parcels/${encodeURIComponent(orderId)}`);
    },
    async gasRelayReceive(code: string) {
      return request<{ orderId: string }>("/v1/gas/relay/receive", { method: "POST", body: JSON.stringify({ code }) });
    },
    async gasRelayRelease(code: string) {
      return request<{ orderId: string }>("/v1/gas/relay/release", { method: "POST", body: JSON.stringify({ code }) });
    },
    async relayOperatorHandover(code: string) {
      return request<{ orderId: string }>("/v1/relay/operator/handover", { method: "POST", body: JSON.stringify({ code }) });
    },
    async relayOperatorMissed(legId: string) {
      return request<{ orderId: string; station: string }>(`/v1/relay/operator/legs/${encodeURIComponent(legId)}/missed`, { method: "POST", body: "{}" });
    },
    async adminListRelayRouteStages(routeId: string) {
      return request<{ stages: RelayRouteStage[]; ready: boolean }>(`/v1/admin/relay/routes/${encodeURIComponent(routeId)}/stages`);
    },
    async adminCreateRelayRouteStage(routeId: string, input: { name?: string; seq?: number; lat?: number; lng?: number; outletId?: string | null; active?: boolean }) {
      return request<{ id: string }>(`/v1/admin/relay/routes/${encodeURIComponent(routeId)}/stages`, { method: "POST", body: JSON.stringify(input) });
    },
    async adminUpdateRelayRouteStage(stageId: string, input: Partial<{ name: string; seq: number; lat: number; lng: number; outletId: string | null; active: boolean }>) {
      return request<{ ok: boolean }>(`/v1/admin/relay/stages/${encodeURIComponent(stageId)}`, { method: "PATCH", body: JSON.stringify(input) });
    },
    async adminListRelayStations() {
      return request<{ stations: RelayStation[]; ready: boolean }>("/v1/admin/relay/stations");
    },
    /** off, sandbox (sandbox & practice only, for trial stations) or live. */
    async adminSetRelayStation(outletId: string, mode: "off" | "sandbox" | "live") {
      return request<{ ok: boolean }>(`/v1/admin/relay/stations/${encodeURIComponent(outletId)}`, { method: "POST", body: JSON.stringify({ mode }) });
    },
    async listOpenRelayLegs() {
      return request<{ legs: RelayOpenLeg[] }>("/v1/relay/legs/open");
    },
    async claimRelayLeg(legId: string) {
      return request<{ orderId: string }>(`/v1/relay/legs/${encodeURIComponent(legId)}/claim`, { method: "POST", body: "{}" });
    },
    async collectRelayLeg(legId: string, code: string) {
      return request<{ orderId: string }>(`/v1/relay/legs/${encodeURIComponent(legId)}/collect`, { method: "POST", body: JSON.stringify({ code }) });
    },
    async getRelayOperatorMe() {
      return request<{ operator: RelayOperator | null; routes: Array<Pick<RelayRoute, "id" | "name" | "stage_a_name" | "stage_b_name" | "route_code">>; enabled: boolean }>("/v1/relay/operator/me");
    },
    async getRelayOperatorWallet() {
      return request<RelayOperatorWallet>("/v1/relay/operator/wallet");
    },
    async applyRelayOperator(input: { routeId: string; vehiclePlate: string; phone?: string }) {
      return request<{ ok: boolean }>("/v1/relay/operator/apply", { method: "POST", body: JSON.stringify(input) });
    },
    async getRelayOperatorParcels() {
      return request<RelayOperatorParcels>("/v1/relay/operator/parcels");
    },
    async receiveRelayParcel(code: string) {
      return request<{ orderId: string }>("/v1/relay/operator/receive", { method: "POST", body: JSON.stringify({ code }) });
    },
    async markRelayMatatuArrived(legId: string) {
      return request<{ ok: boolean }>(`/v1/relay/operator/legs/${encodeURIComponent(legId)}/arrived`, { method: "POST", body: "{}" });
    },
    async sendRelayMatatuLocation(legId: string, lat: number, lng: number) {
      return request<{ ok: boolean }>(`/v1/relay/operator/legs/${encodeURIComponent(legId)}/location`, { method: "POST", body: JSON.stringify({ lat, lng }) });
    },
    async adminGetRelaySettings() {
      return request<{ settings: RelaySettings; ready: boolean; stationsReady?: boolean; stagesReady?: boolean }>("/v1/admin/relay/settings");
    },
    async adminUpdateRelaySettings(input: Partial<RelaySettings>) {
      return request<{ settings: RelaySettings }>("/v1/admin/relay/settings", { method: "PUT", body: JSON.stringify(input) });
    },
    async adminListRelayRoutes() {
      return request<{ routes: RelayRoute[]; ready: boolean; /** Migration 0107: stage codes can be saved. */ codesReady?: boolean }>("/v1/admin/relay/routes");
    },
    async adminCreateRelayRoute(input: { name: string; stageAName: string; stageALat: number; stageALng: number; stageBName: string; stageBLat: number; stageBLng: number; parcelFare: number; active?: boolean; dropMode?: "stage" | "station"; stageACode?: string; stageBCode?: string }) {
      return request<{ id: string }>("/v1/admin/relay/routes", { method: "POST", body: JSON.stringify(input) });
    },
    async adminUpdateRelayRoute(id: string, input: Partial<{ name: string; stageAName: string; stageALat: number; stageALng: number; stageBName: string; stageBLat: number; stageBLng: number; parcelFare: number; active: boolean; dropMode: "stage" | "station"; stageACode: string; stageBCode: string }>) {
      return request<{ ok: boolean }>(`/v1/admin/relay/routes/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(input) });
    },
    // Taxipress (scheduled shared-taxi seats).
    /** Always answers; `enabled` is false while Taxipress is off, not set up, or has no running route. */
    async getTaxipressConfig() {
      return request<TaxipressConfig>("/v1/taxipress/config");
    },
    async getPublicTaxipressConfig() {
      return request<TaxipressConfig>("/v1/taxipress-public/config");
    },
    async getPublicTaxipressQueue(routeId: string) {
      type Entry = Pick<TaxipressLineEntry, 'id' | 'plate' | 'seatLayout' | 'serviceClass' | 'status' | 'position' | 'seatsLeft' | 'driverName' | 'bookable' | 'departsAt'>;
      return request<{ line: Entry[]; onRoad: Entry[]; route: TaxipressQueueView['route'] }>(`/v1/taxipress-public/routes/${encodeURIComponent(routeId)}/queue`);
    },
    async getTaxipressPublicDepartures(input: { routeId?: string; from?: string; to?: string } = {}) {
      const q = new URLSearchParams(Object.entries(input).filter((x): x is [string,string] => typeof x[1] === "string"));
      return request<{ departures: Array<{ id:string;routeId:string;departsAt:string;seatsLeft:number;farePerSeat:number;plate:string;seatLayout:string;serviceClass:"standard"|"vip";fromName:string;toName:string }>;ready:boolean }>(`/v1/taxipress-public/departures${q.size ? `?${q}` : ""}`);
    },
    async bookTaxipressScheduledDeparture(input: { departureId:string;seats:number;requestId:string;details:{adults:number;children:number;childSeats:number;luggage?:Partial<Record<TaxipressLuggageType,number>>;assistance?:TaxipressAssistance|null;language?:string|null;forSomeoneElse?:boolean;travellerName?:string|null;travellerPhone?:string|null;emergencyPhone?:string|null} }) {
      return request<{ ticketId:string;orderId:string;reused:boolean;departure?:{id:string;departsAt:string;plate:string;seatLayout:string;from:string;to:string;seats:number;amount:number} }>("/v1/taxipress/departures/book",{method:"POST",body:JSON.stringify(input)});
    },
    async getMyTaxipressScheduledTickets() { return request<{ tickets:Array<Record<string,unknown>> }>("/v1/taxipress/departures/mine"); },
    async getTaxipressScheduledTicket(id:string) { return request<{ ticket:Record<string,unknown> }>(`/v1/taxipress/departures/tickets/${encodeURIComponent(id)}`); },
    async cancelTaxipressScheduledTicket(id:string) { return request<{ticketId:string;refunded:number;fee:number;cancelled:boolean}>(`/v1/taxipress/departures/tickets/${encodeURIComponent(id)}/cancel`,{method:"POST",body:"{}"}); },
    async getTaxipressDriverDepartures() { return request<{departures:Array<Record<string,unknown>>}>("/v1/taxipress/driver/departures"); },
    async taxipressCheckInDeparture(id:string,input:{lat?:number;lng?:number}) { return request<{entry:TaxipressLineEntry}>(`/v1/taxipress/driver/departures/${encodeURIComponent(id)}/check-in`,{method:"POST",body:JSON.stringify(input)}); },
    async getPublicTaxipressTaxiProfile(queueId: string) {
      return request<{ profile: TaxipressTaxiProfile }>(`/v1/taxipress-public/taxis/${encodeURIComponent(queueId)}/profile`);
    },
    async getTaxipressSeatMap(queueId: string, signedIn = true) {
      return request<import('./taxipress.js').TaxipressSeatMap>(`/v1/${signedIn ? 'taxipress' : 'taxipress-public'}/queue/${encodeURIComponent(queueId)}/seats`);
    },
    async quoteTaxipressReturn(input: TaxipressBookingInput&{mode:'open'|'same-day'|'date-specific';date?:string}) {
      return request<{package:import('./taxipress.js').TaxipressReturnPackage}>('/v1/taxipress/return-quotes',{method:'POST',body:JSON.stringify(input)});
    },
    async createTaxipressReturn(quoteId:string) {return request<{package:import('./taxipress.js').TaxipressReturnPackage}>('/v1/taxipress/return-packages',{method:'POST',body:JSON.stringify({quoteId})});},
    async getTaxipressReturns() {return request<{packages:import('./taxipress.js').TaxipressReturnPackage[]}>('/v1/taxipress/return-packages');},
    async getTaxipressReturn(id:string) {return request<{package:import('./taxipress.js').TaxipressReturnPackage}>(`/v1/taxipress/return-packages/${encodeURIComponent(id)}`);},
    async redeemTaxipressReturn(id:string,queueId:string) {return request<{package:import('./taxipress.js').TaxipressReturnPackage;booking:TaxipressBooking}>(`/v1/taxipress/return-packages/${encodeURIComponent(id)}/redeem`,{method:'POST',body:JSON.stringify({queueId})});},
    async cancelTaxipressReturn(id:string) {return request<{package:import('./taxipress.js').TaxipressReturnPackage}>(`/v1/taxipress/return-packages/${encodeURIComponent(id)}/cancel-return`,{method:'POST',body:'{}'});},
    async changeTaxipressReturnDate(id:string,input:{mode:'open'|'same-day'|'date-specific';date?:string}) {return request<{package:import('./taxipress.js').TaxipressReturnPackage}>(`/v1/taxipress/return-packages/${encodeURIComponent(id)}/date`,{method:'PUT',body:JSON.stringify(input)});},
    async holdTaxipressSeats(queueId: string, seats: string[]) {
      return request<{ hold: { id: string; quantity: number; fee: number; expiresAt: string } }>(`/v1/taxipress/queue/${encodeURIComponent(queueId)}/seat-holds`,{ method: 'POST',body: JSON.stringify({ seats }) });
    },
    async releaseTaxipressSeatHold(id: string) {
      return request<{ ok: true }>(`/v1/taxipress/seat-holds/${encodeURIComponent(id)}`,{ method: 'DELETE' });
    },
    async adminGetTaxipressSettings() {
      return request<{ settings: TaxipressSettings; ready: boolean }>("/v1/admin/taxipress/settings");
    },
    async adminUpdateTaxipressSettings(input: Partial<TaxipressSettings>) {
      return request<{ settings: TaxipressSettings }>("/v1/admin/taxipress/settings", { method: "PUT", body: JSON.stringify(input) });
    },
    async adminGetTaxipressDepartures() {
      return request<{ departures: Record<string, unknown>[]; taxis: Record<string, unknown>[]; routes: Record<string, unknown>[]; ready: boolean }>("/v1/admin/taxipress/departures");
    },
    async adminCreateTaxipressDeparture(input: { routeId: string; taxiId: string; departsAt: string; capacity?: number }) {
      return request<{ id: string }>("/v1/admin/taxipress/departures", { method: "POST", body: JSON.stringify(input) });
    },
    async adminCancelTaxipressDeparture(id: string) {
      return request<{ ok: boolean }>(`/v1/admin/taxipress/departures/${encodeURIComponent(id)}/cancel`, { method: "POST", body: "{}" });
    },
    async adminListTaxipressRoutes() {
      return request<{ routes: TaxipressAdminRoute[]; relayRoutes: TaxipressRelayRoute[]; ready: boolean }>("/v1/admin/taxipress/routes");
    },
    async adminCreateTaxipressRoute(input: { relayRouteId: string; direction: "a_to_b" | "b_to_a"; farePerSeat: number; stopPricingEnabled?: boolean; active?: boolean }) {
      return request<{ id: string }>("/v1/admin/taxipress/routes", { method: "POST", body: JSON.stringify(input) });
    },
    async adminUpdateTaxipressRoute(id: string, input: Partial<{ farePerSeat: number; stopPricingEnabled: boolean; active: boolean }>) {
      return request<{ ok: boolean }>(`/v1/admin/taxipress/routes/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(input) });
    },
    // Taxipress: the driver's taxi and the line.
    async getTaxipressTaxiMe() {
      return request<TaxipressDriverView>("/v1/taxipress/taxi/me");
    },
    async applyTaxipressTaxi(input: { relayRouteId: string; plate: string; seatLayout: "14" | "18" }) {
      return request<{ ok: boolean }>("/v1/taxipress/taxi/apply", { method: "POST", body: JSON.stringify(input) });
    },
    async taxipressJoinLine(input: { routeId: string; lat?: number; lng?: number }) {
      return request<{ entry: TaxipressLineEntry }>("/v1/taxipress/driver/join", { method: "POST", body: JSON.stringify(input) });
    },
    async taxipressStartBoarding() {
      return request<{ entry: TaxipressLineEntry }>("/v1/taxipress/driver/boarding", { method: "POST", body: "{}" });
    },
    async taxipressGoOnRoad() {
      return request<{ entry: TaxipressLineEntry }>("/v1/taxipress/driver/on-road", { method: "POST", body: "{}" });
    },
    async taxipressArrive() {
      return request<{ ok: boolean }>("/v1/taxipress/driver/arrive", { method: "POST", body: "{}" });
    },
    /** Confirm a passenger's ticket code at boarding; the seat is settled. */
    async taxipressBoard(code: string) {
      return request<TaxipressBoardingResult>("/v1/taxipress/driver/board", { method: "POST", body: JSON.stringify({ code }) });
    },
    async taxipressLeaveLine() {
      return request<{ ok: boolean }>("/v1/taxipress/driver/leave", { method: "POST", body: "{}" });
    },
    /** Seats sold at the stage without the app (negative gives some back). */
    async taxipressWalkUp(delta: number,seat?: string) {
      return request<{ entry: TaxipressLineEntry }>("/v1/taxipress/driver/walk-up", { method: "POST", body: JSON.stringify({ delta,seat }) });
    },
    async taxipressSendLocation(lat: number, lng: number) {
      return request<{ ok: boolean }>("/v1/taxipress/driver/location", { method: "POST", body: JSON.stringify({ lat, lng }) });
    },
    /** The taxis waiting on a route (the one Boarding Now first) and the ones already on the road. */
    async getTaxipressQueue(routeId: string) {
      return request<TaxipressQueueView>(`/v1/taxipress/routes/${encodeURIComponent(routeId)}/queue`);
    },
    /** Book seats on a taxi in the line. Pay next on the order's pay screen, or hand cash to the driver. */
    async bookTaxipressSeats(input: TaxipressBookingInput) {
      return request<{ booking: TaxipressBooking; order: { id: string } }>("/v1/taxipress/bookings", { method: "POST", body: JSON.stringify(input) });
    },
    async getTaxipressTaxiProfile(queueId: string) {
      return request<{ profile: TaxipressTaxiProfile }>(`/v1/taxipress/taxis/${encodeURIComponent(queueId)}/profile`);
    },
    async getMyTaxipressBookings() {
      return request<{ bookings: TaxipressBooking[] }>("/v1/taxipress/bookings/mine");
    },
    /** Checks a receipt by its reference (the QR on a receipt holds a link ending in it). Public: no sign-in needed. */
    async verifyReceipt(ref: string) {
      return request<PublicReceipt>(`/v1/public/receipts/${encodeURIComponent(ref)}`);
    },
    async getTaxipressBooking(id: string) {
      return request<{ booking: TaxipressBooking }>(`/v1/taxipress/bookings/${encodeURIComponent(id)}`);
    },
    async getTaxipressTracking(id: string) {
      return request<import("./taxipress.js").TaxipressTracking>(`/v1/taxipress/bookings/${encodeURIComponent(id)}/tracking`);
    },
    /** Public: accepts only a signed publicViewToken. Boarding codes are rejected. The method name is retained for client compatibility. */
    async getTaxipressTicketByCode(code: string) {
      return request<{ ticket: PublicTaxipressTicket }>(`/v1/taxipress-ticket/${encodeURIComponent(code)}`, { credentials: "omit" }, true);
    },
    /** Send a ticket you bought to the person travelling; they get it in My tickets, and you get the code to pass on. */
    async sendTaxipressTicket(id: string, input: { name: string; phone: string; emergencyPhone?: string | null }) {
      return request<TaxipressSendResult>(`/v1/taxipress/bookings/${encodeURIComponent(id)}/send`, { method: "POST", body: JSON.stringify(input) });
    },
    /** Cancel a seat that has not boarded; the refund follows staff's cancellation rules. */
    async cancelTaxipressBooking(id: string) {
      return request<{ outcome: TaxipressOutcome }>(`/v1/taxipress/bookings/${encodeURIComponent(id)}/cancel`, { method: "POST", body: "{}" });
    },
    /** Driver: mark a passenger who never turned up. */
    async taxipressNoShow(bookingId: string) {
      return request<{ outcome: TaxipressOutcome }>("/v1/taxipress/driver/no-show", { method: "POST", body: JSON.stringify({ bookingId }) });
    },
    async adminListTaxipressTaxis() {
      return request<{ taxis: TaxipressTaxi[] }>("/v1/admin/taxipress/taxis");
    },
    async adminUpdateTaxipressTaxi(id: string, input: Partial<{ status: "pending" | "approved" | "suspended"; passengersEnabled: boolean; parcelsEnabled: boolean; numberedSeatsEnabled: boolean; serviceClass: "standard" | "vip" }>) {
      return request<{ taxi: TaxipressTaxi }>(`/v1/admin/taxipress/taxis/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify(input) });
    },
    async adminTaxipressReport(days = 30) {
      return request<TaxipressReport>(`/v1/admin/taxipress/report?days=${days}`);
    },
    async adminTaxipressQueue() {
      return request<{ queue: TaxipressAdminQueueEntry[] }>("/v1/admin/taxipress/queue");
    },
    async adminRemoveTaxipressQueueEntry(id: string) {
      return request<{ ok: boolean }>(`/v1/admin/taxipress/queue/${encodeURIComponent(id)}/remove`, { method: "POST", body: "{}" });
    },
    async adminListRelayOperators() {
      return request<{ operators: RelayOperator[] }>("/v1/admin/relay/operators");
    },
    async adminSetRelayOperatorStatus(userId: string, status: "approved" | "suspended" | "pending") {
      return request<{ ok: boolean }>(`/v1/admin/relay/operators/${encodeURIComponent(userId)}/status`, { method: "POST", body: JSON.stringify({ status }) });
    },
    async adminListRelayOrders() {
      return request<{ orders: RelayAdminOrder[] }>("/v1/admin/relay/orders");
    },
    /** Attaches a spoken note to the order — context a typed list can miss (units, brand, exactly where in the shop). */
    async uploadOrderVoiceNote(orderId: string, audio: Blob) {
      const form = new FormData();
      form.append("audio", audio, "voice-note.webm");
      const res = await f(`${root}/v1/orders/${orderId}/voice-note`, {
        method: "POST",
        headers: authHeaders(),
        body: form,
      });
      return json<{ order: OrderRow }>(res);
    },
    /** Whether order photos are switched on (migration 0163) and their limits. */
    async orderPhotosConfig() {
      return request<OrderPhotosConfig>("/v1/order-photos/config");
    },
    /** Uploads one photo before the order exists; attach the returned key with attachOrderPhotos. */
    async uploadOrderPhoto(photo: Blob) {
      const form = new FormData();
      form.append("file", photo, photo instanceof File ? photo.name : "photo.jpg");
      const res = await f(`${root}/v1/order-photos/uploads`, { method: "POST", headers: authHeaders(), body: form });
      return json<{ key: string }>(res);
    },
    /** Attaches uploaded photos to the order. itemIndex is the item's position in the list sent to createList. */
    async attachOrderPhotos(orderId: string, photos: Array<{ key: string; note?: string; itemIndex?: number }>) {
      return request<{ photos: OrderPhoto[] }>(`/v1/orders/${orderId}/photos`, { method: "POST", body: JSON.stringify({ photos }) });
    },
    /** Uploads and attaches one photo in a single step (guest checkout, whose sign-in only exists once the order does). */
    async uploadOrderPhotoToOrder(orderId: string, photo: Blob, extra: { note?: string; itemIndex?: number } = {}) {
      const form = new FormData();
      form.append("file", photo, photo instanceof File ? photo.name : "photo.jpg");
      if (extra.note) form.append("note", extra.note);
      if (extra.itemIndex != null) form.append("itemIndex", String(extra.itemIndex));
      const res = await f(`${root}/v1/orders/${orderId}/photos`, { method: "POST", headers: authHeaders(), body: form });
      return json<{ photos: OrderPhoto[] }>(res);
    },
    async orderPhotos(orderId: string) {
      return request<{ photos: OrderPhoto[]; available: boolean }>(`/v1/orders/${orderId}/photos`);
    },
    /** One attached photo as a Blob (the image needs the sign-in header, so it can't be a plain <img src>). */
    async orderPhotoBlob(orderId: string, photoId: string): Promise<Blob> {
      const res = await f(`${root}/v1/orders/${orderId}/photos/${encodeURIComponent(photoId)}`, { headers: authHeaders() });
      if (!res.ok) throw new Error(`API ${res.status}: failed to load photo`);
      return res.blob();
    },
    /** Posts a voice message in a Clarion Group chat topic (multipart; the audio is stored in R2). */
    async clarionGroupTopicVoice(groupId: string, topicId: string, audio: Blob, durationMs: number, requestId?: string) {
      const form = new FormData();
      const ext = audio.type.includes("ogg") ? "ogg" : audio.type.includes("mp4") || audio.type.includes("m4a") || audio.type.includes("aac") ? "m4a" : audio.type.includes("mpeg") ? "mp3" : audio.type.includes("wav") ? "wav" : "webm";
      form.append("audio", audio, "voice." + ext);
      form.append("durationMs", String(Math.max(0, Math.round(durationMs))));
      if (requestId) form.append("requestId", requestId);
      const res = await f(`${root}/v1/clarion/groups/${encodeURIComponent(groupId)}/topics/${encodeURIComponent(topicId)}/voice`, { method: "POST", headers: authHeaders(), body: form });
      return json<{ id: string; createdAt: string; replay?: boolean }>(res);
    },
    /** Fetches a Group chat voice message as a Blob (members only). */
    async clarionGroupTopicVoiceBlob(groupId: string, topicId: string, messageId: string): Promise<Blob> {
      const res = await f(`${root}/v1/clarion/groups/${encodeURIComponent(groupId)}/topics/${encodeURIComponent(topicId)}/messages/${encodeURIComponent(messageId)}/voice`, { headers: authHeaders() });
      if (!res.ok) throw new Error(`API ${res.status}: failed to load voice message`);
      return res.blob();
    },
    /** Fetches the order's voice note as a Blob (not JSON — raw fetch, mirrors adminRiderIdDocumentBlob). */
    async orderVoiceNoteBlob(orderId: string): Promise<Blob> {
      const res = await f(`${root}/v1/orders/${orderId}/voice-note`, { headers: authHeaders() });
      if (!res.ok) throw new Error(`API ${res.status}: failed to load voice note`);
      return res.blob();
    },
    /** Fetches (generating and caching server-side on first call) the
     * order's shopping list read aloud in Luganda. */
    async orderListAudioBlob(orderId: string): Promise<Blob> {
      const res = await f(`${root}/v1/orders/${orderId}/list-audio`, { headers: authHeaders() });
      if (!res.ok) throw new Error(`API ${res.status}: failed to load list audio`);
      return res.blob();
    },
    /** A short canned phrase spoken in the given catalog voice, so a rider
     * can hear it before picking it in settings. */
    async voicePreviewBlob(voice: string): Promise<Blob> {
      const res = await f(`${root}/v1/speech/voice-preview?voice=${encodeURIComponent(voice)}`, { headers: authHeaders() });
      if (!res.ok) throw new Error(`API ${res.status}: failed to load voice preview`);
      return res.blob();
    },
    async matchOrder(orderId: string) {
      return request<{ order: OrderRow }>(`/v1/orders/${orderId}/match`, { method: "POST" });
    },
    /** Rider actively takes an unmatched job from their available-jobs list. */
    async claimOrder(orderId: string) {
      return request<{ order: OrderRow }>(`/v1/orders/${orderId}/claim`, { method: "POST" });
    },
    /** Rider offers for a "nearest_window"/"customer_selects" job — doesn't assign it outright, see claimOrder. */
    async applyForOrder(orderId: string, bidAmount?: number) {
      return request<{ ok: true }>(`/v1/orders/${orderId}/apply`, {
        method: "POST",
        body: bidAmount != null ? JSON.stringify({ bidAmount }) : undefined,
      });
    },
    /** The applicant pool for a "customer_selects" order, for the customer to compare and pick from. */
    async getApplicants(orderId: string) {
      return request<{ applicants: RiderApplicant[] }>(`/v1/orders/${orderId}/applicants`);
    },
    async getApplicantProfile(orderId: string, riderId: string, offset = 0) {
      return request<RiderApplicantProfile>(`/v1/orders/${orderId}/applicants/${riderId}/profile?offset=${offset}`);
    },
    /** Customer's pick from the applicant pool — assigns that rider and turns away the rest. */
    async selectApplicant(orderId: string, riderId: string) {
      return request<{ order: OrderRow }>(`/v1/orders/${orderId}/applicants/${riderId}/select`, { method: "POST" });
    },
    /** Rider backs out of a job they were matched to — it drops back into the matching pool for another rider. */
    async cancelOrder(orderId: string) {
      return request<{ order: OrderRow }>(`/v1/orders/${orderId}/cancel`, { method: "POST" });
    },
    /** Rider closes a ride the customer never paid for — the order is cancelled and the rider is freed. */
    async closeUnpaidOrder(orderId: string) {
      return request<{ order: OrderRow }>(`/v1/orders/${orderId}/close-unpaid`, { method: "POST" });
    },
    /** Customer backs out of their own order — only while it's still
     * unmatched (no rider, nothing paid). Stays in their order history as
     * "Cancelled". */
    async customerCancelOrder(orderId: string, acceptedFee = 0) {
      return request<{ order: OrderRow }>(`/v1/orders/${orderId}/customer-cancel`, { method: "POST", body: JSON.stringify({ acceptedFee }) });
    },
    /** Same eligibility as customerCancelOrder, but also drops it off the
     * customer's own Lists view — nothing is actually erased server-side. */
    async customerDeleteOrder(orderId: string) {
      return request<{ ok: true }>(`/v1/orders/${orderId}/customer-delete`, { method: "POST" });
    },
    /** `code` is a promo code the customer typed; offers that apply by themselves are already in the amounts. */
    async getOrderCheckout(orderId: string, code?: string | null) {
      return request<{
        baseAmount: number; mobileMoney: number; wallet: number; cash: number;
        /** The fare before any offer, and what the offers took off (null when none applies). */
        fullAmount?: number;
        offer?: { discount: number; cashback: number; applied: Array<{ offerId: string; name: string; discount: number; cashback: number }> } | null;
        /** Present on the first pickup of a combined delivery: the quote covers every pickup. */
        bundle?: { deliveryFee: number; orders: Array<{ id: string; restaurantName: string | null; itemsAndDelivery: number; deliveryFee: number }> };
        /** A relay that can be paid now, before any rider accepts it (admin setting). */
        payBeforeRider?: boolean;
        /** Relay parcels require app payment regardless of first-rider assignment. */
        parcelDigitalOnly?: boolean;
        /** A TaxiPress booking's order: its ticket, and whether cash is allowed (and why not). */
        taxipress?: { bookingId: string; cashAllowed: boolean; cashReason: string | null } | null;
      } & Partial<CheckoutBreakdown>>(`/v1/orders/${orderId}/checkout${code ? `?code=${encodeURIComponent(code)}` : ""}`);
    },
    /** Tries a promo code on this order without paying: what it takes off, or why it doesn't apply. */
    async previewOrderOffer(orderId: string, code: string | null) {
      return request<{
        enabled: boolean; fare: number; discount: number; cashback: number; payable: number;
        applied: Array<{ offerId: string; name: string; discount: number; cashback: number }>;
        codeAccepted: boolean | null; codeMessage: string | null;
      }>(`/v1/orders/${orderId}/offer/preview`, { method: "POST", body: JSON.stringify({ code }) });
    },
    /** Offers a customer can get, their wallet credit and what an invitation is worth. */
    async getMyOffers() {
      return request<{
        enabled: boolean; allowCodeEntry: boolean; credit: number;
        offers: Array<{ id: string; name: string; description: string; kind: string; kindLabel: string; summary: string; services: string[]; endsAt: string | null; remaining: number | null }>;
        referral: { creditForFriend: number } | null;
      }>("/v1/offers/mine");
    },
    async getReferral() {
      return request<{ enabled: boolean; code: string | null; invited?: number; creditForFriend?: number; rewardsEnabled?:boolean; signupPoints?:number; pendingPoints?:number; earnedPoints?:number; pointValueUgx?:number; benefits?: string[] }>("/v1/offers/referral");
    },
    async updateReferralCode(code: string) {
      return request<{ ok: true; code: string }>("/v1/offers/referral/code", { method: "PUT", body: JSON.stringify({ code }) });
    },
    async previewReferral(code: string) {
      return request<{ valid: boolean; code: string | null; benefits: string[] }>(`/v1/offers/referral/preview?code=${encodeURIComponent(code)}`);
    },
    async applyReferral(code: string) {
      return request<{ ok: true }>("/v1/offers/referral/apply", { method: "POST", body: JSON.stringify({ code }) });
    },
    async getCredit() {
      return request<{
        enabled: boolean; balance: number; spendableOn?: string[]; expiryDays?: number;
        lots: Array<{ id: string; remaining: number; source: string; partner_id: string | null; expires_at: string | null }>;
        ledger: Array<{ type: string; amount: number; balance_after: number; note: string | null; created_at: string }>;
      }>("/v1/credit");
    },
    /** A rider's discount wallet: what customers' offers owe them, and how it is cleared. */
    async getRiderDiscountWallet() {
      return request<{
        enabled: boolean; balance: number; offsetsCommission?: boolean; payoutMethod?: string; canRequest?: boolean; minPayout?: number; requestPending?: boolean;
        ledger: Array<{ type: string; amount: number; balance_after: number; note: string | null; created_at: string }>;
      }>("/v1/riders/me/discount-wallet");
    },
    async requestRiderDiscountPayout() {
      return request<{ paid: number; queued: number }>("/v1/riders/me/discount-wallet/request", { method: "POST", body: "{}" });
    },
    async getRiderIncentives() {
      return request<{
        enabled: boolean; earnedThisMonth: number;
        active: Array<{ kind: string; label: string; detail: string }>;
        recent: Array<{ kind: string; amount: number; note: string | null; created_at: string }>;
      }>("/v1/riders/me/incentives");
    },
    async getCustomerWithdrawals() {
      return request<{
        enabled: boolean; cash?: number; locked?: number; allowed: number; lockDays?: number; minAmount?: number;
        withdrawals: Array<{ id: string; amount: number; status: string; msisdn: string; review_reason: string | null; created_at: string }>;
      }>("/v1/wallet/withdrawals");
    },
    async withdrawCustomerWallet(input: { amount: number; msisdn: string; attemptKey?: string }) {
      return request<{ id: string; status: string; message?: string }>("/v1/wallet/withdraw", { method: "POST", body: JSON.stringify(input) });
    },
    async refreshCustomerWithdrawal(id: string) {
      return request<{ withdrawal: { id: string; amount: number; status: string; created_at: string } }>(
        `/v1/wallet/withdrawals/${encodeURIComponent(id)}/refresh`,
      );
    },
    /** What the order page shows: items, subtotal and delivery for the whole combined delivery (or the order), at any stage. */
    async getOrderBreakdown(orderId: string) {
      return request<CheckoutBreakdown & { total: number }>(`/v1/orders/${orderId}/breakdown`);
    },
    async fundOrder(
      orderId: string,
      input: { paymentMethod?: "mobile_money" | "card" | "wallet" | "cash"; acceptedAmount?: number; msisdn?: string; card?: CardInput; useWallet?: boolean; walletOwnerId?: string; walletId?: string; offerCode?: string | null } = {},
    ) {
      return request<{
        order: OrderRow;
        payment?: { id: string; status: string; network: string | null };
        redirectUrl?: string;
        nextAction?: PaymentNextAction;
        funded?: boolean;
        rail?: string;
      }>(`/v1/orders/${orderId}/fund`, { method: "POST", body: JSON.stringify(input) });
    },
    async getTravelCredit(admin=false){return request<import('./travel-credit.js').TravelCreditOverview>(admin?'/v1/admin/travel-credit':'/v1/travel-credit/me');},
    async getTravelCreditStatement(id:string,admin=false){return request<import('./travel-credit.js').TravelCreditStatement>(`/v1/${admin?'admin/':''}travel-credit/accounts/${encodeURIComponent(id)}`);},
    async quoteTravelCredit(id:string,source:import('./travel-credit.js').TravelCreditSource){return request<import('./travel-credit.js').TravelCreditQuote>(`/v1/travel-credit/orders/${encodeURIComponent(id)}/quote`,{method:'POST',body:JSON.stringify(source)});},
    async fundTravelCredit(id:string,source:import('./travel-credit.js').TravelCreditSource,acceptedAmount:number,acceptedSponsored:number){return request<{payment:{id:string;status:string};funded:boolean}>(`/v1/travel-credit/orders/${encodeURIComponent(id)}/fund`,{method:'POST',body:JSON.stringify({...source,acceptedAmount,acceptedSponsored})});},
    async issueTravelVoucher(input:{recipient:string;amount:number;requestId:string}){return request<{id:string;code?:string;replayed:boolean}>('/v1/travel-credit/vouchers',{method:'POST',body:JSON.stringify(input)});},
    async cancelTravelVoucher(id:string){return request<import('./travel-credit.js').TravelCreditOverview>(`/v1/travel-credit/vouchers/${encodeURIComponent(id)}/cancel`,{method:'POST',body:'{}'});},
    async repayTravelCredit(id:string,amount:number,requestId:string){return request<import('./travel-credit.js').TravelCreditStatement>(`/v1/travel-credit/accounts/${encodeURIComponent(id)}/repay`,{method:'POST',body:JSON.stringify({amount,requestId})});},
    async setTravelCreditSettings(input:{corporateEnabled:boolean;vouchersEnabled:boolean;voucherMax:number;voucherDays:number}){return request('/v1/admin/travel-credit/settings',{method:'PUT',body:JSON.stringify(input)});},
    async createTravelCreditAccount(input:{name:string;owner:string;creditLimit:number}){return request<{id:string}>('/v1/admin/travel-credit/accounts',{method:'POST',body:JSON.stringify(input)});},
    async setTravelCreditAccount(id:string,input:{active:boolean;creditLimit:number}){return request(`/v1/admin/travel-credit/accounts/${encodeURIComponent(id)}`,{method:'PUT',body:JSON.stringify(input)});},
    async setTravelCreditMember(id:string,input:{customer:string;active:boolean;perBooking:number;monthlyLimit:number}){return request(`/v1/admin/travel-credit/accounts/${encodeURIComponent(id)}/members`,{method:'PUT',body:JSON.stringify(input)});},
    async proposeSubstitution(
      orderId: string,
      input: { itemId?: string; originalName: string; substituteName: string; priceDelta?: number },
    ) {
      return request<{ substitution: string }>(`/v1/orders/${orderId}/substitutions`, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async decideSubstitution(orderId: string, subId: string, approve: boolean) {
      return request<{ order: OrderRow }>(`/v1/orders/${orderId}/substitutions/${subId}/decision`, {
        method: "POST",
        body: JSON.stringify({ approve }),
      });
    },
    /** Bundles several item changes (unavailable / price change) into one customer approval instead of many. */
    async proposeSubstitutionBatch(
      orderId: string,
      changes: Array<{ itemId?: string; originalName: string; substituteName: string; priceDelta?: number }>,
    ) {
      return request<{ batchId: string; order: OrderRow }>(`/v1/orders/${orderId}/substitutions/batch`, {
        method: "POST",
        body: JSON.stringify({ changes }),
      });
    },
    async decideSubstitutionBatch(orderId: string, batchId: string, approve: boolean) {
      return request<{ order: OrderRow }>(`/v1/orders/${orderId}/substitutions/batch/${batchId}/decision`, {
        method: "POST",
        body: JSON.stringify({ approve }),
      });
    },
    /** Rider suggests a different total than the app's auto-calculated (or customer-entered) one. */
    async proposeFee(orderId: string, input: { proposedTotal: number; reason?: string }) {
      return request<{ proposalId: string; order: OrderRow }>(`/v1/orders/${orderId}/fee-proposals`, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    /** Attaches a spoken reason to a fee proposal — deliberately not transcribed (a
     * non-English recording would just come back as gibberish text), so it travels
     * as raw audio instead, alongside whatever the rider typed. */
    async uploadFeeProposalVoiceNote(orderId: string, proposalId: string, audio: Blob) {
      const form = new FormData();
      form.append("audio", audio, "voice-note.webm");
      const res = await f(`${root}/v1/orders/${orderId}/fee-proposals/${proposalId}/voice-note`, {
        method: "POST",
        headers: authHeaders(),
        body: form,
      });
      return json<{ order: OrderRow }>(res);
    },
    async feeProposalVoiceNoteBlob(orderId: string, proposalId: string): Promise<Blob> {
      const res = await f(`${root}/v1/orders/${orderId}/fee-proposals/${proposalId}/voice-note`, {
        headers: authHeaders(),
      });
      if (!res.ok) throw new Error(`API ${res.status}: failed to load voice note`);
      return res.blob();
    },
    async decideFeeProposal(orderId: string, proposalId: string, approve: boolean) {
      return request<{ order: OrderRow }>(`/v1/orders/${orderId}/fee-proposals/${proposalId}/decision`, {
        method: "POST",
        body: JSON.stringify({ approve }),
      });
    },
    async confirmBundlePickup(orderId: string) {
      return request<{ ok: boolean }>(`/v1/orders/${orderId}/confirm-pickup`, { method: "POST" });
    },
    async reportBundleIssue(orderId: string, kind: "delay" | "unavailable", detail: string, itemId?: string, quantity?: number) {
      return request<{ issueId: string }>(`/v1/orders/${orderId}/bundle-issue`, { method: "POST", body: JSON.stringify({ kind, detail, itemId, quantity }) });
    },
    async waitForBundleIssue(orderId: string, issueId: string) {
      return request<{ ok: boolean }>(`/v1/orders/${orderId}/bundle-issue/${issueId}/wait`, { method: "POST" });
    },
    async resumeBundleIssue(orderId:string,issueId:string){
      return request<{ok:boolean}>(`/v1/orders/${orderId}/bundle-issue/${issueId}/resume`,{method:"POST"});
    },
    async decideBundleIssue(orderId:string,issueId:string,decision:"refund"|"separate",amount:number,charge:number) {
      return request<{ok:boolean;next:string;splitOrder:string|null}>(`/v1/orders/${orderId}/bundle-issue/${issueId}/decision`,{method:"POST",body:JSON.stringify({decision,amount,charge})});
    },
    async bundleIssueRefundQuote(orderId: string, issueId: string) {
      return request<{ amount: number; separateCharge?: number|null } | { support: true; reason: string }>(`/v1/orders/${orderId}/bundle-issue/${issueId}/refund-quote`);
    },
    async resolveBundleDelay(orderId: string, issueId: string) {
      return request<{ ok: boolean }>(`/v1/orders/${orderId}/bundle-issue/${issueId}/resolved`, { method: "POST" });
    },
    async requestBundleReturn(orderId: string) {
      return request<{ id: string; code: string }>(`/v1/orders/${orderId}/bundle-return`, { method: "POST" });
    },
    async listBundleReturns() {
      return request<{ returns: Array<{ id: string; order_id: string; pickup_area: string | null; created_at: string }> }>("/v1/merchants/me/bundle-returns");
    },
    async receiveBundleReturn(returnId: string, code: string) {
      return request<{ ok: boolean }>(`/v1/merchants/me/bundle-returns/${returnId}/receive`, { method: "POST", body: JSON.stringify({ code }) });
    },
    async deliverOrder(orderId: string, etaMinutes?: number) {
      return request<{ order: OrderRow }>(`/v1/orders/${orderId}/deliver`, {
        method: "POST",
        body: JSON.stringify({ etaMinutes }),
      });
    },
    /** Rider's live position while in-app navigation is open — powers the
     * customer's tracking map. Fired every few seconds; deliberately
     * lightweight (no order returned) since it's called far more often
     * than any other order action. */
    async postOrderLocation(orderId: string, lat: number, lng: number) {
      return request<{ ok: true }>(`/v1/orders/${orderId}/location`, {
        method: "POST",
        body: JSON.stringify({ lat, lng }),
      });
    },
    /** Rider's own "I've arrived" tap — notifies the customer. */
    async arrivedOrder(orderId: string) {
      return request<{ order: OrderRow }>(`/v1/orders/${orderId}/arrived`, { method: "POST" });
    },
    /** Ride only: rider confirms the passenger is aboard and they're now heading to the destination. */
    async pickedUpOrder(orderId: string, pin?: string) {
      return request<{ order: OrderRow }>(`/v1/orders/${orderId}/picked-up`, { method: "POST", ...(pin ? { body: JSON.stringify({ pin }) } : {}) });
    },
    async confirmRideCashPaid(orderId: string) {
      return request<{ ok: true }>(`/v1/orders/${encodeURIComponent(orderId)}/cash-paid`, { method: "POST", body: "{}" });
    },
    async handoverOrder(orderId: string, pin: string, confirmChauffeurService?: boolean) {
      return request<{ order: OrderRow; hire?: ChauffeurHire }>(`/v1/orders/${orderId}/handover`, {
        method: "POST",
        body: JSON.stringify({ pin, confirmChauffeurService }),
      });
    },
    async confirmChauffeurCompletion(orderId: string) {
      return request<{ hire: ChauffeurHire }>(`/v1/orders/${encodeURIComponent(orderId)}/chauffeur-completion`, { method: "POST" });
    },
    async vipRecoveryStatus(orderId: string) {
      return request<{ available: boolean }>(`/v1/car/vip/recovery/${encodeURIComponent(orderId)}`);
    },
    async declineVipRequest(orderId: string) {
      return request<{ ok: true }>(`/v1/car/vip/recovery/${encodeURIComponent(orderId)}/decline`, { method: "POST" });
    },
    async offerVipReplacement(orderId: string) {
      return request<{ offerId: string; startsAt: string | null; estimatedEndAt: string }>(`/v1/car/vip/recovery/${encodeURIComponent(orderId)}/offer`, { method: "POST" });
    },
    async approveVipReplacement(orderId: string, offerId: string) {
      return request<{ ok: true }>(`/v1/car/vip/recovery/${encodeURIComponent(orderId)}/approve`, { method: "POST", body: JSON.stringify({ offerId }) });
    },
    async cancelUnavailableVip(orderId: string) {
      return request<{ ok: true }>(`/v1/car/vip/recovery/${encodeURIComponent(orderId)}/refund`, { method: "POST" });
    },
    async settleOrder(orderId: string) {
      return request<{ order: OrderRow }>(`/v1/orders/${orderId}/settle`, { method: "POST" });
    },
    async rateOrder(orderId: string, input: { rating: number; comment?: string; recommended?: boolean }) {
      return request<{ ok: true; rating: number; comment: string | null; recommended: boolean }>(
        `/v1/orders/${orderId}/rate`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },
    /** The customer's standing preference for how riders get assigned to their orders — null defers to admin's default. */
    async updateMatchingPreference(defaultMatchingMode: MatchingMode | null) {
      return request<{ defaultMatchingMode: MatchingMode | null }>("/v1/me/matching-preference", {
        method: "PUT",
        body: JSON.stringify({ defaultMatchingMode }),
      });
    },

    // Chat
    async getChat(orderId: string) {
      return request<{ messages: ChatMessage[]; order: OrderRow; events: OrderEvent[]; items: ListItem[] }>(
        `/v1/orders/${orderId}/chat`,
      );
    },
    async sendChat(orderId: string, body: string, replyToId?: string) {
      return request<{ id: string }>(`/v1/orders/${orderId}/chat`, {
        method: "POST",
        body: JSON.stringify({ body, replyToId }),
      });
    },
    /** Sends a photo or voice note as a chat message. `file` is a browser File/Blob. */
    async sendChatMedia(orderId: string, type: "image" | "voice", file: Blob, replyToId?: string) {
      const form = new FormData();
      form.append("type", type);
      form.append("file", file, type === "image" ? "photo.jpg" : "voice.webm");
      if (replyToId) form.append("replyToId", replyToId);
      const res = await f(`${root}/v1/orders/${orderId}/chat`, {
        method: "POST",
        headers: authHeaders(),
        body: form,
      });
      return json<{ id: string }>(res);
    },
    /** Deletes a chat message — "me" hides it from just this account's own
     * view, "everyone" clears its content for both sides (sender only). */
    async deleteChatMessage(messageId: string, scope: "me" | "everyone") {
      return request<{ ok: true; scope: "me" | "everyone" }>(`/v1/chat/${messageId}/delete`, {
        method: "POST",
        body: JSON.stringify({ scope }),
      });
    },
    /** Fetches a chat message's photo/voice note as a Blob (not JSON — raw fetch). */
    async chatMediaBlob(messageId: string): Promise<Blob> {
      const res = await f(`${root}/v1/chat/media/${messageId}`, { headers: authHeaders() });
      if (!res.ok) throw new Error(`API ${res.status}: failed to load chat media`);
      return res.blob();
    },
    /** The Chat tab's conversation list — every counterpart this user has ever messaged, most recent first. */
    async getChatThreads() {
      return request<{ threads: ChatThread[] }>("/v1/chat/threads");
    },
    /** The Chat tab's restaurant conversations — every restaurant this customer has ever messaged, most recent first. */
    async getMyRestaurantChatThreads() {
      return request<{ threads: CustomerRestaurantChatThread[] }>("/v1/restaurants/chats/mine");
    },
    /** Opens a conversation by counterpart — resolves the order to send through plus the full shared history. */
    async getChatThread(counterpartId: string) {
      return request<ChatThreadDetail>(`/v1/chat/threads/${counterpartId}`);
    },
    /** Marks this order's conversation as read up to now — clears the unread badge for its counterpart. */
    async markChatRead(orderId: string) {
      return request<{ ok: true }>(`/v1/orders/${orderId}/chat/read`, { method: "POST" });
    },

    // Push notifications
    async subscribePush(subscription: { endpoint: string; keys: { p256dh: string; auth: string } }) {
      return request<{ ok: true }>("/v1/push/subscribe", {
        method: "POST",
        body: JSON.stringify(subscription),
      });
    },
    async unsubscribePush(endpoint: string) {
      return request<{ ok: true }>("/v1/push/unsubscribe", {
        method: "POST",
        body: JSON.stringify({ endpoint }),
      });
    },

    // Payments
    async refreshPayment(paymentId: string) {
      return request<{ payment: Payment }>(`/v1/payments/${paymentId}/refresh`);
    },

    // Riders
    async applyAsRider(input: {
      area?: string;
      vehicleInfo?: string;
      bio?: string;
      momoMsisdn?: string;
      firstName?: string;
      lastName?: string;
      email?: string;
      altPhone?: string;
      stageAddress?: string;
      homeAddress?: string;
      stageLat?: number;
      stageLng?: number;
      stageName?: string;
      stageChairmanName?: string;
      stageChairmanContact?: string;
      emergencyContactName?: string;
      emergencyContactPhone?: string;
    }) {
      return request<{ rider: Rider }>("/v1/riders/apply", { method: "POST", body: JSON.stringify(input) });
    },
    /** Sets (or clears, with `null`) the rider's own standing Luganda voice —
     * used for every order's list audio from then on. */
    async updateVoicePreference(voice: string | null) {
      return request<{ rider: Rider }>("/v1/riders/me/voice-preference", { method: "PUT", body: JSON.stringify({ voice }) });
    },
    /** Uploads the rider's National ID scan (verification only). `file` is a browser File/Blob. */
    async uploadRiderIdDocument(file: Blob) {
      const form = new FormData();
      form.append("file", file);
      const res = await f(`${root}/v1/riders/id-document`, {
        method: "POST",
        headers: authHeaders(),
        body: form,
      });
      return json<{ rider: Rider }>(res);
    },
    /** Uploads the rider's own face photo — shown to customers once matched, mandatory for profile completion. */
    async uploadRiderProfilePhoto(file: Blob) {
      const form = new FormData();
      form.append("file", file);
      const res = await f(`${root}/v1/riders/profile-photo`, {
        method: "POST",
        headers: authHeaders(),
        body: form,
      });
      return json<{ rider: Rider }>(res);
    },
    /** Fetches a rider's profile photo as a Blob (not JSON — raw fetch; caller builds an object URL). */
    async taxipressDriverPhotoBlob(path: string): Promise<Blob> {
      const res = await f(`${root}${path}`, { headers: authHeaders() });
      if (!res.ok) throw new Error(`API ${res.status}: failed to load driver photo`);
      return res.blob();
    },
    async riderPhotoBlob(userId: string): Promise<Blob> {
      const res = await f(`${root}/v1/riders/${userId}/photo`, { headers: authHeaders() });
      if (!res.ok) throw new Error(`API ${res.status}: failed to load rider photo`);
      return res.blob();
    },
    async setRiderOnline(online: boolean) {
      return request<{ rider: Rider }>("/v1/riders/status", { method: "POST", body: JSON.stringify({ online }) });
    },
    async myRiderProfile() {
      return request<{ rider: Rider | null }>("/v1/riders/me");
    },
    async myRiderOrders() {
      return request<{ orders: OrderRow[] }>("/v1/riders/me/orders");
    },
    /** Unmatched orders currently open to this rider — nearest riders see each one first, then it widens. */
    async availableJobs() {
      return request<{ jobs: AvailableJob[] }>("/v1/riders/jobs/available");
    },
    /** Item-level detail for a still-open job — the available-jobs feed itself withholds this until claimed. */
    async previewJob(orderId: string) {
      return request<{ items: ListItem[] }>(`/v1/riders/jobs/${orderId}/preview`);
    },
    async myWallet() {
      return request<Wallet>("/v1/riders/me/wallet");
    },
    async transferProviderWallet(input: { providerType: "rider" | "merchant" | "car" | "work" | "relay" | "education" | "service" | "talent" | "taxipress"; providerId?: string; amount: number }, idempotencyKey: string) {
      return request<{ transferId: string; amount: number; providerBalance?: number; personalBalance?: number; replayed?: boolean }>("/v1/wallet/provider-transfers", {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify(input),
      });
    },
    async getProviderWallets() {
      return request<{ wallets: { providerType: "rider" | "merchant" | "car" | "work" | "relay" | "education" | "service" | "talent" | "taxipress"; providerId: string; label: string; balance: number }[]; environment: "live" | "sandbox" }>("/v1/wallet/provider-wallets");
    },
    /** Funds the rider's own wallet via mobile money — the only way to top
     * back up when "deposit" mode requires a minimum balance to keep
     * taking jobs. */
    async topUpRiderWallet(input: { amount: number; msisdn: string }) {
      return request<{ topupId: string; status: "pending"; network: string | null; redirectUrl?: string }>(
        "/v1/riders/me/wallet/topup",
        { method: "POST", body: JSON.stringify(input) },
      );
    },
    async refreshRiderTopup(id: string) {
      return request<{ topup: { id: string; status: "pending" | "successful" | "failed"; amount: number } }>(
        `/v1/riders/me/wallet/topups/${id}/refresh`,
      );
    },
    /** Omit `amount` to withdraw everything above the reserve (if any); pass
     * one to leave more than that behind — never less. `mobileNumberId` is
     * required once the rider has 2 saved withdrawal numbers (no reasonable
     * default between them), optional with 0 or 1 saved. */
    async withdrawWallet(amount?: number, mobileNumberId?: string) {
      return request<{ withdrawalId: string; amount: number; status: "pending" }>("/v1/riders/me/wallet/withdraw", {
        method: "POST",
        body: JSON.stringify({ ...(amount != null ? { amount } : {}), ...(mobileNumberId ? { mobileNumberId } : {}) }),
      });
    },
    async refreshWithdrawal(id: string) {
      return request<{ withdrawal: Wallet["withdrawals"][number] }>(`/v1/riders/me/wallet/withdrawals/${id}/refresh`);
    },
    /** Pays out the rider's entire balance (reserve included) and locks the
     * account — refused if they've got an order in flight. */
    async closeRiderAccount() {
      return request<{ ok: true; paidOut: number }>("/v1/riders/me/close-account", { method: "POST" });
    },

    // Restaurants — Phase 1 (see apps/api/src/restaurants/routes.ts). Not
    // yet a first-class account role; any signed-in customer can apply.
    async applyAsRestaurant(input: {
      businessType?: import("./food-business.js").FoodBusinessType;
      name: string;
      description?: string;
      cuisine?: string;
      phone?: string;
      address?: string;
      lat?: number;
      lng?: number;
      openTime?: string | null;
      closeTime?: string | null;
    }) {
      return request<{ restaurant: Restaurant }>("/v1/restaurants/apply", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async myRestaurant() {
      return request<{ restaurant: Restaurant }>("/v1/restaurants/me");
    },
    async myFoodOrders(view: 'active' | 'history' = 'active', cursor?: string) {
      const query = new URLSearchParams({ view });
      if (cursor) query.set('cursor', cursor);
      return request<import('./food-orders.js').FoodSellerOrders>(`/v1/restaurants/me/orders?${query}`);
    },
    async acceptFoodOrder(orderId: string, prepMinutes?: number) {
      return request<{ ok: boolean; sellerStatus: string }>(`/v1/restaurants/me/orders/${encodeURIComponent(orderId)}/accept`, {
        method: "POST",
        body: JSON.stringify(prepMinutes != null ? { prepMinutes } : {}),
      });
    },
    async rejectFoodOrder(orderId: string, reason: string) {
      return request<{ ok: boolean; sellerStatus: string }>(`/v1/restaurants/me/orders/${encodeURIComponent(orderId)}/reject`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
    },
    async markFoodOrderPreparing(orderId: string) {
      return request<{ ok: boolean; sellerStatus: string }>(`/v1/restaurants/me/orders/${encodeURIComponent(orderId)}/preparing`, {
        method: "POST",
        body: JSON.stringify({}),
      });
    },
    async markFoodOrderReady(orderId: string, bagsCount?: number) {
      return request<{ ok: boolean; sellerStatus: string; pickupCode: string }>(`/v1/restaurants/me/orders/${encodeURIComponent(orderId)}/ready`, {
        method: "POST",
        body: JSON.stringify(bagsCount != null ? { bagsCount } : {}),
      });
    },
    async confirmFoodOrderPickup(orderId: string, input?: { pickupCode?: string; bagsCount?: number }) {
      return request<{ ok: boolean; sellerStatus: string; dualConfirmed: boolean }>(`/v1/restaurants/me/orders/${encodeURIComponent(orderId)}/confirm-pickup`, {
        method: "POST",
        body: JSON.stringify(input ?? {}),
      });
    },
    async confirmRiderFoodPickup(orderId: string, pickupCode: string, bagsCount?: number) {
      return request<{ ok: boolean; dualConfirmed: boolean }>(`/v1/orders/${encodeURIComponent(orderId)}/food-pickup`, {
        method: "POST",
        body: JSON.stringify({ pickupCode, ...(bagsCount != null ? { bagsCount } : {}) }),
      });
    },
    async updateRestaurant(input: Partial<{
      themeScene: import("./colour-scenes.js").ColourScene;
      themeMode: "auto" | "light" | "dark";
      businessType: import("./food-business.js").FoodBusinessType;
      name: string;
      description: string;
      cuisine: string;
      phone: string;
      address: string;
      lat: number;
      lng: number;
      isOpen: boolean;
      openTime: string | null;
      closeTime: string | null;
    }>) {
      return request<{ restaurant: Restaurant }>("/v1/restaurants/me", {
        method: "PATCH",
        body: JSON.stringify(input),
      });
    },
    /** Provider Account edits one food business by id: the workspace headers pick it, whatever zone is open. */
    async updateProviderRestaurant(restaurantId: string, input: Partial<{ name: string; description: string; cuisine: string; address: string }>) {
      return request<{ restaurant: Restaurant }>("/v1/restaurants/me", {
        method: "PATCH",
        headers: { "X-Provider-Service": "food", "X-Provider-Account": restaurantId },
        body: JSON.stringify(input),
      });
    },
    /** Provider Account edits the Work account by id: the workspace headers pick it, whatever zone is open. */
    async updateProviderWork(providerId: string, input: Partial<{ displayName: string; companyName: string; bio: string; baseArea: string }>) {
      return request<{ provider: WorkProviderProfile }>("/v1/work/provider/me", {
        method: "PUT",
        headers: { "X-Provider-Service": "work", "X-Provider-Account": providerId },
        body: JSON.stringify(input),
      });
    },
    async merchantBalance(merchantId: string) {
      return request<{ balance: MerchantBalance; currency: "UGX"; environment: PlatformEnvironment; personalWalletActive?: boolean; personalWalletActivationAvailable?: boolean; providerWalletTransfersEnabled?: boolean; canMoveToPersonal?: boolean }>(
        `/v1/merchants/${merchantId}/balance`,
      );
    },
    async merchantCategories() {
      return request<{ categories: MerchantCategory[] }>("/v1/merchant-categories");
    },
    async applyAsMerchant(input: {
      legalName: string;
      displayName: string;
      categoryId: string;
      outletName: string;
      phone?: string;
      address?: string;
      lat: number;
      lng: number;
    }) {
      return request<{ merchant: Merchant; outlet: MerchantOutlet }>("/v1/merchants/apply", {
        method: "POST",
        body: JSON.stringify({ ...input, businessKind: "business" }),
      });
    },
    async myMerchants() {
      return request<{ merchants: Merchant[] }>("/v1/merchants/me");
    },
    async updateMerchant(merchantId: string, input: { legalName?: string; displayName?: string }) {
      return request<{ merchant: Merchant }>(`/v1/merchants/${merchantId}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      });
    },
    async submitMerchantKyc(merchantId: string, input: { registrationNumber: string; taxId: string }) {
      return request<{ kyc: { status: "in_review" } }>(`/v1/merchants/${merchantId}/kyc`, {
        method: "POST",
        body: JSON.stringify({ ...input, declarationAccepted: true }),
      });
    },
    async uploadMerchantKycDocument(merchantId: string, type: "owner-id" | "business-registration", file: Blob) {
      const form = new FormData();
      form.append("file", file);
      const res = await f(`${root}/v1/merchants/${merchantId}/kyc-documents/${type}`, {
        method: "POST",
        headers: authHeaders(),
        body: form,
      });
      return json<{ document: { type: string; uploaded: true } }>(res);
    },
    async merchantOutlets(merchantId: string) {
      return request<{ outlets: MerchantOutlet[] }>(`/v1/merchants/${merchantId}/outlets`);
    },
    async createMerchantOutlet(merchantId: string, input: {
      categoryId: string; name: string; phone?: string; address?: string; lat: number; lng: number;
    }) {
      return request<{ outlet: MerchantOutlet }>(`/v1/merchants/${merchantId}/outlets`, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async updateMerchantOutlet(merchantId: string, outletId: string, input: Partial<{
      name: string; phone: string | null; address: string | null; lat: number; lng: number;
      status: "active" | "suspended" | "closed";
    }>) {
      return request<{ outlet: MerchantOutlet }>(`/v1/merchants/${merchantId}/outlets/${outletId}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      });
    },
    async merchantMembers(merchantId: string) {
      return request<{ members: MerchantMember[] }>(`/v1/merchants/${merchantId}/members`);
    },
    async addMerchantMember(merchantId: string, input: {
      identifier: string; role: "finance" | "manager" | "cashier"; outletId?: string | null;
    }) {
      return request<{ member: { userId: string; role: string; status: "active" } }>(`/v1/merchants/${merchantId}/members`, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async removeMerchantMember(merchantId: string, userId: string) {
      return request<{ ok: true }>(`/v1/merchants/${merchantId}/members/${userId}`, { method: "DELETE" });
    },
    async merchantTransactions(merchantId: string) {
      return request<{ transactions: MerchantTransaction[] }>(`/v1/merchants/${merchantId}/transactions`);
    },
    async merchantPayments(merchantId: string) {
      return request<{ payments: MerchantPaymentSummary[] }>(`/v1/merchants/${merchantId}/payments`);
    },
    async merchantSettlements(merchantId: string) {
      return request<{ settlements: MerchantSettlement[] }>(`/v1/merchants/${merchantId}/settlements`);
    },
    async merchantDisputes(merchantId: string) {
      return request<{ disputes: MerchantDispute[] }>(`/v1/merchants/${merchantId}/disputes`);
    },
    async createMerchantDispute(merchantId: string, merchantPaymentId: string, reason: string) {
      return request<{ dispute: MerchantDispute }>(`/v1/merchants/${merchantId}/disputes`, {
        method: "POST",
        body: JSON.stringify({ merchantPaymentId, reason }),
      });
    },
    async merchantSettlementAccounts(merchantId: string) {
      return request<{ settlementAccounts: MerchantSettlementAccount[] }>(
        `/v1/merchants/${merchantId}/settlement-accounts`,
      );
    },
    async addMerchantSettlementAccount(merchantId: string, input: {
      type: "momo" | "bank";
      provider: string;
      accountRef: string;
      accountName?: string;
      networkOrBank?: string;
    }) {
      return request<{ settlementAccount: { id: string; status: "pending_verification"; coolingHours: number } }>(
        `/v1/merchants/${merchantId}/settlement-accounts`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },
    async quoteMerchantSettlement(merchantId: string, input: {
      settlementAccountId: string;
      amount: number;
      mode: "instant" | "scheduled";
    }) {
      return request<{ quote: { id: string; amount: number; fee: number; totalDebit: number; currency: "UGX"; expiresInSeconds: number } }>(
        `/v1/merchants/${merchantId}/settlement-quotes`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },
    async createMerchantSettlement(merchantId: string, quoteId: string, idempotencyKey: string) {
      return request<{ settlement: MerchantSettlement }>(`/v1/merchants/${merchantId}/settlements`, {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify({ quoteId }),
      });
    },
    async refreshMerchantSettlement(merchantId: string, settlementId: string) {
      return request<{ settlement: MerchantSettlement }>(
        `/v1/merchants/${merchantId}/settlements/${settlementId}/refresh`,
        { method: "POST" },
      );
    },
    async createMerchantPayment(input: {
      orderId: string;
      outletCode?: string;
      amount: number;
      items?: Array<{ itemId: string; amount: number }>;
      riderLat?: number;
      riderLng?: number;
      accuracyM?: number;
      capturedAt?: string;
      evidenceMode?: "gps" | "dynamic_request" | "merchant_reauth_receipt";
      receiptReference?: string;
    }, idempotencyKey: string) {
      return request<{ payment: MerchantPayment }>("/v1/merchant-payments", {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify(input),
      });
    },
    async lookupPurchaseOutlet(code: string) {
      return request<{outlets:Array<{id:string;code:string;name:string;address:string|null;display_name:string}>}>(`/v1/rider/merchant-outlets/${encodeURIComponent(code)}`);
    },
    async listMerchantPurchases(orderId: string) {
      return request<{budget:ListPurchaseBudget;purchases:MerchantPayment[]}>(`/v1/rider/orders/${orderId}/merchant-purchases`);
    },
    async cancelListMerchantPurchase(id: string) {
      return request<{ok:true}>(`/v1/merchant-payments/${id}/rider-cancel`,{method:"POST"});
    },
    async merchantPayment(id: string) {
      return request<{ payment: MerchantPayment }>(`/v1/merchant-payments/${id}`);
    },
    async confirmMerchantPayment(id: string, amount: number) {
      return request<{ payment: MerchantPayment }>(`/v1/merchant-payments/${id}/merchant-confirm`, {
        method: "POST",
        body: JSON.stringify({ amount }),
      });
    },

    // Menu — see apps/api/src/restaurants/menu.ts.
    async myMenu() {
      return request<RestaurantMenu>("/v1/restaurants/me/menu");
    },
    async createMenuCategory(input: { name: string; sortOrder?: number }) {
      return request<{ category: MenuCategory }>("/v1/restaurants/me/menu/categories", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async updateMenuCategory(id: string, input: Partial<{ name: string; sortOrder: number }>) {
      return request<{ category: MenuCategory }>(`/v1/restaurants/me/menu/categories/${id}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      });
    },
    async deleteMenuCategory(id: string) {
      return request<{ ok: true }>(`/v1/restaurants/me/menu/categories/${id}`, { method: "DELETE" });
    },
    async createMenuItem(input: {
      name: string;
      description?: string;
      price: number;
      categoryId?: string | null;
      available?: boolean;
      prepTimeMinutes?: number;
      sortOrder?: number;
      badge?: MenuItemBadge | null;
    }) {
      return request<{ item: MenuItem }>("/v1/restaurants/me/menu/items", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async updateMenuItem(
      id: string,
      input: Partial<{
        featured: boolean;
        name: string;
        description: string | null;
        price: number;
        categoryId: string | null;
        available: boolean;
        prepTimeMinutes: number | null;
        sortOrder: number;
        badge: MenuItemBadge | null;
      }>,
    ) {
      return request<{ item: MenuItem }>(`/v1/restaurants/me/menu/items/${id}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      });
    },
    async deleteMenuItem(id: string) {
      return request<{ ok: true }>(`/v1/restaurants/me/menu/items/${id}`, { method: "DELETE" });
    },
    /** Replaces the item's full option/choice set in one call — see the
     * file doc comment in apps/api/src/restaurants/menu.ts for why. */
    async setMenuItemOptions(
      itemId: string,
      options: Array<{
        name: string;
        required?: boolean;
        id?: string;
        multiSelect?: boolean;
        choices: Array<{ id?: string; name: string; priceDelta?: number }>;
      }>,
    ) {
      return request<{ options: MenuItemOption[] }>(`/v1/restaurants/me/menu/items/${itemId}/options`, {
        method: "PUT",
        body: JSON.stringify({ options }),
      });
    },
    async uploadMenuItemPhoto(itemId: string, file: Blob) {
      const form = new FormData();
      form.append("file", file);
      const res = await f(`${root}/v1/restaurants/me/menu/items/${itemId}/photo`, {
        method: "POST",
        headers: authHeaders(),
        body: form,
      });
      return json<{ ok: true }>(res);
    },
    /** Streams a menu item's photo as a Blob (not JSON — raw fetch, mirrors uploadMenuItemPhoto). */
    async menuItemPhotoBlob(itemId: string, revision?: number): Promise<Blob> {
      const suffix = revision ? `?v=${encodeURIComponent(String(revision))}` : "";
      const res = await f(`${root}/v1/restaurants/menu-items/${itemId}/photo${suffix}`, { headers: authHeaders() });
      if (!res.ok) throw new Error(`API ${res.status}: failed to load photo`);
      return res.blob();
    },

    // Restaurant chat — customer <-> restaurant messaging, separate from the
    // order chat (customer/rider). One continuous thread per (restaurant,
    // customer) pair; a message can optionally reference a menu item.
    async getRestaurantChat(restaurantId: string) {
      return request<{ restaurantName: string; restaurantOwnerId: string; messages: RestaurantChatMessage[] }>(
        `/v1/restaurants/${restaurantId}/chat`,
      );
    },
    async sendRestaurantChat(restaurantId: string, body: string, menuItem?: { id: string; name: string }, replyToId?: string) {
      return request<{ id: string }>(`/v1/restaurants/${restaurantId}/chat`, {
        method: "POST",
        body: JSON.stringify({ body, menuItemId: menuItem?.id, menuItemName: menuItem?.name, replyToId }),
      });
    },
    /** Mirrors sendChatMedia's own "type" + "file" multipart shape, so both composers behave identically. */
    async sendRestaurantChatMedia(restaurantId: string, type: "image" | "voice", file: Blob, replyToId?: string) {
      const form = new FormData();
      form.append("type", type);
      form.append("file", file, type === "image" ? "photo.jpg" : "voice.webm");
      if (replyToId) form.append("replyToId", replyToId);
      const res = await f(`${root}/v1/restaurants/${restaurantId}/chat`, {
        method: "POST",
        headers: authHeaders(),
        body: form,
      });
      return json<{ id: string }>(res);
    },
    async markRestaurantChatRead(restaurantId: string) {
      return request<{ ok: true }>(`/v1/restaurants/${restaurantId}/chat/read`, { method: "POST" });
    },
    /** Deletes a restaurant-chat message — "me" hides it from just this
     * account's own view, "everyone" clears its content for both sides. */
    async deleteRestaurantChatMessage(messageId: string, scope: "me" | "everyone") {
      return request<{ ok: true; scope: "me" | "everyone" }>(`/v1/restaurant-chat/${messageId}/delete`, {
        method: "POST",
        body: JSON.stringify({ scope }),
      });
    },
    /** Restaurant-owner side: every customer thread, and replying to one. */
    async myRestaurantChatThreads() {
      return request<{ threads: RestaurantChatThread[] }>("/v1/restaurants/me/chat/threads");
    },
    async myRestaurantChatThread(customerId: string) {
      return request<{ customerName: string | null; messages: RestaurantChatMessage[] }>(
        `/v1/restaurants/me/chat/${customerId}`,
      );
    },
    async replyRestaurantChat(customerId: string, body: string, replyToId?: string) {
      return request<{ id: string }>(`/v1/restaurants/me/chat/${customerId}`, {
        method: "POST",
        body: JSON.stringify({ body, replyToId }),
      });
    },
    async replyRestaurantChatMedia(customerId: string, type: "image" | "voice", file: Blob, replyToId?: string) {
      const form = new FormData();
      form.append("type", type);
      form.append("file", file, type === "image" ? "photo.jpg" : "voice.webm");
      if (replyToId) form.append("replyToId", replyToId);
      const res = await f(`${root}/v1/restaurants/me/chat/${customerId}`, {
        method: "POST",
        headers: authHeaders(),
        body: form,
      });
      return json<{ id: string }>(res);
    },
    async markRestaurantChatReadAsOwner(customerId: string) {
      return request<{ ok: true }>(`/v1/restaurants/me/chat/${customerId}/read`, { method: "POST" });
    },
    async restaurantChatMediaBlob(messageId: string): Promise<Blob> {
      const res = await f(`${root}/v1/restaurant-chat/media/${messageId}`, { headers: authHeaders() });
      if (!res.ok) throw new Error(`API ${res.status}: failed to load photo`);
      return res.blob();
    },

    // Rider subscription — see apps/api/src/riders/subscription.ts.
    async myRiderSubscription() {
      return request<{ subscription: RiderSubscriptionView; payments: RiderSubscriptionPayment[] }>(
        "/v1/riders/me/subscription",
      );
    },
    async paySubscription() {
      return request<{ paymentId: string; amount: number; status: "pending"; network: string | null }>(
        "/v1/riders/me/subscription/pay",
        { method: "POST" },
      );
    },
    async refreshSubscriptionPayment(id: string) {
      return request<{ payment: RiderSubscriptionPayment }>(`/v1/riders/me/subscription/payments/${id}/refresh`);
    },

    // Rider "Pro" — a separate, optional paid tier from the subscription
    // above; see apps/api/src/riders/pro-subscription.ts.
    async myRiderProSubscription() {
      return request<{ subscription: RiderProSubscriptionView; payments: RiderProSubscriptionPayment[] }>(
        "/v1/riders/me/pro-subscription",
      );
    },
    /** `mode` is only required when the admin has both recurring and
     * one-time pricing enabled at once; omit it when just one is offered. */
    async payProSubscription(mode?: "recurring" | "once") {
      return request<{ paymentId: string; amount: number; mode: "recurring" | "once"; status: "pending"; network: string | null }>(
        "/v1/riders/me/pro-subscription/pay",
        { method: "POST", body: JSON.stringify({ mode }) },
      );
    },
    async refreshProSubscriptionPayment(id: string) {
      return request<{ payment: RiderProSubscriptionPayment }>(`/v1/riders/me/pro-subscription/payments/${id}/refresh`);
    },

    // Saved locations
    async getLocations() {
      return request<{ locations: SavedLocation[] }>("/v1/locations");
    },
    async saveLocation(input: { label: string; area?: string; address?: string; lat?: number; lng?: number }) {
      return request<{ location: SavedLocation }>("/v1/locations", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async deleteLocation(id: string) {
      return request<{ ok: true }>(`/v1/locations/${id}`, { method: "DELETE" });
    },

    // Google AI Studio keys (admin) — see apps/api/src/speech/ai-keys.ts.
    async adminAiKeys(pool?: string) {
      return request<AiKeysOverview>(`/v1/admin/ai-keys${pool && pool !== "shared" ? `?pool=${encodeURIComponent(pool)}` : ""}`);
    },
    async adminAddAiKeys(keys: Array<{ label?: string; key: string; projectTag?: string }>, pool?: string) {
      return request<AiKeysOverview & { results: AiKeyAddResult[] }>("/v1/admin/ai-keys", { method: "POST", body: JSON.stringify({ keys, ...(pool && pool !== "shared" ? { pool } : {}) }) });
    },
    /** `assignTo` moves the key to a pool: "shared" or an AI feature id. `pool` is the pool the page is showing, so the reply matches it. */
    async adminUpdateAiKey(id: string, input: { enabled?: boolean; label?: string; projectTag?: string | null; assignTo?: string }, pool?: string) {
      return request<AiKeysOverview>(`/v1/admin/ai-keys/${id}${pool && pool !== "shared" ? `?pool=${encodeURIComponent(pool)}` : ""}`, { method: "PATCH", body: JSON.stringify(input) });
    },
    async adminResetAiKey(id: string) {
      return request<AiKeysOverview>(`/v1/admin/ai-keys/${id}/reset`, { method: "POST" });
    },
    async adminTestAiKey(id: string) {
      return request<AiKeysOverview & { result: { ok: boolean; detail: string } }>(`/v1/admin/ai-keys/${id}/test`, { method: "POST" });
    },
    /** Pick a master key; with null, clears the master of `pool` ("shared" or an AI feature id). */
    async adminSetMasterAiKey(id: string | null, pool?: string) {
      return request<AiKeysOverview>(`/v1/admin/ai-keys/${id ?? (pool && pool !== "shared" ? pool : "none")}/master`, { method: id ? "PUT" : "DELETE" });
    },
    async adminDeleteAiKey(id: string) {
      return request<AiKeysOverview>(`/v1/admin/ai-keys/${id}`, { method: "DELETE" });
    },
    async adminSetAiKeyMode(mode: AiKeyMode, pool?: string) {
      return request<AiKeysOverview>(`/v1/admin/ai-keys-mode${pool && pool !== "shared" ? `?pool=${encodeURIComponent(pool)}` : ""}`, { method: "PUT", body: JSON.stringify({ mode }) });
    },
    async adminSetAiKeyRotation(rotationSeconds: number, pool?: string) {
      return request<AiKeysOverview>(`/v1/admin/ai-keys-rotation${pool && pool !== "shared" ? `?pool=${encodeURIComponent(pool)}` : ""}`, { method: "PUT", body: JSON.stringify({ rotationSeconds }) });
    },
    async adminEmailKeys() {
      return request<EmailKeysOverview>("/v1/admin/email-keys");
    },
    async adminAddEmailKeys(keys: Array<{ label: string; key: string; accountTag: string; fromAddress: string }>) {
      return request<EmailKeysOverview & { results: Array<{ label: string; status: "added" | "duplicate" }> }>("/v1/admin/email-keys", { method: "POST", body: JSON.stringify({ keys }) });
    },
    async adminSetEmailKeySettings(settings: EmailKeySettings) {
      return request<EmailKeysOverview>("/v1/admin/email-keys/settings", { method: "PUT", body: JSON.stringify(settings) });
    },
    async adminSetLiveEmailKey(id: string) {
      return request<EmailKeysOverview>(`/v1/admin/email-keys/${id}/live`, { method: "PUT" });
    },
    async adminEnableEmailKey(id: string, enabled: boolean) {
      return request<EmailKeysOverview>(`/v1/admin/email-keys/${id}`, { method: "PATCH", body: JSON.stringify({ enabled }) });
    },
    async adminDeleteEmailKey(id: string) {
      return request<EmailKeysOverview>(`/v1/admin/email-keys/${id}`, { method: "DELETE" });
    },
    async adminTransactionReceipts() {
      return request<TransactionReceiptsOverview>("/v1/admin/receipts");
    },
    async adminSetTransactionReceipts(config: Partial<Omit<TransactionReceiptConfig, "addons">> & { addons?: Partial<TransactionReceiptAddons> }) {
      return request<TransactionReceiptsOverview>("/v1/admin/receipts/config", { method: "PUT", body: JSON.stringify(config) });
    },
    async adminSendTestReceipt(status: TransactionReceiptStatus, email?: string, module?: string) {
      return request<{ ok: true; to: string | null; module: string; images: boolean; routeMap: boolean; addons: number }>("/v1/admin/receipts/test", { method: "POST", body: JSON.stringify({ status, ...(email ? { email } : {}), ...(module ? { module } : {}) }) });
    },

    // People a customer books rides for — see apps/api/src/passengers/routes.ts.
    async getPassengers() {
      return request<{ passengers: SavedPassenger[]; enabled: boolean }>("/v1/passengers");
    },
    async savePassenger(input: RidePassenger) {
      return request<{ passenger: SavedPassenger }>("/v1/passengers", { method: "POST", body: JSON.stringify(input) });
    },
    async deletePassenger(id: string) {
      return request<{ ok: true }>(`/v1/passengers/${id}`, { method: "DELETE" });
    },
    /** The passenger's trip link — public, the token is the secret. */
    async getSharedTrip(token: string) {
      return request<{ trip: SharedTrip }>(`/v1/trips/${encodeURIComponent(token)}`);
    },

    // Saved mobile money numbers — up to 2 per purpose (see
    // apps/api/src/account/mobile-numbers.ts).
    async getMobileNumbers(purpose: MobileNumberPurpose) {
      return request<{ numbers: SavedMobileNumber[] }>(`/v1/mobile-numbers?purpose=${purpose}`);
    },
    async addMobileNumber(input: { purpose: MobileNumberPurpose; phone: string; label?: string; isPrimary?: boolean }) {
      return request<{ number: SavedMobileNumber }>("/v1/mobile-numbers", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async updateMobileNumber(id: string, input: Partial<{ phone: string; label: string | null; isPrimary: boolean }>) {
      return request<{ number: SavedMobileNumber }>(`/v1/mobile-numbers/${id}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      });
    },
    /** Texts a 6-digit code to a saved number to prove it is the owner's. */
    async sendMobileNumberCode(id: string) {
      return request<{ sent: true; devCode?: string }>(`/v1/mobile-numbers/${id}/verify/send`, { method: "POST" });
    },
    async confirmMobileNumberCode(id: string, code: string) {
      return request<{ verified: true; number: SavedMobileNumber }>(`/v1/mobile-numbers/${id}/verify/confirm`, {
        method: "POST",
        body: JSON.stringify({ code }),
      });
    },
    async deleteMobileNumber(id: string) {
      return request<{ ok: true }>(`/v1/mobile-numbers/${id}`, { method: "DELETE" });
    },

    // Voice calls — see apps/api/src/calls/routes.ts. Provider-agnostic at
    // this layer; the client picks Cloudflare-specific negotiation calls
    // only once it sees call.provider === "cloudflare".
    async startCall(input: { calleeId: string; orderId?: string; restaurantId?: string; schoolId?: string }) {
      return request<{ call: Call }>("/v1/calls", { method: "POST", body: JSON.stringify(input) });
    },
    async getIncomingCall() {
      return request<{ call: IncomingCall | null }>("/v1/calls/incoming");
    },
    async getCall(id: string) {
      return request<{ call: Call }>(`/v1/calls/${id}`);
    },
    async acceptCall(id: string) {
      return request<{ call: Call }>(`/v1/calls/${id}/accept`, { method: "POST" });
    },
    async endCall(id: string, reason: "declined" | "missed" | "ended") {
      return request<{ call: Call }>(`/v1/calls/${id}/end`, { method: "POST", body: JSON.stringify({ reason }) });
    },
    async publishCallSession(id: string, offer: SdpDescription) {
      return request<{ sessionId: string; answer: SdpDescription }>(`/v1/calls/${id}/publish`, {
        method: "POST",
        body: JSON.stringify({ sdp: offer.sdp }),
      });
    },
    async pullRemoteCallTrack(id: string) {
      return request<{ requiresRenegotiation: boolean; offer?: SdpDescription }>(`/v1/calls/${id}/pull-remote`, {
        method: "POST",
      });
    },
    async renegotiateCall(id: string, answer: SdpDescription) {
      return request<{ ok: true }>(`/v1/calls/${id}/renegotiate`, { method: "POST", body: JSON.stringify({ sdp: answer.sdp }) });
    },

    // "webrtc_p2p" — direct browser-to-browser, no media relay. Free STUN
    // (+ optional admin-configured TURN) for NAT traversal; offer/answer
    // exchange is just two SDP blobs on the call row (see
    // apps/api/src/calls/routes.ts).
    async getCallIceServers() {
      return request<{ iceServers: IceServer[] }>("/v1/calls/ice-servers");
    },
    async postCallOffer(id: string, offer: SdpDescription) {
      return request<{ ok: true }>(`/v1/calls/${id}/offer`, { method: "POST", body: JSON.stringify({ sdp: offer.sdp }) });
    },
    async postCallAnswer(id: string, answer: SdpDescription) {
      return request<{ ok: true }>(`/v1/calls/${id}/answer`, { method: "POST", body: JSON.stringify({ sdp: answer.sdp }) });
    },

    // Admin — calls provider toggle + credentials (mirrors the payments
    // provider/credentials endpoints just above).
    async adminGetCallsSettings() {
      return request<CallsAdminSettings>("/v1/admin/calls-settings");
    },
    async adminSetCallsProvider(provider: CallProviderIdentity) {
      return request<{ activeProvider: CallProviderIdentity }>("/v1/admin/calls-settings", {
        method: "PUT",
        body: JSON.stringify({ provider }),
      });
    },
    async adminSaveCallCredentials(provider: Exclude<CallProviderIdentity, "mock">, fields: Record<string, string>) {
      return request<{ changed: string[] }>(`/v1/admin/calls/credentials/${provider}`, {
        method: "PUT",
        body: JSON.stringify({ fields }),
      });
    },
    async adminClearCallCredential(provider: Exclude<CallProviderIdentity, "mock">, field: string) {
      return request<{ ok: true }>(`/v1/admin/calls/credentials/${provider}/${field}`, { method: "DELETE" });
    },

    // Admin — maps provider toggle + credentials (mirrors the calls
    // provider/credentials endpoints just above).
    async adminGetMapsSettings() {
      return request<MapsAdminSettings>("/v1/admin/maps-settings");
    },
    async adminSetMapsProvider(provider: MapsProviderIdentity) {
      return request<{ activeProvider: MapsProviderIdentity }>("/v1/admin/maps-settings", {
        method: "PUT",
        body: JSON.stringify({ provider }),
      });
    },
    async adminSetJawgLightStyle(style: JawgLightStyle) {
      return request<{ jawgLightStyle: JawgLightStyle }>("/v1/admin/maps/jawg-style", {
        method: "PUT",
        body: JSON.stringify({ style }),
      });
    },
    async adminSaveMapsCredentials(provider: Exclude<MapsProviderIdentity, "streetmaps">, fields: Record<string, string>) {
      return request<{ changed: string[] }>(`/v1/admin/maps/credentials/${provider}`, {
        method: "PUT",
        body: JSON.stringify({ fields }),
      });
    },
    async adminClearMapsCredential(provider: Exclude<MapsProviderIdentity, "streetmaps">, field: string) {
      return request<{ ok: true }>(`/v1/admin/maps/credentials/${provider}/${field}`, { method: "DELETE" });
    },
    async adminSetNavMode(mode: NavMode) {
      return request<{ navMode: NavMode }>("/v1/admin/nav-mode", {
        method: "PUT",
        body: JSON.stringify({ mode }),
      });
    },

    // Customer wallet — closed-loop store credit (top up, spend, no cash-out).
    async getWallet() {
      return request<CustomerWallet>("/v1/wallet");
    },
    async activatePersonalWallet() {
      return request<{ walletType: "personal"; active: true }>("/v1/personal-wallet/activate", { method: "POST" });
    },
    async getPersonalWalletStatus() {
      return request<{ walletType: "personal"; active: boolean; activationAvailable: boolean }>("/v1/personal-wallet/status");
    },
    async topUpWallet(input: { amount: number; msisdn?: string; method?: "mobile_money" | "card"; card?: CardInput; attemptKey?: string }) {
      return request<{ topupId: string; status: WalletTopup["status"]; network: string | null; redirectUrl?: string; nextAction?: PaymentNextAction; recoveryPending?: boolean; replay?: boolean }>(
        "/v1/wallet/topup",
        { method: "POST", body: JSON.stringify(input) },
      );
    },
    /** Whether card entry is Peebee's own form or Flutterwave's hosted page, and whether mobile money is prompted in-app. */
    async getPaymentOptions() {
      return request<PaymentOptions>("/v1/payments/options");
    },
    /** Next step of a direct card payment: the PIN or billing address, or the one-time code. `id` is the payment or top-up id. */
    async continueCardPayment(id: string, input: CardContinueInput) {
      return request<{ status: string; redirectUrl?: string | null; nextAction?: PaymentNextAction | null }>(
        `/v1/payments/${id}/card/continue`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },
    async getCustomerTopups() {
      return request<{ topups: Pick<WalletTopup, "id" | "amount" | "method" | "status" | "created_at">[] }>("/v1/wallet/topups");
    },
    async refreshTopup(id: string) {
      return request<{ topup: Pick<WalletTopup, "id" | "amount" | "method" | "status" | "created_at"> }>(`/v1/wallet/topups/${encodeURIComponent(id)}/refresh`);
    },
    /** Sends money straight into another customer's wallet by phone/email. */
    async transferWallet(input: { recipient?: string; recipientId?: string; amount: number; note?: string; fromWalletId?: string; idempotencyKey?: string }) {
      return request<{ balance: number; recipientName: string; replay?: boolean }>("/v1/wallet/transfer", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async setCelebrationBirthdayReminder(eventId:string,input:{invite:string;phone:string;proof:string;enabled:boolean;push:boolean}) {
      return request<{enabled:boolean}>(`/v1/guest/celebration/${encodeURIComponent(eventId)}/reminder`,{method:"POST",body:JSON.stringify(input)});
    },
    async getCelebrationBirthdayReminders() {
      return request<{reminders:{event_id:string;title:string;starts_at:string;today:number}[]}>("/v1/clarion/celebrations/birthday-reminders");
    },
    async disableCelebrationBirthdayReminder(eventId:string) {
      return request<{ok:boolean}>(`/v1/clarion/celebrations/birthday-reminders/${encodeURIComponent(eventId)}/disable`,{method:"POST"});
    },
    async writeBirthdayReminderWish(eventId:string,text:string) {
      return request<{ok:boolean}>(`/v1/clarion/celebrations/birthday-reminders/${encodeURIComponent(eventId)}/wish`,{method:"POST",body:JSON.stringify({text})});
    },
    async payCelebrationGift(input:{amount:number;idempotencyKey:string;celebrationGift:{eventId:string;invite:string;phone:string;proof:string}}) {
      return request<{giftId:string;status:"successful";amountUgx:number;replay?:boolean}>("/v1/wallet/transfer",{method:"POST",body:JSON.stringify(input)});
    },
    async lookupRecipient(q: string) {
      return request<import("./domain.js").RecipientLookup>(`/v1/wallet/lookup?q=${encodeURIComponent(q)}`);
    },
    async getWalletContacts() {
      return request<{ contacts: import("./domain.js").WalletContact[]; available: boolean }>("/v1/wallet/contacts");
    },
    async saveWalletContact(input: { recipient?: string; recipientId?: string; nickname?: string }) {
      return request<{ contact: import("./domain.js").WalletContact }>("/v1/wallet/contacts", { method: "POST", body: JSON.stringify(input) });
    },
    async renameWalletContact(id: string, nickname: string) {
      return request<{ ok: true }>(`/v1/wallet/contacts/${id}`, { method: "PATCH", body: JSON.stringify({ nickname }) });
    },
    async deleteWalletContact(id: string) {
      return request<{ ok: true }>(`/v1/wallet/contacts/${id}`, { method: "DELETE" });
    },
    async getWalletRequests() {
      return request<{ requests: import("./domain.js").WalletMoneyRequest[]; incomingOpen: number; available: boolean; enabled?: boolean }>("/v1/wallet/requests");
    },
    async createWalletRequest(input: { payer?: string; recipientId?: string; amount: number; note?: string; intoWalletId?: string }) {
      return request<{ id: string; amount: number; personName: string; maskedPhone: string; notified: boolean }>("/v1/wallet/requests", { method: "POST", body: JSON.stringify(input) });
    },
    async payWalletRequest(id: string, input: { fromWalletId?: string; idempotencyKey?: string }) {
      return request<{ status: string; balance?: number; recipientName?: string; amount?: number; replay?: boolean }>(`/v1/wallet/requests/${id}/pay`, { method: "POST", body: JSON.stringify(input) });
    },
    async declineWalletRequest(id: string) {
      return request<{ status: string }>(`/v1/wallet/requests/${id}/decline`, { method: "POST" });
    },
    async laterWalletRequest(id: string) {
      return request<{ status: string }>(`/v1/wallet/requests/${id}/later`, { method: "POST" });
    },
    async cancelWalletRequest(id: string) {
      return request<{ status: string }>(`/v1/wallet/requests/${id}/cancel`, { method: "POST" });
    },
    async getWalletAlerts() {
      return request<{ alerts: import("./domain.js").WalletAlert[] }>("/v1/wallet/alerts");
    },
    async markWalletAlertsRead() {
      return request<{ ok: true }>("/v1/wallet/alerts/read", { method: "POST" });
    },
    async getWalletSpending(period: "week" | "month" | "all" = "month") {
      return request<import("./domain.js").WalletSpending>(`/v1/wallet/spending?period=${period}`);
    },
    async setWalletFrozen(id: string, frozen: boolean, confirm?: boolean) {
      return request<{ ok: true; frozen?: boolean }>(`/v1/wallets/${id}`, { method: "PATCH", body: JSON.stringify({ frozen, confirm }) });
    },
    /** Invites another customer to spend from this wallet on their own
     * orders. `walletId` omitted (or "primary") shares the original wallet. */
    async shareWallet(input: { recipient: string; walletId?: string }) {
      return request<{ id: string; granteeName: string; status: "pending" }>("/v1/wallet/shares", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async getWalletShares() {
      return request<WalletShares>("/v1/wallet/shares");
    },
    async acceptWalletShare(id: string) {
      return request<{ status: "active" }>(`/v1/wallet/shares/${id}/accept`, { method: "POST" });
    },
    async declineWalletShare(id: string) {
      return request<{ status: "declined" }>(`/v1/wallet/shares/${id}/decline`, { method: "POST" });
    },
    /** Owner revoking a grant, or a grantee giving up one extended to them. */
    async revokeWalletShare(id: string) {
      return request<{ status: "revoked" }>(`/v1/wallet/shares/${id}/revoke`, { method: "POST" });
    },

    // Multiple named wallets — up to 5 total including the primary/
    // original one. See apps/api/src/wallet/wallets.ts.
    async getWallets() {
      return request<CustomerWalletsResponse>("/v1/wallets");
    },
    async createWallet(name: string) {
      return request<{ wallet: CustomerWalletSummary }>("/v1/wallets", {
        method: "POST",
        body: JSON.stringify({ name }),
      });
    },
    async renameWallet(id: string, name: string) {
      return request<{ ok: true }>(`/v1/wallets/${id}`, { method: "PATCH", body: JSON.stringify({ name }) });
    },
    async renameWalletAccount(id: string, name: string) {
      return this.renameWallet(id, name);
    },
    async deleteWallet(id: string) {
      return request<{ ok: true }>(`/v1/wallets/${id}`, { method: "DELETE" });
    },
    /** Moves funds between two of your own wallets — "primary" refers to
     * the original wallet on either side. */
    async transferBetweenWallets(input: { fromWalletId: string; toWalletId: string; amount: number; idempotencyKey?: string }) {
      return request<{ fromBalance: number; toBalance: number }>("/v1/wallets/transfer", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async getWalletLedger(walletId: string) {
      return request<{ ledger: WalletLedgerEntry[] }>(`/v1/wallets/${walletId}/ledger`);
    },
    async getWalletReport(walletId: string, period: "week" | "month" | "all" = "month") {
      return request<WalletUsageReport>(`/v1/wallets/${walletId}/report?period=${period}`);
    },
    /** Admin: refunds an order's collected payment back to the customer's wallet. */
    async adminRefundToWallet(orderId: string) {
      return request<{ ok: true; refunded: number }>(`/v1/admin/orders/${orderId}/refund-to-wallet`, { method: "POST" });
    },

    // Delivery pricing settings (rate per km, service range) — public read, admin write.
    async listPickupReviews(){
      return request<{issues:Array<{id:string;order_id:string;kind:string;detail:string;pickup_area:string;no_response_action:string|null;funding_approved_by:string|null;refund_review:string|null}>}>("/v1/admin/settings/bundle-issues");
    },
    async reviewPickup(id:string,action:"platform"|"return_store"|"proportional"|"item_discount"){
      return request<{ok:boolean}>("/v1/admin/settings/bundle-issues/"+id,{method:"POST",body:JSON.stringify({action})});
    },
    getProviderIdentity: (sandbox=false) => request<{
      settings: Record<string, string | boolean | number | string[]>;
      ready: boolean; world: string; configured: {veriff:boolean;aws:boolean}; cost:number;
      checks: {id:string;user_id:string;name:string;kind:string;vendor:string;state:string;reason:string|null;flag:string|null;created_at:number}[];
    }>("/v1/admin/settings/provider-identity"+(sandbox?"?sandbox=1":"")),
    saveProviderIdentity: (settings: Record<string,unknown>) => request<{ok:boolean}>("/v1/admin/settings/provider-identity",{method:"PUT",body:JSON.stringify(settings)}),
    reviewProviderIdentity: (id:string,action:string,note:string,sandbox=false) => request<{ok:boolean}>("/v1/admin/settings/provider-identity/"+encodeURIComponent(id)+(sandbox?"?sandbox=1":""),{method:"POST",body:JSON.stringify({action,note})}),
    getIdentityPlatform: () => request<{
      ready: boolean;
      encryptionConfigured: boolean;
      world: string;
      settings: Record<string, string | boolean | number>;
      vendors: Record<string, {
        label: string;
        configured: boolean;
        fields: {
          key: string;
          label: string;
          secret: boolean;
          required: boolean;
          placeholder?: string;
          helpText?: string;
          source: "db" | "env" | "unset";
          preview: string | null;
        }[];
      }>;
    }>("/v1/admin/settings/identity-platform"),
    saveIdentityPlatform: (settings: Record<string, unknown>) =>
      request<{ ok: boolean; settings: Record<string, string | boolean | number> }>(
        "/v1/admin/settings/identity-platform",
        { method: "PUT", body: JSON.stringify(settings) },
      ),
    saveIdentityVendorCredentials: (vendor: string, fields: Record<string, string | null>) =>
      request<{ ok: boolean; saved: string[]; cleared: string[] }>(
        `/v1/admin/settings/identity-platform/credentials/${encodeURIComponent(vendor)}`,
        { method: "PUT", body: JSON.stringify(fields) },
      ),
    testIdentityVendor: (vendor: string) =>
      request<{ ok: boolean; vendor: string; mode: string; message: string; latencyMs?: number }>(
        `/v1/admin/settings/identity-platform/test/${encodeURIComponent(vendor)}`,
        { method: "POST" },
      ),
    getKycStatus: () =>
      request<{
        ready: boolean;
        enabled: boolean;
        world: string;
        kycTier: number;
        profile: {
          kyc_tier: number;
          nin_verified_at: number | null;
          phone_kyc_verified_at: number | null;
          permit_verified_at: number | null;
          passport_verified_at: number | null;
          tin_verified_at: number | null;
          kyb_verified_at: number | null;
          liveness_verified_at: number | null;
          last_sim_swap_at: number | null;
          review_flag: string | null;
          updated_at: number;
        } | null;
        limits?: {
          tier0DailyUgx: number;
          tier1DailyUgx: number;
          tier2DailyUgx: number;
          tier3DailyUgx: number;
        };
      }>("/v1/identity/kyc/status"),
    verifyKycNin: (body: { nin: string; cardNumber?: string; surname?: string; givenNames?: string; dateOfBirth?: string }) =>
      request<{ id: string; state: string; vendor: string; reason: string }>("/v1/identity/kyc/verify-nin", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    verifyKycPhone: (body: { msisdn: string; firstName?: string; lastName?: string; nin?: string }) =>
      request<{ id: string; state: string; vendor: string; simSwapFlagged?: boolean; reason: string }>(
        "/v1/identity/kyc/verify-phone",
        { method: "POST", body: JSON.stringify(body) },
      ),
    verifyKycTin: (body: { tin: string; expectedName?: string }) =>
      request<{ id: string; state: string; vendor: string; reason: string }>("/v1/identity/kyc/verify-tin", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    verifyKycKyb: (body: { registrationNumber: string; businessName?: string; tin?: string; kccaReference?: string }) =>
      request<{ id: string; state: string; vendor: string; reason: string }>("/v1/identity/kyc/verify-kyb", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    startKycDocumentSession: (body: { docType: "national_id" | "driving_permit" | "passport" | "refugee_id"; country?: string }) =>
      request<{ id: string; vendor: string; externalId: string; launchUrl: string | null; sdkConfig?: Record<string, unknown> }>(
        "/v1/identity/kyc/document-session",
        { method: "POST", body: JSON.stringify(body) },
      ),
    getPasskeyOptions: () => request<{ enabled: boolean; rpID: string }>("/v1/identity/keys/options"),
    listPasskeys: () => request<{ keys: { id: string; created_at: number; last_used: number | null }[] }>("/v1/identity/keys/list"),
    startPasskeyRegister: () => request<{ id: string; options: Record<string, unknown> }>("/v1/identity/keys/register", { method: "POST" }),
    savePasskey: (body: { id: string; password: string; response: Record<string, unknown> }) =>
      request<{ ok: boolean }>("/v1/identity/keys/save", { method: "POST", body: JSON.stringify(body) }),
    removePasskey: (id: string) =>
      request<{ ok: boolean }>("/v1/identity/keys/remove", { method: "POST", body: JSON.stringify({ id }) }),
    async getSettings() {
      const res = await request<{ settings: DeliverySettings }>("/v1/settings");
      const available = res.settings.modules?.available;
      rememberModuleAvailability(available);
      if (rawSettings || !available) return res;
      return { settings: applyModuleAvailability(res.settings, available, isPracticeStorageOn() ? "practice" : "live") };
    },
    /** Is the shared practice world on offer, and is it laid down yet? */
    async practiceWorld() {
      return request<{ available: boolean; seeded: boolean }>("/v1/practice/world");
    },
    /** Signs in as the demo persona for this app. The returned token makes every following request run as the sandbox. */
    async startPracticeSession(role: ServerRole) {
      return request<PracticeSessionResult>("/v1/practice/session", { method: "POST", body: JSON.stringify({ role }) });
    },
    async adminPracticeWorld() {
      return request<PracticeWorldStatus>("/v1/admin/practice");
    },
    async adminSeedPractice() {
      return request<PracticeWorldStatus>("/v1/admin/practice/seed", { method: "POST" });
    },
    async adminResetPractice() {
      return request<PracticeWorldStatus>("/v1/admin/practice/reset", { method: "POST" });
    },
    async adminPracticeOrders() {
      return request<{ placed: number }>("/v1/admin/practice/orders", { method: "POST" });
    },
    /** Admin: change Live and/or Practice switches for any modules. */
    async adminUpdateModules(input: ModuleSettingsUpdate & { practiceModeEnabled?: boolean; practiceSharedWorld?: boolean }) {
      return request<{ modules: ModuleSettings; practiceModeEnabled: boolean; practiceSharedWorld: boolean }>("/v1/admin/modules", { method: "PUT", body: JSON.stringify(input) });
    },
    /** Admin: over-the-air updates for the mobile apps (which version phones get, on/off). */
    async adminGetAppUpdates() {
      return request<AppUpdatesSettings>("/v1/admin/app-updates");
    },
    async adminUpdateAppUpdates(input: AppUpdatesUpdate) {
      return request<AppUpdatesSettings>("/v1/admin/app-updates", { method: "PUT", body: JSON.stringify(input) });
    },
    async adminGetModules() {
      return request<{ modules: ModuleSettings; practiceModeEnabled: boolean; practiceSharedWorld: boolean }>("/v1/admin/modules");
    },
    async getPracticeStatus(experience: PracticeRole) {
      return request<{ practice: { experience: PracticeRole; available: boolean; completed: boolean; optedOut: boolean; lastPromptedAt: string | null; shouldPrompt: boolean; reminderDays: number } }>(`/v1/practice/${experience}/status`);
    },
    async markPracticePrompted(experience: PracticeRole) {
      return request<{ ok: true }>(`/v1/practice/${experience}/prompted`, { method: "POST" });
    },
    async completePractice(experience: PracticeRole) {
      return request<{ ok: true }>(`/v1/practice/${experience}/completed`, { method: "POST" });
    },
    async dismissPracticeReminder(experience: PracticeRole) {
      return request<{ ok: true }>(`/v1/practice/${experience}/dismiss`, { method: "POST" });
    },
    async adminUpdateSettings(input: Partial<DeliverySettings>) {
      return request<{ settings: DeliverySettings }>("/v1/admin/settings", {
        method: "PUT",
        body: JSON.stringify(input),
      });
    },
    /** The whole-platform live/sandbox switch — its own endpoint, its own
     * activity log entry, separate from the general settings save. See
     * apps/api/src/settings/routes.ts. */
    async adminSetPlatformEnvironment(environment: PlatformEnvironment) {
      return request<{ platformEnvironment: PlatformEnvironment }>("/v1/admin/platform-environment", {
        method: "PUT",
        body: JSON.stringify({ environment }),
      });
    },

    // Marketplace & Live Commerce Admin Settings
    async adminGetMarketplaceSettings() {
      return request<{ marketplace: MarketplaceSettings }>("/v1/admin/marketplace-settings");
    },
    async adminUpdateMarketplaceSettings(marketplace: Partial<MarketplaceSettings>) {
      return request<{ marketplace: MarketplaceSettings }>("/v1/admin/marketplace-settings", {
        method: "PATCH",
        body: JSON.stringify(marketplace),
      });
    },

    // Guest checkout (admin switches, and the guest-facing endpoints that need no sign-in)
    async adminGetGuestSettings() {
      return request<{ guest: GuestSettings }>("/v1/admin/guest-settings");
    },
    async adminUpdateGuestSettings(guest: Partial<GuestSettings>) {
      return request<{ guest: GuestSettings }>("/v1/admin/guest-settings", { method: "PATCH", body: JSON.stringify(guest) });
    },
    async getGuestConfig() {
      return request<GuestConfig>("/v1/guest/config");
    },
    async guestCheckout(input: GuestCheckoutInput) {
      return request<GuestCheckoutResult>("/v1/guest/checkout", { method: "POST", body: JSON.stringify(input) });
    },
    async guestTrack(code: string) {
      return request<GuestTrack>(`/v1/guest/track/${encodeURIComponent(code)}`);
    },
    async guestCreateAccount(code: string, phone: string, password: string) {
      return request<{ token: string; user: AuthUser }>(`/v1/guest/track/${encodeURIComponent(code)}/account`, { method: "POST", body: JSON.stringify({ phone, password }) });
    },

    // Marketplace Customer Endpoints
    async getMarketplaceStores(
      category?: string,
      lat?: number | null,
      lng?: number | null,
      options?: { department?: string; mallId?: string; limit?: number; offset?: number },
    ) {
      const params = new URLSearchParams();
      if (category) params.set("category", category);
      if (lat != null && !isNaN(lat)) params.set("lat", String(lat));
      if (lng != null && !isNaN(lng)) params.set("lng", String(lng));
      if (options?.department && options.department !== "all") params.set("department", options.department);
      if (options?.mallId) params.set("mallId", options.mallId);
      if (options?.limit != null) params.set("limit", String(options.limit));
      if (options?.offset != null) params.set("offset", String(options.offset));
      const q = params.toString() ? `?${params.toString()}` : "";
      return request<{ stores: any[]; total?: number; hasMore?: boolean; nextOffset?: number | null; demoCatalog?: boolean }>(`/v1/marketplace/stores${q}`);
    },
    async getMarketplaceMalls() {
      return request<{
        malls: Array<{
          id: string;
          slug: string;
          name: string;
          area: string | null;
          city: string;
          address: string | null;
          lat: number | null;
          lng: number | null;
          verificationStatus: string;
          storeCount: number;
        }>;
        groupingOnly: boolean;
      }>("/v1/marketplace/malls");
    },
    async getStoreFollow(id: string) {
      return request<{ following: boolean }>(`/v1/marketplace/stores/${encodeURIComponent(id)}/follow`);
    },
    async setStoreFollow(id: string, following: boolean) {
      return request<{ following: boolean }>(`/v1/marketplace/stores/${encodeURIComponent(id)}/follow`, { method: "PUT", body: JSON.stringify({ following }) });
    },
    async getMarketplaceStore(id: string, lat?: number | null, lng?: number | null) {
      const params = new URLSearchParams();
      if (lat != null && !isNaN(lat)) params.set("lat", String(lat));
      if (lng != null && !isNaN(lng)) params.set("lng", String(lng));
      const q = params.toString() ? `?${params.toString()}` : "";
      return request<{
        store: any;
        details?: StoreDetailsData;
        collections?: StoreCollection[];
        discounts?: StoreDiscount[];
        outlets?: Array<{ id: string; name: string; code: string; address: string | null; lat?: number | null; lng?: number | null; status: string }>;
        channels?: {
          customerAppUrl: string;
          dedicatedStorefrontUrl: string;
          customDomainUrl: string | null;
        };
      }>(`/v1/marketplace/stores/${encodeURIComponent(id)}${q}`);
    },
    async submitStoreB2bInquiry(
      storeIdOrSlug: string,
      input: {
        customer_name: string;
        customer_phone: string;
        customer_company?: string;
        payment_terms?: "immediate" | "net_7" | "net_14" | "net_30";
        notes?: string;
        items: StoreDraftOrderItem[];
      },
    ) {
      return request<{ ok: true; id: string; total: number }>(`/v1/marketplace/stores/${encodeURIComponent(storeIdOrSlug)}/b2b-inquiry`, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async getMarketplaceStoreProducts(id: string) {
      return request<{ products: any[] }>(`/v1/marketplace/stores/${encodeURIComponent(id)}/products`);
    },
    async getMarketplaceProduct(id: string) {
      return request<{ product: any; store?: any }>(`/v1/marketplace/products/${id}`);
    },
    async getProductReviews(id: string) {
      return request<ProductReviewSummary>(`/v1/marketplace/products/${encodeURIComponent(id)}/reviews`);
    },
    async saveProductReview(id: string, input: { orderId: string; rating: number; comment?: string }) {
      return request<{ ok: true }>(`/v1/marketplace/products/${encodeURIComponent(id)}/review`, { method: "PUT", body: JSON.stringify(input) });
    },
    async getProductSaved(id: string) {
      return request<SavedProductState>(`/v1/marketplace/products/${encodeURIComponent(id)}/saved`);
    },
    async setProductSaved(id: string, saved: boolean) {
      return request<SavedProductState>(`/v1/marketplace/products/${encodeURIComponent(id)}/saved`, { method: "PUT", body: JSON.stringify({ saved }) });
    },
    async getSavedProducts() {
      return request<{ available: boolean; products: Array<{ id: string; store_id: string; title: string; price: number; compare_at_price: number | null; image_url: string | null; store_name: string }> }>("/v1/marketplace/saved-products");
    },
    async getMarketplaceLiveChannels() {
      return request<{ liveChannels: any[] }>("/v1/marketplace/live");
    },
    async getMarketplaceSpotlight(category?: string) {
      const q = category ? `?category=${category}` : "";
      return request<{ spotlight: any[] }>(`/v1/marketplace/spotlight${q}`);
    },
    async checkoutMarketplace(input: {
      items: Array<{
        productId: string;
        storeId: string;
        title: string;
        price: number;
        quantity: number;
        variantId?: string;
        variantTitle?: string;
        imageUrl?: string;
      }>;
      paymentRail?: "escrow" | "float";
      paymentMethod?: "momo" | "airtel" | "wallet" | "cod";
      destinationAddress?: string;
      destinationArea?: string;
      destinationLat?: number;
      destinationLng?: number;
      relayLastMile?: "door" | "collect" | "meet";
      relayMeetStageId?: string;
      /** A long trip: by matatu relay (default when offered) or one rider all the way. */
      deliveryMode?: "rider" | "relay";
      promoCode?: string;
      salesChannel?: "customer_app" | "dedicated_storefront";
    }) {
      return request<{ ok: boolean; orders: OrderRow[]; order: OrderRow }>("/v1/marketplace/checkout", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    /** The exact delivery fee for a bag: one rider trip through every store, split by store. */
    async quoteMarketplaceCheckout(input: {
      items: Array<{ productId: string; storeId: string; title: string; price: number; quantity: number; variantId?: string; variantTitle?: string }>;
      destinationLat?: number;
      destinationLng?: number;
      relayLastMile?: "door" | "collect" | "meet";
      relayMeetStageId?: string;
      deliveryMode?: "rider" | "relay";
      promoCode?: string;
      salesChannel?: "customer_app" | "dedicated_storefront";
    }) {
      return request<{
        itemsTotal: number;
        rawItemsTotal?: number;
        discountAmount?: number;
        appliedDiscount?: {
          id: string;
          storeId: string;
          storeName?: string;
          code: string;
          title: string;
          kind: "percent" | "fixed" | "free_delivery" | "bogo";
          discountAmount: number;
          freeDelivery: boolean;
          minOrderAmount?: number;
          expiresAt?: string | null;
          bogoRule?: string;
        } | null;
        appliedDiscounts?: Array<{
          id: string;
          storeId: string;
          storeName?: string;
          code: string;
          title: string;
          kind: "percent" | "fixed" | "free_delivery" | "bogo";
          discountAmount: number;
          freeDelivery: boolean;
          minOrderAmount?: number;
          expiresAt?: string | null;
          bogoRule?: string;
        }>;
        promoPolicy?: {
          stackingMode: "per_store" | "single_basket";
          autoSelectionRule: "highest_value";
          bogoRule: string;
          minimumBasis: string;
        };
        loyaltyCashbackUgx?: number;
        deliveryFee: number;
        total: number;
        /** How this quote delivers; when a relay is offered the customer chooses (relay by default). */
        deliveryMode?: "rider" | "relay";
        /** The delivery fee each way, so both choices show their price. */
        options?: { rider: number; relay: number | null };
        /** "Direct" (one rider all the way) is promised in under this many hours (admin setting). */
        directMaxHours?: number;
        stores: Array<{
          storeId: string;
          storeName: string;
          rawItemsTotal?: number;
          discountAmount?: number;
          itemsTotal: number;
          deliveryFee: number;
          freeDelivery?: boolean;
          inventoryMode?: string;
        }>;
        /** One rider's whole trip along the road; null without a delivery location. */
        trip?: BagTrip | null;
        /** A long trip by matatu relay: the rider collects from every store first. */
        relay?: {
          routeName: string; direction?: string; routeCode?: string; dropMode: "stage" | "station"; station: string | null; lastMile: "door" | "collect" | "pending";
          doorTotal: number; collectTotal: number | null; choiceAtOrder: boolean;
          meetStages?: Array<{ id: string; name: string; distanceKm: number; isStation: boolean }>;
          meetStage?: string | null;
          legs: Array<{ leg: number; kind: "boda" | "matatu"; fromName: string; toName: string; distanceKm?: number; fee: number }>;
        } | null;
      }>("/v1/marketplace/checkout/quote", { method: "POST", body: JSON.stringify(input) });
    },

    // Pharmacy & Prescription Endpoints
    /** The pharmacy the signed-in user works for (403 `not_a_pharmacist` when none). */
    async pharmacyMe() {
      return request<{
        pharmacist: { id: string; name: string; role: string };
        pharmacy: { id: string; name: string; address: string; phone: string; licenceNumber: string };
        pharmacies: { id: string; name: string }[];
      }>("/v1/pharmacy/me");
    },
    async getPharmacies() {
      return request<{ pharmacies: { id: string; name: string; address: string | null; phone: string | null }[] }>("/v1/pharmacy/pharmacies");
    },
    /** Uploads a photo of the doctor's slip to private storage; pass the returned key to submitPrescription. */
    async uploadPrescriptionPhoto(file: Blob) {
      const form = new FormData();
      form.append("file", file, "prescription.jpg");
      const res = await f(`${root}/v1/pharmacy/uploads`, { method: "POST", headers: authHeaders(), body: form });
      return json<{ key: string }>(res);
    },
    /** Uploads a lesson's video or audio. The file is sent as the request body so it streams straight to storage. */
    async studioUploadLessonMedia(lessonId: string, file: Blob) {
      const res = await f(`${root}/v1/education/studio/lessons/${encodeURIComponent(lessonId)}/media`, {
        method: "PUT",
        headers: { ...authHeaders(), "Content-Type": file.type || "application/octet-stream" },
        body: file,
      });
      return json<{ ok: true; media: { contentType: string; sizeBytes: number } }>(res);
    },
    /** Where the picture for a school, course, lesson or stream is served. Public; illustrated by subject unless the educator set a cover. */
    learnArtUrl(kind: "school" | "course" | "lesson" | "stream", id: string) {
      return `${root}/v1/education/art/${kind}/${encodeURIComponent(id)}?v=learn-art-1`;
    },
    /** Sets the cover picture of a course or school (JPEG, PNG or WebP). */
    async studioSetCover(kind: "course" | "school", id: string, file: Blob) {
      const res = await f(`${root}/v1/education/studio/${kind}s/${encodeURIComponent(id)}/cover`, {
        method: "PUT",
        headers: { ...authHeaders(), "Content-Type": file.type || "application/octet-stream" },
        body: file,
      });
      return json<{ ok: true }>(res);
    },
    /** Removes an uploaded cover, so the drawn picture shows again. */
    async studioRemoveCover(kind: "course" | "school", id: string) {
      const res = await f(`${root}/v1/education/studio/${kind}s/${encodeURIComponent(id)}/cover`, { method: "DELETE", headers: authHeaders() });
      return json<{ ok: true }>(res);
    },
    async submitPrescription(input: {
      pharmacyId: string;
      prescriptionImageKey: string;
      patientNotes?: string;
      patientAge?: number;
      patientGender?: "female" | "male" | "other";
      deliveryAddress?: string;
    }) {
      return request<{ ok: boolean; prescription: PharmacyPrescription }>("/v1/pharmacy/prescriptions", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async getCustomerPrescriptions() {
      return request<{ prescriptions: PharmacyPrescription[] }>("/v1/pharmacy/prescriptions");
    },
    async cancelPrescription(id: string) {
      return request<{ ok: boolean }>(`/v1/pharmacy/prescriptions/${encodeURIComponent(id)}/cancel`, { method: "POST", body: JSON.stringify({}) });
    },
    /** The slip photo as a Blob. It needs the sign-in header, so it can't be a plain <img src>. */
    async prescriptionImageBlob(id: string): Promise<Blob> {
      const res = await f(`${root}/v1/pharmacy/prescriptions/${encodeURIComponent(id)}/image`, { headers: authHeaders() });
      if (!res.ok) throw new Error(`API ${res.status}: failed to load the prescription photo`);
      return res.blob();
    },
    async getPharmacistPrescriptions(status?: string) {
      const q = status ? `?status=${encodeURIComponent(status)}` : "";
      return request<{ prescriptions: PharmacyPrescription[] }>(`/v1/pharmacy/pharmacist/prescriptions${q}`);
    },
    async updatePrescriptionReview(id: string, input: {
      status: "priced_ready" | "declined" | "dispensed";
      pharmacistNotes?: string;
      dosageInstructions?: string;
      quotedItems?: PharmacyQuoteItem[];
    }) {
      return request<{ ok: boolean; prescription: PharmacyPrescription }>(`/v1/pharmacy/pharmacist/prescriptions/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      });
    },

    // Merchant Pro Store Endpoints
    async getMerchantProStore() {
      return request<{ store: any; settings?: MarketplaceSettings; canCreate?: boolean; trialDays?: number; pricing?: any }>("/v1/merchants/me/store");
    },
    async createMerchantProStore(input: {
      name: string;
      category: "groceries" | "stores";
      sub_category?: string;
      description?: string;
      announcement?: string;
      phone?: string;
      whatsapp_number?: string;
      address?: string;
      min_order_amount?: number;
    }) {
      return request<{ store: any; trialActive: boolean }>("/v1/merchants/me/store", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async verifyMerchantStoreDomain() {
      return request<{
        verified: boolean;
        domain: string;
        record: { type: "TXT"; name: string; value: string };
        message: string;
      }>("/v1/merchants/me/store/domain/verify", { method: "POST", body: JSON.stringify({}) });
    },
    async updateMerchantProStore(input: any) {
      return request<{ store: any }>("/v1/merchants/me/store", {
        method: "PUT",
        body: JSON.stringify(input),
      });
    },
    async getMerchantProProducts() {
      return request<{ products: any[]; variationSettings?: import("./product-variations.js").ProductVariationSettings }>("/v1/merchants/me/products");
    },
    async updateMerchantProductVariations(productId: string, input: unknown) {
      return request<{ ok: boolean }>(`/v1/merchants/me/products/${encodeURIComponent(productId)}/variations`, {
        method: "PUT",
        body: JSON.stringify(input),
      });
    },
    async createMerchantProProduct(input: any) {
      return request<{ ok: boolean; productId: string }>("/v1/merchants/me/products", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async triggerMerchantProStarterPack() {
      return request<{ ok: boolean; addedCount: number }>("/v1/merchants/me/products/starter-pack", {
        method: "POST",
      });
    },
    async startMerchantProLive(input?: { title?: string; streamUrl?: string; isRestream?: boolean }) {
      return request<{ ok: boolean; sessionId: string }>("/v1/merchants/me/store/live/start", {
        method: "POST",
        body: JSON.stringify(input || {}),
      });
    },
    async endMerchantProLive() {
      return request<{ ok: boolean }>("/v1/merchants/me/store/live/end", {
        method: "POST",
      });
    },
    /** Going live from the merchant's phone camera, on the same pipeline creators use (see channels-client live*). */
    async storeCameraLive() {
      return request<{ available: boolean; reason: string | null; message: string | null; live: LiveHostView | null; productIds: string[] }>("/v1/merchants/me/store/live/camera");
    },
    async storeCameraStart(input: { title?: string; productIds?: string[] }) {
      return request<{ live: LiveHostView; productIds: string[] }>("/v1/merchants/me/store/live/camera/start", { method: "POST", body: JSON.stringify(input) });
    },
    async storeCameraGo(id: string, productIds: string[]) {
      return request<{ live: LiveHostView; productIds: string[] }>(`/v1/merchants/me/store/live/camera/${encodeURIComponent(id)}/go`, { method: "POST", body: JSON.stringify({ productIds }) });
    },
    async storeCameraItems(id: string, productIds: string[]) {
      return request<{ productIds: string[] }>(`/v1/merchants/me/store/live/camera/${encodeURIComponent(id)}/items`, { method: "PUT", body: JSON.stringify({ productIds }) });
    },
    async storeCameraEnd(id: string) {
      return request<{ status: "ended"; seconds: number; peakViewers: number; comments: number }>(`/v1/merchants/me/store/live/camera/${encodeURIComponent(id)}/end`, { method: "POST" });
    },
    /** Public: the items a store is selling on a live stream (by stream or post id). */
    async liveStoreItems(ref: string) {
      return request<LiveStoreItems>(`/v1/marketplace/live/${encodeURIComponent(ref)}/items`);
    },
    async upgradeMerchantStoreTier(input: { tier: "pro_store" | "pro_live" | "elite"; billingCycle?: "monthly" | "yearly" }) {
      return request<{ ok: boolean; tier: string; expiresAt: string; amountPaid: number; store: any }>("/v1/merchants/me/store/tier", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async getMerchantCollections() {
      return request<{ collections: StoreCollection[] }>("/v1/merchants/me/collections");
    },
    async createMerchantCollection(input: {
      title: string;
      description?: string;
      kind?: "manual" | "smart";
      rule_field?: "category" | "price_lte" | "price_gte" | "badge" | "in_stock" | null;
      rule_value?: string | null;
      pinned?: boolean;
    }) {
      return request<{ ok: boolean; id: string }>("/v1/merchants/me/collections", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async deleteMerchantCollection(id: string) {
      return request<{ ok: boolean }>(`/v1/merchants/me/collections/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
    },
    async getMerchantDiscounts() {
      return request<{ discounts: StoreDiscount[] }>("/v1/merchants/me/discounts");
    },
    async createMerchantDiscount(input: {
      code: string;
      title: string;
      kind: "percent" | "fixed" | "free_delivery" | "bogo";
      value?: number;
      min_order_amount?: number;
      max_uses?: number | null;
      is_automatic?: boolean;
      is_public?: boolean;
      expires_at?: string | null;
    }) {
      return request<{ ok: boolean; id: string }>("/v1/merchants/me/discounts", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async deleteMerchantDiscount(id: string) {
      return request<{ ok: boolean }>(`/v1/merchants/me/discounts/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
    },
    async getMerchantOutletInventory() {
      return request<{ outlets: Array<{ id: string; name: string; code: string; address: string | null; status: string }>; inventory: StoreOutletInventoryRow[] }>("/v1/merchants/me/outlet-inventory");
    },
    async updateMerchantOutletInventory(input: {
      productId: string;
      outletId: string;
      quantity: number;
      lowStockThreshold?: number;
    }) {
      return request<{ ok: boolean; totalQuantity: number }>("/v1/merchants/me/outlet-inventory", {
        method: "PUT",
        body: JSON.stringify(input),
      });
    },
    async getMerchantDraftOrders() {
      return request<{ draftOrders: StoreDraftOrder[] }>("/v1/merchants/me/draft-orders");
    },
    async createMerchantDraftOrder(input: {
      customer_name: string;
      customer_phone?: string;
      customer_company?: string;
      items: StoreDraftOrderItem[];
      discount_amount?: number;
      payment_terms?: "immediate" | "net_7" | "net_14" | "net_30";
      notes?: string;
    }) {
      return request<{ ok: boolean; id: string; total: number }>("/v1/merchants/me/draft-orders", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async getMerchantEliteAnalytics() {
      return request<{ analytics: StoreEliteAnalytics }>("/v1/merchants/me/elite-analytics");
    },
    async getMerchantPosSales() {
      return request<{ sales: StorePosSale[] }>("/v1/merchants/me/pos-sales");
    },
    async createMerchantPosSale(input: {
      requestId?: string;
      outlet_id?: string | null;
      customer_phone?: string;
      customer_name?: string;
      items: StorePosSaleItem[];
      discount_amount?: number;
      redeem_loyalty_ugx?: number;
      payment_method: "peebee_code" | "momo" | "cash";
    }) {
      return request<{
        ok: boolean;
        saleId: string;
        receiptCode: string;
        total: number;
        loyaltyRedeemedUgx: number;
        loyaltyEarnedUgx: number;
        loyaltyBalanceAfterUgx: number;
      }>("/v1/merchants/me/pos-sales", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async getMerchantStockTransfers() {
      return request<{ transfers: StoreStockTransfer[] }>("/v1/merchants/me/stock-transfers");
    },
    async createMerchantStockTransfer(input: {
      requestId?: string;
      productId: string;
      fromOutletId: string;
      toOutletId: string;
      quantity: number;
      note?: string;
    }) {
      return request<{
        ok: boolean;
        transferId: string;
        fromQuantityAfter: number;
        toQuantityAfter: number;
      }>("/v1/merchants/me/stock-transfers", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async getMerchantCrmCustomers(pagination?: { offset: number; limit: number }) {
      return request<{
        customers: StoreCustomerLoyalty[];
        pagination?: { offset: number; limit: number; hasMore: boolean };
        summary: {
          totalCustomers: number;
          vipCount: number;
          repeatCount: number;
          b2bCount: number;
          totalLoyaltyBalanceUgx: number;
        };
      }>(pagination ? `/v1/merchants/me/crm-customers?offset=${pagination.offset}&limit=${pagination.limit}` : "/v1/merchants/me/crm-customers");
    },
    async getMerchantSuppliers() {
      return request<{ suppliers: StoreSupplier[] }>("/v1/merchants/me/suppliers");
    },
    async createMerchantSupplier(input: {
      name: string;
      contact_person?: string;
      phone?: string;
      email?: string;
      address?: string;
    }) {
      return request<{ ok: boolean; id: string }>("/v1/merchants/me/suppliers", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async getMerchantPurchaseOrders() {
      return request<{ purchaseOrders: StorePurchaseOrder[] }>("/v1/merchants/me/purchase-orders");
    },
    async createMerchantPurchaseOrder(input: {
      supplier_id?: string | null;
      outlet_id?: string | null;
      items: StorePurchaseOrderItem[];
      notes?: string;
    }) {
      return request<{ ok: boolean; id: string; poNumber: string; totalCost: number }>("/v1/merchants/me/purchase-orders", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async receiveMerchantPurchaseOrder(id: string, outlet_id?: string | null, receivedItems?: Array<{productId: string; quantity: number}>) {
      return request<{ ok: boolean; poId: string; status: "received"; itemsReceivedCount: number }>(
        `/v1/merchants/me/purchase-orders/${encodeURIComponent(id)}/receive`,
        {
          method: "POST",
          body: JSON.stringify({ outlet_id, receivedItems }),
        }
      );
    },
    async getMerchantBundles() {
      return request<{ bundles: StoreBundle[] }>("/v1/merchants/me/bundles");
    },
    async createMerchantBundle(input: {
      title: string;
      description?: string;
      price: number;
      compare_at_price?: number;
      items: StoreBundleItem[];
    }) {
      return request<{ ok: boolean; id: string }>("/v1/merchants/me/bundles", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async deleteMerchantBundle(id: string) {
      return request<{ ok: boolean }>(`/v1/merchants/me/bundles/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
    },
    async getMerchantWinbackCampaigns() {
      return request<{
        campaigns: StoreWinbackCampaign[];
        inactiveCustomers: StoreCustomerLoyalty[];
      }>("/v1/merchants/me/winback-campaigns");
    },
    async sendMerchantWinbackCampaign(input: {
      customer_phone: string;
      customer_name?: string;
      discount_code?: string;
      channel?: "whatsapp" | "sms" | "push";
      message: string;
    }) {
      return request<{ ok: boolean; campaignId: string; whatsappUrl: string }>("/v1/merchants/me/winback-campaigns", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async getMerchantStorefrontSections() {
      return request<{ sections: StorefrontSection[] }>("/v1/merchants/me/storefront-sections");
    },
    async updateMerchantStorefrontSections(sections: StorefrontSection[]) {
      return request<{ ok: boolean; sections: StorefrontSection[] }>("/v1/merchants/me/storefront-sections", {
        method: "PUT",
        body: JSON.stringify({ sections }),
      });
    },
    async getMerchantSmsLogs() {
      return request<{ logs: StoreSmsLog[] }>("/v1/merchants/me/sms-logs");
    },
    async sendMerchantSms(input: {
      recipient_phone: string;
      recipient_name?: string;
      message_type: "pos_receipt" | "order_confirmation" | "dispatch_alert" | "abandoned_cart";
      body: string;
    }) {
      return request<{ ok: boolean; logId: string; status: "delivered" | "simulated" | "failed"; costUgx: number; whatsappShareUrl?: string }>("/v1/merchants/me/send-sms", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    // Tier 3: Dynamic Digital Products Management
    async getMerchantDigitalProducts() {
      return request<{ products: StoreDigitalProduct[] }>("/v1/merchants/me/digital-products");
    },
    async createMerchantDigitalProduct(input: Partial<StoreDigitalProduct>) {
      return request<{ ok: boolean; product: StoreDigitalProduct }>("/v1/merchants/me/digital-products", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async deleteMerchantDigitalProduct(id: string) {
      return request<{ ok: boolean }>(`/v1/merchants/me/digital-products/${id}`, {
        method: "DELETE",
      });
    },
    async getMerchantDigitalFulfillments() {
      return request<{ fulfillments: StoreDigitalFulfillment[] }>("/v1/merchants/me/digital-fulfillments");
    },
    async revokeMerchantDigitalFulfillment(id: string) {
      return request<{ ok: boolean }>(`/v1/merchants/me/digital-fulfillments/${id}/revoke`, {
        method: "POST",
      });
    },
    async refundMerchantDigitalFulfillment(id: string) {
      return request<{ ok: boolean }>(`/v1/merchants/me/digital-fulfillments/${id}/refund`, { method: "POST", body: JSON.stringify({}) });
    },
    async resendMerchantDigitalFulfillment(id: string) {
      return request<{ ok: boolean; sms: string; error?: string }>(`/v1/merchants/me/digital-fulfillments/${id}/resend`, { method: "POST", body: JSON.stringify({}) });
    },
    async fulfillMerchantDigitalLicense(id: string, licenseKey: string) {
      return request<{ ok: boolean }>(`/v1/merchants/me/digital-fulfillments/${id}/license`, { method: "POST", body: JSON.stringify({ license_key: licenseKey }) });
    },
    /** Sends the file itself (streamed) to the product's private storage. */
    async uploadMerchantDigitalFile(productId: string, file: File) {
      const res = await f(`${root}/v1/merchants/me/digital-products/${encodeURIComponent(productId)}/file`, {
        method: "PUT",
        headers: { ...authHeaders(), "content-type": file.type || "application/octet-stream", "x-file-name": encodeURIComponent(file.name) },
        body: file,
      });
      return json<{ ok: boolean; file: { name: string; sizeBytes: number; contentType: string } }>(res);
    },
    /** A shopper buys a digital product or course from their wallet. */
    async buyDigitalProduct(productId: string) {
      return request<{
        ok: boolean; fulfillmentId: string; accessUrl: string; token: string; licenseKey: string | null;
        expiresAt: string | null; maxDownloads: number; pricePaidUgx: number; sms: { status: string } | null; needsManualFulfilment: boolean;
      }>(`/v1/marketplace/digital/${encodeURIComponent(productId)}/buy`, { method: "POST", body: JSON.stringify({}) });
    },
    async getMyDigitalPurchases() {
      return request<{ purchases: Array<{ id: string; status: string; title: string; kind: string; store_name: string; download_count: number; max_downloads: number; expires_at: string | null; price_paid_ugx: number; created_at: string }> }>("/v1/me/digital-purchases");
    },
    async newDigitalPurchaseLink(id: string) {
      return request<{ ok: boolean; accessUrl: string }>(`/v1/me/digital-purchases/${encodeURIComponent(id)}/link`, { method: "POST", body: JSON.stringify({}) });
    },

    // Tier 3: Robust LMS & Course Management (synced with Peebee Learn)
    async getMerchantLmsCourses() {
      return request<{ courses: StoreLmsCourse[] }>("/v1/merchants/me/lms/courses");
    },
    async createMerchantLmsCourse(input: Partial<StoreLmsCourse>) {
      return request<{ ok: boolean; course: StoreLmsCourse }>("/v1/merchants/me/lms/courses", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async syncMerchantLmsFromLearn() {
      return request<{ ok: boolean; importedCount: number }>("/v1/merchants/me/lms/sync-from-learn", {
        method: "POST",
      });
    },
    async listMerchantCourseInLearn(courseId: string, listed: boolean) {
      return request<{ ok: boolean; listed: boolean }>(`/v1/merchants/me/lms/courses/${encodeURIComponent(courseId)}/${listed ? "publish-to-learn" : "unlist-from-learn"}`, { method: "POST", body: JSON.stringify({}) });
    },
    async issueMerchantCertificate(enrollmentId: string) {
      return request<{ ok: boolean }>(`/v1/merchants/me/lms/enrollments/${encodeURIComponent(enrollmentId)}/certificate`, { method: "POST", body: JSON.stringify({}) });
    },
    async getMerchantLmsEnrollments() {
      return request<{ enrollments: StoreLmsEnrollment[] }>("/v1/merchants/me/lms/enrollments");
    },
    async enrollMerchantLmsStudent(input: {
      courseId: string;
      studentName: string;
      studentPhone: string;
      studentEmail?: string;
      sendSmsNotice?: boolean;
    }) {
      return request<{ ok: boolean; enrollment: StoreLmsEnrollment; learnPortalUrl: string; accountCreated?: boolean; notice?: { channel: string; status: string; error?: string } | null }>("/v1/merchants/me/lms/enrollments", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async getStoreDigitalProducts(storeId: string) {
      return request<{ digitalProducts: StoreDigitalProduct[]; courses: StoreLmsCourse[] }>(`/v1/marketplace/stores/${storeId}/digital-products`);
    },
    async getDigitalFulfillment(accessToken: string) {
      return request<{ ok: boolean; fulfillment: StoreDigitalFulfillment; downloadUrl?: string }>(`/v1/marketplace/digital-fulfillments/${accessToken}`);
    },

    // Peebee Car — customer
    /** Rejects (403/503) while Car is off or not set up; callers treat that as "no cars". */
    async getCarConfig() {
      return request<CarConfig>("/v1/car/config");
    },
    async getCarServiceOptions(route: { pickupLat: number; pickupLng: number; destinationLat: number; destinationLng: number; scheduledFor?: string }) {
      const params = new URLSearchParams(Object.entries(route).filter(([, value]) => value != null).map(([key, value]) => [key, String(value)]));
      return request<{ distanceKm: number; scheduledFor?: string | null; options: Array<{ size: "normal" | "large"; tier: "convenient" | "comfort"; fare: number; roundedFrom?: number | null; scheduledAdjustment?: number; nearby: number }> }>(`/v1/car/service-options?${params}`);
    },
    /** Fare for a category (Luxury: pass `hireHours` for hire by the hour). */
    async quoteCarCategory(input: { categoryId: string; hireHours?: number; pickupLat: number; pickupLng: number; destinationLat: number; destinationLng: number }) {
      return request<{ fare: number; roundedFrom?: number | null; distanceKm: number }>("/v1/car/quote", { method: "POST", body: JSON.stringify(input) });
    },
    /** How many cars of one category are online and free near a point. */
    async getCarCategoryNearby(categoryId: string, lat: number, lng: number) {
      const params = new URLSearchParams({ categoryId, lat: String(lat), lng: String(lng) });
      return request<{ nearby: number }>(`/v1/car/category-nearby?${params}`);
    },
    async bookCar(input: CarBookingInput & { scheduledFor?: string }) {
      return request<{ order: OrderRow }>("/v1/car/bookings", { method: "POST", body: JSON.stringify(input) });
    },
    async createMoveQuote(input: {
      categoryId: string;
      pickupArea?: string;
      pickupAddress?: string;
      pickupLat: number;
      pickupLng: number;
      destinationArea?: string;
      destinationAddress?: string;
      destinationLat: number;
      destinationLng: number;
      manifest: MoveManifestInput;
      helpersRequested?: number;
      scheduledFor?: string;
    }) {
      return request<MoveQuoteResponse>("/v1/car/move/quotes", { method: "POST", body: JSON.stringify(input) });
    },
    async bookMoveFromQuote(input: { quoteId: string; requestId: string; senderName?: string; senderPhone?: string; recipientName?: string; recipientPhone?: string }) {
      return request<{ order: OrderRow; move: Record<string, unknown>; resumed?: boolean }>("/v1/car/move/bookings", { method: "POST", body: JSON.stringify(input) });
    },
    async getMoveBooking(orderId: string) {
      return request<{ role: string; move: Record<string, unknown>; manifest: MoveManifestInput; orderStage: string; revisions: Array<Record<string, unknown>>; evidence: Array<Record<string, unknown>>; claims: Array<Record<string, unknown>>; events: Array<Record<string, unknown>> }>(`/v1/car/move/bookings/${orderId}`);
    },
    async moveArriveCollection(orderId: string) {
      return request<{ ok: true; freightStage: string }>(`/v1/car/move/bookings/${orderId}/arrive-collection`, { method: "POST" });
    },
    async moveConfirmManifest(orderId: string) {
      return request<{ ok: true; bothAgreed: boolean; freightStage: string }>(`/v1/car/move/bookings/${orderId}/manifest-confirm`, { method: "POST" });
    },
    async moveConfirmLoading(orderId: string, input?: { loadingCode?: string; conditionNote?: string }) {
      return request<{ ok: true; custodyActive: boolean; freightStage: string }>(`/v1/car/move/bookings/${orderId}/loading-confirm`, { method: "POST", body: JSON.stringify(input ?? {}) });
    },
    async moveTransit(orderId: string, action: "depart" | "arrive_destination") {
      return request<{ ok: true; freightStage: string }>(`/v1/car/move/bookings/${orderId}/transit`, { method: "POST", body: JSON.stringify({ action }) });
    },
    async moveConfirmUnloading(orderId: string, input: { condition: "good" | "partial" | "damaged" | "refused"; conditionNote?: string; unloadingCode?: string }) {
      return request<{ ok: true; bothConfirmed?: boolean; custodyActive: boolean; freightStage: string; claimId?: string }>(`/v1/car/move/bookings/${orderId}/unloading-confirm`, { method: "POST", body: JSON.stringify(input) });
    },
    async moveProposeRevision(orderId: string, input: { reason: "extra_distance" | "stairs_access" | "extra_labor" | "waiting_time" | "load_change" | "extra_stop"; details: string; deltaAmount: number }) {
      return request<{ id: string; status: string }>(`/v1/car/move/bookings/${orderId}/revisions`, { method: "POST", body: JSON.stringify(input) });
    },
    async moveDecideRevision(orderId: string, revId: string, approve: boolean) {
      return request<{ ok: true; status: string }>(`/v1/car/move/bookings/${orderId}/revisions/${revId}/decide`, { method: "POST", body: JSON.stringify({ approve }) });
    },
    async moveReportClaim(orderId: string, input: { kind: string; description: string; affectedItems?: string[]; claimedAmount?: number }) {
      return request<{ id: string; status: string }>(`/v1/car/move/bookings/${orderId}/claims`, { method: "POST", body: JSON.stringify(input) });
    },
    async moveRecovery(orderId: string, input: { action: "confirm_return_to_sender" | "release_for_rematch"; loadingCode?: string; note: string }) {
      return request<{ ok: true; freightStage: string }>(`/v1/car/move/bookings/${orderId}/recovery`, { method: "POST", body: JSON.stringify(input) });
    },
    async adminVerifyVehicleFreight(vehicleId: string, input: { verifiedPayloadKg: number; cargoLengthCm?: number | null; cargoWidthCm?: number | null; cargoHeightCm?: number | null; availableHelpers?: number; notes?: string }) {
      return request<{ ok: true }>(`/v1/admin/car/vehicles/${vehicleId}/verify-freight`, { method: "POST", body: JSON.stringify(input) });
    },
    async adminMoveQueue() {
      return request<{ environment: string; bookings: AdminMoveQueueItem[]; activeCustodyCount: number; openClaimsCount: number }>("/v1/admin/car/move/queue");
    },
    async adminReviewMoveRestricted(orderId: string, status: "approved" | "rejected", note: string) {
      return request<{ ok: true }>(`/v1/admin/car/move/bookings/${orderId}/review-restricted`, { method: "POST", body: JSON.stringify({ status, note }) });
    },
    async adminMoveClaims() {
      return request<{ environment: string; claims: AdminMoveClaim[] }>("/v1/admin/car/move/claims");
    },
    async adminReviewMoveClaim(claimId: string, input: { decision: "approve_for_finance" | "reject"; recommendedPayoutAmount?: number; resolutionNote: string }) {
      return request<{ ok: true; status: string }>(`/v1/admin/car/move/claims/${claimId}/review`, { method: "POST", body: JSON.stringify(input) });
    },
    async adminFinanceApproveMoveClaim(claimId: string, input?: { payoutAmount?: number; note?: string }) {
      return request<{ ok: true; status: string; payoutAmount: number }>(`/v1/admin/car/move/claims/${claimId}/finance-approve`, { method: "POST", body: JSON.stringify(input ?? {}) });
    },
    async quoteVipBooking(input: CarBookingInput & { scheduledFor?: string }) {
      return request<VipBookingQuote>("/v1/car/vip/quote", { method: "POST", body: JSON.stringify(input) });
    },
    async vipBookings() {
      return request<{ bookings: Array<{ order_id: string; stage: string; trip_amount: number; hire_amount: number; extras_amount: number }> }>("/v1/car/vip/bookings");
    },
    async vipFleet(vehicleId: string) {
      return request<{ profile: VipFleetProfile | null; blackouts: Array<{ id: string; starts_at: string; ends_at: string; reason: string }>;
        reservations: Array<{ order_id: string; reserve_from: string; reserve_until: string; stage: string }> }>(`/v1/car/vip/fleet/${encodeURIComponent(vehicleId)}`);
    },
    async updateVipInventory(vehicleId: string, input: VipInventory) {
      return request<{ ok: true }>(`/v1/car/vip/fleet/${encodeURIComponent(vehicleId)}`, { method: "PUT", body: JSON.stringify(input) });
    },
    async addVipBlackout(vehicleId: string, input: { startsAt: string; endsAt: string; reason: string }) {
      return request<{ ok: true }>(`/v1/car/vip/fleet/${encodeURIComponent(vehicleId)}/blackouts`, { method: "POST", body: JSON.stringify(input) });
    },
    async adminVipOperations() {
      return request<{ ready: boolean; inventory: Array<VipFleetProfile & { plate: string; make: string | null; model: string | null; category: string }>;
        bookings: Array<{ id: string; stage: string; starts_at: string; ends_at: string; trip_amount: number; hire_amount: number; extras_amount: number;
          accepted_at: string | null; reserve_until: string | null; category: string; plate: string | null; service_started_at: string | null; service_confirmed_at: string | null;
          adjustment_id: string | null; adjustment_kind: string | null; adjustment_amount: number | null }> }>("/v1/admin/car/vip");
    },
    async adminVerifyVipInventory(vehicleId: string, input: { revision: string; expiresAt: string; evidence: string }) {
      return request<{ ok: true }>(`/v1/admin/car/vip/${encodeURIComponent(vehicleId)}/verify`, { method: "POST", body: JSON.stringify(input) });
    },
    async proposeVipAdjustment(orderId: string, input: { kind: "extension" | "break" | "early_end" | "dispute"; hours?: number; minutes?: number; reason: string }) {
      return request<{ adjustmentId: string }>(`/v1/orders/${encodeURIComponent(orderId)}/vip-adjustments/propose`, { method: "POST", body: JSON.stringify(input) });
    },
    async decideVipAdjustment(orderId: string, id: string, input: { approve: boolean; amount: number }) {
      return request<{ status: string }>(`/v1/orders/${encodeURIComponent(orderId)}/vip-adjustments/${encodeURIComponent(id)}/decision`, { method: "POST", body: JSON.stringify(input) });
    },
    async reviewVipAdjustment(id: string, input: { approve: boolean; reason: string }) {
      return request<{ status: string }>(`/v1/admin/car/vip-adjustments/${encodeURIComponent(id)}/review`, { method: "POST", body: JSON.stringify(input) });
    },

    // Peebee Car — partners (owners and drivers)
    async carMe() {
      return request<CarMe>("/v1/car/me");
    },
    async carApply(as: "owner" | "driver", licenceExpiry?: string, needsVehicle?: boolean) {
      return request<{ ok: true }>("/v1/car/partner/apply", { method: "POST", body: JSON.stringify({ as, licenceExpiry, needsVehicle }) });
    },
    /** Uploads a photo of the national ID or driving licence (compress it first). */
    async carUploadDocument(kind: "national_id" | "licence", file: Blob) {
      const form = new FormData();
      form.append("kind", kind);
      form.append("file", file, "document.jpg");
      const res = await f(`${root}/v1/car/partner/documents`, { method: "POST", headers: authHeaders(), body: form });
      return json<{ id: string }>(res);
    },
    /** A partner's document as a Blob (their own, or any for staff). */
    async carDocumentBlob(userId: string, kind: "national_id" | "licence"): Promise<Blob> {
      const res = await f(`${root}/v1/car/partner/documents/${userId}/${kind}`, { headers: authHeaders() });
      if (!res.ok) throw new Error(`API ${res.status}: failed to load document`);
      return res.blob();
    },
    async carDriveVehicle(vehicleId: string) {
      return request<{ ok: true }>(`/v1/car/vehicles/${vehicleId}/drive`, { method: "POST" });
    },
    async carReleaseVehicle(vehicleId: string) {
      return request<{ ok: true }>(`/v1/car/vehicles/${vehicleId}/release`, { method: "POST" });
    },
    async carAddVehicle(input: { categoryId: string; plate: string; make?: string; model?: string; year?: number; colour?: string; modelCatalogId?: string; serviceClass?: "convenient" | "comfort"; acceptsConvenient?: boolean; conditionGrade?: "excellent" | "good" | "fair"; seatCapacity?: number; lastServiceDate: string; features?: string[] }) {
      return request<{ id: string }>("/v1/car/vehicles", { method: "POST", body: JSON.stringify(input) });
    },
    async carUpdateRideService(vehicleId: string, serviceClass: "convenient" | "comfort", acceptsConvenient: boolean) {
      return request<{ ok: true }>(`/v1/car/vehicles/${vehicleId}/ride-service`, { method: "PATCH", body: JSON.stringify({ serviceClass, acceptsConvenient }) });
    },
    async carOwnerRides() {
      return request<CarOwnerRides>("/v1/car/owner/rides");
    },
    async carDriverOnline(online: boolean, position?: { lat: number; lng: number }, vehicleId?: string) {
      return request<{ ok: true; online: boolean }>("/v1/car/driver/online", { method: "POST", body: JSON.stringify({ online, vehicleId, ...position }) });
    },
    async carDriverLocation(lat: number, lng: number) {
      return request<{ ok: true }>("/v1/car/driver/location", { method: "POST", body: JSON.stringify({ lat, lng }) });
    },
    async carDriverJobs() {
      return request<{ jobs: CarDriverJob[] }>("/v1/car/driver/jobs");
    },
    async carDriverApply(orderId: string, bidAmount?: number) {
      return request<{ ok: true }>(`/v1/car/orders/${orderId}/apply`, { method: "POST", body: JSON.stringify({ bidAmount }) });
    },
    async carDriverClaim(orderId: string) {
      return request<{ ok: true; orderId: string }>(`/v1/car/orders/${orderId}/claim`, { method: "POST" });
    },
    async carBookingInfo(orderId: string) {
      return request<{ car: true; scheduledFor: string | null; pickupWatch?: { status: "unassigned" | "awaiting_watch" | "no_signal" | "overdue" | "late_risk" | "within_grace" | "provisional" | "arrival_recorded"; checkedAt: string; missed: boolean; etaMinutes: number | null }; categoryName?: string; vehicleKind?: string | null; cargoDescription?: string | null; move?: { freight_stage?: string; declared_weight_kg?: number | null; package_count?: number | null; helpers_requested?: number; helpers_accepted?: number; transport_fare?: number; helper_fare?: number; access_fare?: number; revised_extras_fare?: number; total_agreed_fare?: number; custody_active?: number; loading_code?: string | null; unloading_code?: string | null; restricted_review_required?: number; restricted_review_status?: string; } | null; hireHours?: number; hire?: ChauffeurHire | null; eventNote?: string | null; serviceGroup?: "standard" | "luxury" | "ambulance"; plate?: string; vehicleName?: string; ownerName?: string; driverName?: string;
        vip?: { reserved: boolean; plannedEndAt: string; requirements: VipRequirements; extras: VipPricedExtra[]; photoIds: string[]; vehicleId: string | null; tripAmount: number; hireAmount: number } }>(`/v1/car/bookings/${orderId}/info`);
    },
    async carRematch(orderId: string) {
      return request<{ ok: true }>(`/v1/car/bookings/${orderId}/rematch`, { method: "POST" });
    },
    async carpoolSearch(q: { nearLat: number; nearLng: number; nearLabel?: string; date?: string } | { fromLat: number; fromLng: number; toLat: number; toLng: number; date?: string }) {
      const params = new URLSearchParams("nearLat" in q
        ? { nearLat: String(q.nearLat), nearLng: String(q.nearLng), ...(q.nearLabel ? { nearLabel: q.nearLabel } : {}), ...(q.date ? { date: q.date } : {}) }
        : { fromLat: String(q.fromLat), fromLng: String(q.fromLng), toLat: String(q.toLat), toLng: String(q.toLng), ...(q.date ? { date: q.date } : {}) });
      return request<{ trips: CarpoolTrip[]; maxSeatsPerBooking: number }>(`/v1/car/carpool/trips?${params}`);
    },
    async carpoolBook(tripId: string, seats: number, nearLabel?: string, expectedSeatPrice?: number, dropoffLabel?: string, stops?: { pickupStopId?: string; dropoffStopId?: string }) {
      return request<{ order: OrderRow; repeated?: boolean }>(`/v1/car/carpool/trips/${encodeURIComponent(tripId)}/seats`, {
        method: "POST",
        body: JSON.stringify({
          seats,
          nearLabel,
          pickupLabel: nearLabel,
          dropoffLabel,
          pickupStopId: stops?.pickupStopId,
          dropoffStopId: stops?.dropoffStopId,
          expectedSeatPrice,
        }),
      });
    },
    async carpoolCancelPassenger(tripId: string, orderId: string, reason?: string) {
      return request<{ ok: true; refunded: boolean }>(`/v1/car/carpool/trips/${encodeURIComponent(tripId)}/passengers/${encodeURIComponent(orderId)}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
    },
    async carpoolMarkNoShow(tripId: string, orderId: string, reason?: string) {
      return request<{ ok: true; refunded?: boolean }>(`/v1/car/carpool/trips/${encodeURIComponent(tripId)}/passengers/${encodeURIComponent(orderId)}/no-show`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
    },
    async carpoolArriveStop(tripId: string, stopId: string, coords?: { lat?: number; lng?: number; accuracyMeters?: number; offlineFallback?: boolean }) {
      return request<{ ok: true; stopId: string; arrivedAt: string; evidenceSource: "gps_verified" | "manual_offline_fallback"; distanceMeters: number | null }>(`/v1/car/carpool/trips/${encodeURIComponent(tripId)}/stops/${encodeURIComponent(stopId)}/arrive`, {
        method: "POST",
        body: JSON.stringify(coords ?? {}),
      });
    },
    async carpoolMySeats(orderId?: string) {
      return request<{ holds: CarpoolSeatHold[] }>(`/v1/car/carpool/my-seats${orderId ? `?orderId=${encodeURIComponent(orderId)}` : ""}`);
    },
    async carpoolPublish(input: CarpoolPublishInput) {
      return request<{ ids: string[] }>("/v1/car/carpool/trips", { method: "POST", body: JSON.stringify(input) });
    },
    async carpoolMyTrips() {
      return request<{ trips: CarpoolMyTrip[] }>("/v1/car/carpool/my-trips");
    },
    async carpoolSetStatus(tripId: string, status: "departed" | "completed" | "cancelled") {
      return request<{ ok: true }>(`/v1/car/carpool/trips/${tripId}/status`, { method: "POST", body: JSON.stringify({ status }) });
    },
    async rideshareRoutes(near?: { lat: number; lng: number }) {
      const params = new URLSearchParams(near ? { lat: String(near.lat), lng: String(near.lng) } : {});
      return request<{ routes: import("./rideshare-routes.js").RideshareRouteSummary[]; nearLabel: string | null }>(`/v1/car/rideshare/routes${near ? `?${params}` : ""}`);
    },
    async rideshareRoute(from: string, to: string, date: string) {
      return request<import("./rideshare-routes.js").RideshareRouteDetail>(`/v1/car/rideshare/route?${new URLSearchParams({ from, to, date })}`);
    },
    async rideshareFollow(from: string, to: string, follow: boolean, notifyOn?: string) {
      return follow
        ? request<{ ok: true }>("/v1/car/rideshare/follows", { method: "POST", body: JSON.stringify({ from, to, ...(notifyOn ? { notifyOn } : {}) }) })
        : request<{ ok: true }>(`/v1/car/rideshare/follows?${new URLSearchParams({ from, to })}`, { method: "DELETE" });
    },
    async rideshareMyRoutes() {
      return request<import("./rideshare-routes.js").RideshareMyRoutes>("/v1/car/rideshare/my-routes");
    },
    async rideshareDriverChecks() {
      return request<import("./rideshare-routes.js").RideshareDriverChecks>("/v1/car/rideshare/driver-checks");
    },
    async rideshareUpcoming() {
      return request<{ trip: import("./rideshare-routes.js").RideshareUpcomingTrip | null }>("/v1/car/rideshare/upcoming");
    },
    async rideshareAddRoute(input: import("./rideshare-routes.js").RideshareRouteInput) {
      return request<{ id: string; trips: number }>("/v1/car/rideshare/my-routes", { method: "POST", body: JSON.stringify(input) });
    },
    async rideshareSetRouteStatus(routeId: string, status: "live" | "paused") {
      return request<{ ok: true }>(`/v1/car/rideshare/my-routes/${encodeURIComponent(routeId)}/status`, { method: "POST", body: JSON.stringify({ status }) });
    },
    async rentalSearch(startsAt: string, endsAt: string, pickupArea?: string) {
      const params = new URLSearchParams({ startsAt, endsAt });
      if (pickupArea) params.set("pickupArea", pickupArea);
      return request<{ days: number; vehicles: RentalVehicle[]; termsVersion?: string; minRenterAge?: number; overtimeGraceHours?: number }>(`/v1/car/rentals/listings?${params}`);
    },
    async rentalRequest(input: {
      vehicleId: string;
      startsAt: string;
      endsAt: string;
      licenceNumber: string;
      licenceExpiry: string;
      periodType?: "hourly" | "half_day" | "full_day";
      quoteId?: string;
      expectedTotal?: number;
      quoteVersion?: string;
      termsAccepted?: boolean;
      termsVersion?: string;
      ageConfirmed?: boolean;
      requestIdempotencyKey?: string;
    }) {
      return request<{ id: string; days: number; rent: number; deposit: number; total?: number; status?: string; periodType?: string; quoteVersion?: string }>("/v1/car/rentals", { method: "POST", body: JSON.stringify(input) });
    },
    async myRentals() {
      return request<{ rentals: Rental[] }>("/v1/car/rentals/mine");
    },
    async cancelRental(id: string) {
      return request<{ ok: true; refunded?: number }>(`/v1/car/rentals/${id}/cancel`, { method: "POST" });
    },
    async ownerRentals() {
      return request<{ vehicles: OwnerRentalVehicle[]; rentals: Rental[] }>("/v1/car/rentals/my-vehicles");
    },
    async saveRentalListing(vehicleId: string, input: { dailyPrice: number; depositAmount: number; notes?: string; active: boolean; hourlyEnabled?: boolean; halfDayEnabled?: boolean; fullDayEnabled?: boolean; pickupArea?: string; pickupAddress?: string; insurancePolicyRef?: string; insuranceExpiresOn?: string; roadworthyExpiresOn?: string }) {
      return request<{ ok: true }>(`/v1/car/rentals/listings/${vehicleId}`, { method: "PUT", body: JSON.stringify(input) });
    },
    async decideRental(id: string, approve: boolean) {
      return request<{ ok: true }>(`/v1/car/rentals/${id}/decision`, { method: "POST", body: JSON.stringify({ approve }) });
    },
    async handoverRental(id: string, handoverPin?: string) {
      return request<{ ok: true }>(`/v1/car/rentals/${id}/handover`, { method: "POST", body: JSON.stringify(handoverPin ? { handoverPin } : {}) });
    },
    async returnRental(id: string, damageClaim?: number, options?: { returnPin?: string; disputed?: boolean; disputeReason?: string; keysReturned?: boolean }) {
      return request<{ ok: true; status: string; keysReturned?: boolean }>(`/v1/car/rentals/${id}/return`, { method: "POST", body: JSON.stringify({ damageClaim, ...options }) });
    },
    async confirmRentalPhysicalReturn(id: string) {
      return request<{ ok: true; keysReturned: boolean }>(`/v1/car/rentals/${id}/confirm-physical-return`, { method: "POST" });
    },
    async markRentalNoShow(id: string) {
      return request<{ ok: true; status: string; refunded?: number }>(`/v1/car/rentals/${id}/no-show`, { method: "POST" });
    },
    async getRentalExtensions(id: string) {
      return request<{ extensions: import("./domain.js").RentalExtension[] }>(`/v1/car/rentals/${id}/extensions`);
    },
    async getRentalExtensionQuote(id: string, requestedEndsAt: string) {
      return request<{ rentalId: string; currentEndsAt: string; requestedEndsAt: string; additionalRent: number; termsVersion: string }>(`/v1/car/rentals/${id}/extensions/quote?requestedEndsAt=${encodeURIComponent(requestedEndsAt)}`);
    },
    async requestRentalExtension(
      id: string,
      requestedEndsAt: string,
      acceptPrice = true,
      options?: { expectedAdditionalRent?: number; expectedCurrentEndsAt?: string; termsAccepted?: boolean; termsVersion?: string },
    ) {
      return request<{ id: string; additionalRent: number; requestedEndsAt: string; expiresAt?: string; termsVersion?: string; status: string }>(`/v1/car/rentals/${id}/extensions`, { method: "POST", body: JSON.stringify({ requestedEndsAt, acceptPrice, ...options }) });
    },
    async decideRentalExtension(id: string, extId: string, approve: boolean) {
      return request<{ ok: true; status: string }>(`/v1/car/rentals/${id}/extensions/${extId}/decision`, { method: "POST", body: JSON.stringify({ approve }) });
    },
    async rentalInspectionPhotoBlob(photoId: string): Promise<Blob> {
      const res = await f(`${root}/v1/car/rentals/inspections/photos/${encodeURIComponent(photoId)}`, { headers: authHeaders(), cache: "no-store" });
      if (!res.ok) throw new Error("Inspection photo unavailable");
      return res.blob();
    },
    async getRentalInspections(rentalId: string) {
      return request<{ pickup: RentalInspection | null; return: RentalInspection | null; allInspections?: RentalInspection[] }>(`/v1/car/rentals/${rentalId}/inspections`);
    },
    async acknowledgeRentalInspection(rentalId: string, inspectionId: string, version?: number) {
      return request<{ ok: true; phase: string; handoverPin?: string; returnPin?: string; expiresAt?: string }>(`/v1/car/rentals/${rentalId}/inspections/${inspectionId}/acknowledge`, { method: "POST", body: JSON.stringify(version ? { version } : {}) });
    },
    async submitRentalDisputeResponse(rentalId: string, note: string) {
      return request<{ ok: true }>(`/v1/car/rentals/${rentalId}/dispute-response`, { method: "POST", body: JSON.stringify({ note }) });
    },
    async reportRentalIncident(rentalId: string, type: "overdue" | "breakdown" | "collision" | "theft" | "lost_keys" | "replacement_requested", notes: string) {
      return request<{ ok: true; incidentStatus: string }>(`/v1/car/rentals/${rentalId}/incident`, { method: "POST", body: JSON.stringify({ type, notes }) });
    },
    async submitRentalInspection(rentalId: string, input: RentalInspectionSubmitInput | FormData) {
      if (input instanceof FormData) {
        const res = await f(`${root}/v1/car/rentals/${rentalId}/inspections`, { method: "POST", headers: authHeaders(), body: input });
        return json<{ ok: true; inspectionId: string }>(res);
      }
      return request<{ ok: true; inspectionId: string }>(`/v1/car/rentals/${rentalId}/inspections`, { method: "POST", body: JSON.stringify(input) });
    },
    async getRentalInspectionPhotoUrl(photoId: string) {
      return `${root}/v1/car/rentals/inspections/photos/${photoId}`;
    },
    async selfDriveRenterProfile() {
      return request<SelfDriveRenterKycProfile>("/v1/car/rentals/renter-profile");
    },
    async submitSelfDriveRenterProfile(input: { nin: string; residentialAddress: string; residenceMethod: SelfDriveResidenceMethod; nationalId: Blob; rentReceipt?: Blob; landlordLetter?: Blob; residenceBill?: Blob; tenancyStart?: string; tenancyEnd?: string; permitPhoto?: Blob; permitNumber?: string; permitExpiry?: string; permitClass?: string; dateOfBirth?: string }) {
      const form = new FormData();
      form.append("nin", input.nin); form.append("residentialAddress", input.residentialAddress); form.append("residenceMethod", input.residenceMethod); form.append("nationalId", input.nationalId, "national-id-document");
      if (input.rentReceipt) form.append("rentReceipt", input.rentReceipt, "rent-receipt");
      if (input.landlordLetter) form.append("landlordLetter", input.landlordLetter, "landlord-letter");
      if (input.residenceBill) form.append("residenceBill", input.residenceBill, "residence-bill");
      if (input.tenancyStart) form.append("tenancyStart", input.tenancyStart);
      if (input.tenancyEnd) form.append("tenancyEnd", input.tenancyEnd);
      if (input.permitPhoto) form.append("permitPhoto", input.permitPhoto, "driving-permit");
      if (input.permitNumber) form.append("permitNumber", input.permitNumber);
      if (input.permitExpiry) form.append("permitExpiry", input.permitExpiry);
      if (input.permitClass) form.append("permitClass", input.permitClass);
      if (input.dateOfBirth) form.append("dateOfBirth", input.dateOfBirth);
      const res = await f(`${root}/v1/car/rentals/renter-profile`, { method: "POST", headers: authHeaders(), body: form });
      return json<{ ok: true; status: "pending" | "approved" }>(res);
    },
    async finishDemoRental(id: string) {
      return request<{ ok: true; status: string }>(`/v1/car/rentals/${id}/demo-return`, { method: "POST" });
    },
    async adminCarRentals(environment?: "live" | "sandbox" | "all") {
      const qs = environment ? `?environment=${encodeURIComponent(environment)}` : "";
      return request<{ rentals: AdminRental[]; environment?: string }>(`/v1/admin/car/rentals${qs}`);
    },
    async adminSelfDriveRenterKyc() {
      return request<{ applicants: AdminSelfDriveRenterKyc[] }>("/v1/admin/car/renters/kyc");
    },
    async adminSelfDriveRenterDocument(userId: string, kind: "national_id" | "rent_receipt" | "landlord_letter" | "residence_bill" | "permit_photo"): Promise<Blob> {
      const res = await f(`${root}/v1/admin/car/renters/${userId}/kyc/${kind}`, { headers: authHeaders() });
      if (!res.ok) throw new Error(`API ${res.status}: failed to load verification document`);
      return res.blob();
    },
    async adminReviewSelfDriveRenter(userId: string, status: "approved" | "rejected", notes?: string) {
      return request<{ ok: true }>(`/v1/admin/car/renters/${userId}/kyc/review`, { method: "POST", body: JSON.stringify({ status, notes }) });
    },
    async adminResolveRental(id: string, damageAmount: number, resolutionNote?: string) {
      return request<{ ok: true }>(`/v1/admin/car/rentals/${id}/resolve`, { method: "POST", body: JSON.stringify({ damageAmount, ...(resolutionNote ? { resolutionNote } : {}) }) });
    },
    async adminRecoverRentalSettlement(id: string) {
      return request<{ ok: true; recovered: boolean; legsPosted: string[]; alreadySettled?: boolean }>(`/v1/admin/car/rentals/${id}/recover-settlement`, { method: "POST" });
    },
    /** Adds one photo to a vehicle (multipart; compress it first). */
    async carUploadVehiclePhoto(vehicleId: string, file: Blob) {
      const form = new FormData();
      form.append("file", file, "vehicle.jpg");
      const res = await f(`${root}/v1/car/vehicles/${vehicleId}/photos`, { method: "POST", headers: authHeaders(), body: form });
      return json<{ id: string }>(res);
    },
    async carDeleteVehiclePhoto(vehicleId: string, photoId: string) {
      return request<{ ok: true }>(`/v1/car/vehicles/${vehicleId}/photos/${photoId}`, { method: "DELETE" });
    },
    /** A vehicle photo as a Blob (raw fetch — the image needs the auth header). */
    async carVehiclePhotoBlob(vehicleId: string, photoId: string): Promise<Blob> {
      const res = await f(`${root}/v1/car/vehicles/${vehicleId}/photos/${photoId}`, { headers: authHeaders() });
      if (!res.ok) throw new Error(`API ${res.status}: failed to load photo`);
      return res.blob();
    },
    // Driver <-> owner agreements
    async dealsOwner() {
      return request<OwnerDeals>("/v1/car/deals/owner");
    },
    async dealsSetTerms(vehicleId: string, input: DealTermsInput) {
      return request<{ ok: true }>(`/v1/car/deals/terms/${vehicleId}`, { method: "PUT", body: JSON.stringify(input) });
    },
    async dealsDecide(requestId: string, accept: boolean) {
      return request<{ ok: true }>(`/v1/car/deals/requests/${requestId}/decision`, { method: "POST", body: JSON.stringify({ accept }) });
    },
    async dealsEnd(vehicleId: string) {
      return request<{ ok: true }>(`/v1/car/deals/vehicles/${vehicleId}/end`, { method: "POST" });
    },
    async dealsCars() {
      return request<{ cars: DriverCar[] }>("/v1/car/deals/cars");
    },
    async dealsApply(vehicleId: string) {
      return request<{ ok: true }>(`/v1/car/deals/cars/${vehicleId}/request`, { method: "POST" });
    },
    async dealsMy() {
      return request<DriverDeals>("/v1/car/deals/my");
    },
    async dealsWithdraw(requestId: string) {
      return request<{ ok: true }>(`/v1/car/deals/requests/${requestId}/withdraw`, { method: "POST" });
    },
    async dealsPayRent(assignmentId: string) {
      return request<{ ok: true; paid: number }>("/v1/car/deals/rent/pay", { method: "POST", body: JSON.stringify({ assignmentId }) });
    },
    async carWallet() {
      return request<CarWallet>("/v1/car/wallet");
    },
    async carWithdraw(amount: number, mobileNumberId?: string, idempotencyKey?: string) {
      return request<{ withdrawalId: string; amount: number; status: "pending" | "successful" | "failed" }>("/v1/car/wallet/withdraw", {
        method: "POST",
        body: JSON.stringify({ amount, mobileNumberId, idempotencyKey }),
      });
    },
    async carWithdrawalStatus(id: string) {
      return request<{ withdrawal: { id: string; status: "pending" | "successful" | "failed" } }>(`/v1/car/wallet/withdrawals/${id}/refresh`);
    },
    async carDriverActive() {
      return request<CarDriverActive>("/v1/car/driver/active");
    },

    // Admin — Peebee Car
    async adminCarCategories() {
      return request<{ categories: AdminCarCategory[] }>("/v1/admin/car/categories");
    },
    async adminSaveCarCategory(input: AdminCarCategoryInput, id?: string) {
      return request<{ ok?: true; id?: string }>(id ? `/v1/admin/car/categories/${id}` : "/v1/admin/car/categories", {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(input),
      });
    },
    async adminCarPartners() {
      return request<{ partners: AdminCarPartner[] }>("/v1/admin/car/partners");
    },
    async adminDecideCarPartner(userId: string, role: "owner" | "driver", status: "approved" | "rejected" | "suspended") {
      return request<{ ok: true }>(`/v1/admin/car/partners/${userId}/decision`, { method: "POST", body: JSON.stringify({ role, status }) });
    },
    async adminCarVehicles() {
      return request<{ vehicles: AdminCarVehicle[] }>("/v1/admin/car/vehicles");
    },
    async adminDecideCarVehicle(id: string, status: "approved" | "rejected" | "suspended") {
      return request<{ ok: true }>(`/v1/admin/car/vehicles/${id}/decision`, { method: "POST", body: JSON.stringify({ status }) });
    },
    async adminAssignCarDriver(vehicleId: string, driverId: string | null) {
      return request<{ ok: true }>(`/v1/admin/car/vehicles/${vehicleId}/assign`, { method: "POST", body: JSON.stringify({ driverId }) });
    },
    async adminVerifyCarVehicleInsurance(
      vehicleId: string,
      body: { action?: "verify" | "revoke"; insuranceExpiry?: string; insuranceDocKey?: string; seatCapacity?: number; reason?: string },
    ) {
      return request<{ ok: true; verified?: boolean; revoked?: boolean }>(`/v1/admin/car/vehicles/${vehicleId}/insurance-verify`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },
    async adminCarBookings() {
      return request<{ bookings: AdminCarBooking[] }>("/v1/admin/car/bookings");
    },

    // Admin
    async adminListRiders() {
      return request<{ riders: AdminRider[] }>("/v1/admin/riders");
    },
    async adminGetRestaurant(id: string) {
      return request<{restaurant: AdminRestaurant}>(`/v1/admin/restaurants/${encodeURIComponent(id)}`);
    },
    async uploadRestaurantCover(file: Blob) {
      const form=new FormData();form.append("file",file,"cover.jpg");
      const response=await f(`${root}/v1/restaurants/me/cover`,{method:"POST",headers:authHeaders(),body:form});
      if(!response.ok)throw new Error("Could not save your cover. Use a JPG, PNG or WebP image under 4 MB.");
      return response.json() as Promise<{ok:true;coverKey:string}>;
    },
    async restaurantCoverBlob(id:string,revision?:string) {
      const response=await f(`${root}/v1/restaurants/${encodeURIComponent(id)}/cover${revision?`?v=${encodeURIComponent(revision)}`:""}`,{headers:authHeaders()});
      if(!response.ok)throw new Error("Cover unavailable");
      return response.blob();
    },
    async uploadRestaurantLogo(file:Blob){const form=new FormData();form.append("file",file,"logo.png");const response=await f(`${root}/v1/restaurants/me/logo`,{method:"POST",headers:authHeaders(),body:form});if(!response.ok)throw new Error("Could not save your logo. Use a JPG, PNG or WebP image under 4 MB.");return response.json() as Promise<{ok:true;logoKey:string}>;},
    async restaurantLogoBlob(id:string,revision?:string){const response=await f(`${root}/v1/restaurants/${encodeURIComponent(id)}/logo${revision?`?v=${encodeURIComponent(revision)}`:""}`,{headers:authHeaders()});if(!response.ok)throw new Error("Logo unavailable");return response.blob();},
    async foodMenuInsights(id:string){return request<{items:Record<string,import("./food-feedback.js").FoodItemInsight>;available:boolean}>(`/v1/restaurants/${encodeURIComponent(id)}/menu/insights`);},
    async foodRestaurantTrust(id:string){return request<import("./food-feedback.js").FoodRestaurantTrust>(`/v1/restaurants/${encodeURIComponent(id)}/trust`);},
    async foodItemFeedback(id:string,itemId:string){return request<import("./food-feedback.js").FoodItemFeedback>(`/v1/restaurants/${encodeURIComponent(id)}/items/${encodeURIComponent(itemId)}/reviews`);},
    async saveFoodItemReview(id:string,itemId:string,input:{orderId:string;rating:number;comment:string;recommended:boolean}){return request<{ok:true}>(`/v1/restaurants/${encodeURIComponent(id)}/items/${encodeURIComponent(itemId)}/review`,{method:"PUT",body:JSON.stringify(input)});},
    /** Like or recommend a dish (on) or take it back (off). Idempotent. */
    async setFoodItemReaction(id:string,itemId:string,kind:import("./food-feedback.js").FoodItemReactionKind,on:boolean){return request<import("./food-feedback.js").FoodItemReactionState&{ok:true}>(`/v1/restaurants/${encodeURIComponent(id)}/items/${encodeURIComponent(itemId)}/reactions/${kind}`,{method:on?"PUT":"DELETE"});},
    async adminPersonPhoto(kind: "riders" | "customers" | "restaurants" | "merchants", id: string): Promise<Blob> {
      const res=await f(`${root}/v1/admin/people/${kind}/${encodeURIComponent(id)}/photo`,{headers:authHeaders()});
      if (!res.ok) throw new Error("Photo unavailable");
      return res.blob();
    },
    async adminSetRiderVisibilityRange(userId: string, rangeKm: number | null) {
      return request<{ ok: boolean; rangeKm: number | null }>(`/v1/admin/riders/${encodeURIComponent(userId)}/visibility-range`, {
        method: "POST",
        body: JSON.stringify({ rangeKm }),
      });
    },
    async adminVerifyRider(userId: string, verified: boolean) {
      return request<{ rider: Rider }>(`/v1/admin/riders/${userId}/verify`, {
        method: "POST",
        body: JSON.stringify({ verified }),
      });
    },
    async adminListRestaurants(status?: RestaurantStatus) {
      const qs = status ? `?status=${status}` : "";
      return request<{ restaurants: AdminRestaurant[] }>(`/v1/admin/restaurants${qs}`);
    },
    async adminSetRestaurantStatus(id: string, status: RestaurantStatus) {
      return request<{ restaurant: AdminRestaurant }>(`/v1/admin/restaurants/${id}/status`, {
        method: "POST",
        body: JSON.stringify({ status }),
      });
    },
    /** Fetches a rider's National ID scan as a Blob (not JSON — raw fetch, mirrors uploadRiderIdDocument). */
    async adminRiderIdDocumentBlob(userId: string): Promise<Blob> {
      const res = await f(`${root}/v1/admin/riders/${userId}/id-document`, { headers: authHeaders() });
      if (!res.ok) throw new Error(`API ${res.status}: failed to load ID document`);
      return res.blob();
    },
    async adminStats() {
      return request<{ stats: AdminStats }>("/v1/admin/stats");
    },
    async adminOrderOverview(range: OrderOverviewRange = "all") {
      return request<OrderOverview>(`/v1/admin/stats/orders?range=${range}`);
    },
    async adminIntegrations() {
      return request<{ integrations: IntegrationsStatus; recentFailedPayments: FailedPayment[] }>(
        "/v1/admin/integrations",
      );
    },
    /** Saves whichever credential fields are non-blank for one aggregator —
     * a blank field is left untouched, not cleared. See
     * apps/api/src/payments/credentials.ts for the field definitions. */
    async adminSavePaymentCredentials(provider: PaymentProviderIdentity, fields: Record<string, string>) {
      return request<{ changed: string[] }>(`/v1/admin/payments/credentials/${provider}`, {
        method: "PUT",
        body: JSON.stringify({ fields }),
      });
    },
    /** Clears one previously-saved credential field, reverting that field to
     * its env-var fallback (if any). */
    async adminClearPaymentCredential(provider: PaymentProviderIdentity, field: string) {
      return request<{ ok: true }>(`/v1/admin/payments/credentials/${provider}/${field}`, { method: "DELETE" });
    },
    async adminPaymentProfiles() {
      return request<PaymentRoutingOverview>("/v1/admin/payments/profiles");
    },
    async adminCreatePaymentProfile(input: {
      provider: PaymentProviderIdentity;
      label: string;
      environment?: "live" | "sandbox";
      isDefault?: boolean;
      enabled?: boolean;
      notes?: string;
    }) {
      return request<{ profile: PaymentProfileInfo }>("/v1/admin/payments/profiles", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async adminUpdatePaymentProfile(
      id: string,
      input: { label?: string; environment?: "live" | "sandbox"; isDefault?: boolean; enabled?: boolean; notes?: string | null },
    ) {
      return request<{ profile: PaymentProfileInfo }>(`/v1/admin/payments/profiles/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      });
    },
    async adminDeletePaymentProfile(id: string) {
      return request<{ ok: true }>(`/v1/admin/payments/profiles/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    async adminSavePaymentProfileCredentials(id: string, fields: Record<string, string>) {
      return request<{ changed: string[] }>(`/v1/admin/payments/profiles/${encodeURIComponent(id)}/credentials`, {
        method: "PUT",
        body: JSON.stringify({ fields }),
      });
    },
    async adminClearPaymentProfileCredential(id: string, field: string) {
      return request<{ ok: true }>(
        `/v1/admin/payments/profiles/${encodeURIComponent(id)}/credentials/${encodeURIComponent(field)}`,
        { method: "DELETE" },
      );
    },
    async adminCreatePaymentRoutingRule(input: {
      scopeType: PaymentScopeType;
      scopeKey: string;
      profileId: string;
      priority?: number;
      enabled?: boolean;
    }) {
      return request<{ rule: PaymentRoutingRule }>("/v1/admin/payments/routing", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async adminUpdatePaymentRoutingRule(
      id: string,
      input: { profileId?: string; priority?: number; enabled?: boolean },
    ) {
      return request<{ rule: PaymentRoutingRule }>(`/v1/admin/payments/routing/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      });
    },
    async adminDeletePaymentRoutingRule(id: string) {
      return request<{ ok: true }>(`/v1/admin/payments/routing/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    async adminPreviewPaymentRouting(input: { module?: string; unit?: string }) {
      return request<PaymentRoutingResolution>("/v1/admin/payments/routing/preview", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    // Bill payments (customer + admin)
    async billsCatalog() {
      return request<{
        enabled: boolean;
        demoMode: boolean;
        convenienceFeeFlat: number;
        minAmount: number;
        maxAmount: number;
        dailyUserLimit: number;
        categories: Array<{ id: string; label: string; routingUnit: string }>;
        billers: Array<{
          id: string;
          name: string;
          short: string;
          category: string;
          categoryLabel: string;
          routingUnit: string;
          field: string;
          placeholder: string;
          modes?: [string, string];
          token?: boolean;
          bundles?: Array<{ name: string; detail: string; price: number }>;
        }>;
      }>("/v1/bills/catalog");
    },
    async billsValidate(input: { billerCode: string; customerRef: string; mode?: "a" | "b" }) {
      return request<{
        valid: boolean;
        customerName: string;
        customerRef: string;
        accountType: "prepaid" | "postpaid" | "airtime" | "data" | "active";
        amountDue?: number;
        message?: string;
      }>("/v1/bills/validate", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async billsPay(input: {
      billerCode: string;
      customerRef: string;
      customerName?: string;
      mode?: "a" | "b";
      amount: number;
      paymentMethod: "wallet" | "momo" | "card";
      idempotencyKey: string;
      saveAccount?: boolean;
      nickname?: string;
    }) {
      return request<{
        idempotent: boolean;
        payment: {
          id: string;
          category: string;
          billerCode: string;
          billerName: string;
          mode: "a" | "b";
          customerRef: string;
          customerName: string | null;
          last4: string;
          amount: number;
          convenienceFee: number;
          totalCharged: number;
          currency: string;
          paymentMethod: "wallet" | "momo" | "card";
          billProvider: string;
          billProfileId: string | null;
          status: "processing" | "paid" | "pending" | "failed" | "unknown";
          statusMessage: string | null;
          tokenValue: string | null;
          tokenUnits: string | null;
          receiptRef: string;
          createdAt: string;
          updatedAt: string;
        };
      }>("/v1/bills/pay", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async billsHistory(status?: string) {
      const qs = status ? `?status=${encodeURIComponent(status)}` : "";
      return request<{
        schemaReady: boolean;
        payments: Array<{
          id: string;
          category: string;
          billerCode: string;
          billerName: string;
          mode: "a" | "b";
          customerRef: string;
          customerName: string | null;
          last4: string;
          amount: number;
          convenienceFee: number;
          totalCharged: number;
          currency: string;
          paymentMethod: "wallet" | "momo" | "card";
          billProvider: string;
          billProfileId: string | null;
          status: "processing" | "paid" | "pending" | "failed" | "unknown";
          statusMessage: string | null;
          tokenValue: string | null;
          tokenUnits: string | null;
          receiptRef: string;
          createdAt: string;
          updatedAt: string;
        }>;
      }>(`/v1/bills/history${qs}`);
    },
    async billsSaved() {
      return request<{
        schemaReady: boolean;
        accounts: Array<{
          id: string;
          billerCode: string;
          mode: "a" | "b";
          customerRef: string;
          nickname: string;
          last4: string;
          updatedAt: string;
        }>;
      }>("/v1/bills/saved");
    },
    async billsDeleteSaved(id: string) {
      return request<{ ok: true }>(`/v1/bills/saved/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    async adminBillsSettings() {
      return request<{
        settings: {
          enabled: boolean;
          demoMode: boolean;
          convenienceFeeFlat: number;
          minAmount: number;
          maxAmount: number;
          dailyUserLimit: number;
          enabledCategories: Array<"utilities" | "airtime" | "pay_tv" | "internet" | "solar" | "school" | "gov">;
        };
      }>("/v1/admin/bills/settings");
    },
    async adminUpdateBillsSettings(input: {
      enabled?: boolean;
      demoMode?: boolean;
      convenienceFeeFlat?: number;
      minAmount?: number;
      maxAmount?: number;
      dailyUserLimit?: number;
      enabledCategories?: Array<"utilities" | "airtime" | "pay_tv" | "internet" | "solar" | "school" | "gov">;
    }) {
      return request<{
        settings: {
          enabled: boolean;
          demoMode: boolean;
          convenienceFeeFlat: number;
          minAmount: number;
          maxAmount: number;
          dailyUserLimit: number;
          enabledCategories: Array<"utilities" | "airtime" | "pay_tv" | "internet" | "solar" | "school" | "gov">;
        };
      }>("/v1/admin/bills/settings", {
        method: "PUT",
        body: JSON.stringify(input),
      });
    },
    async adminBillsTransactions(status?: string) {
      const qs = status ? `?status=${encodeURIComponent(status)}` : "";
      return request<{
        schemaReady: boolean;
        transactions: Array<{
          id: string;
          category: string;
          billerCode: string;
          billerName: string;
          customerRef: string;
          customerName: string | null;
          amount: number;
          convenienceFee: number;
          totalCharged: number;
          paymentMethod: "wallet" | "momo" | "card";
          billProvider: string;
          status: "processing" | "paid" | "pending" | "failed" | "unknown";
          receiptRef: string;
          createdAt: string;
        }>;
      }>(`/v1/admin/bills/transactions${qs}`);
    },
    async adminMerchantCustody() {
      return request<{ approvals: MerchantCustodyApproval[] }>("/v1/admin/merchant-custody");
    },
    async adminMerchants() {
      return request<{ merchants: AdminMerchant[] }>("/v1/admin/merchants");
    },
    async adminGetMerchant(id: string, range: AdminMerchantRange = "month") {
      return request<AdminMerchantProfileResponse>(
        `/v1/admin/merchants/${encodeURIComponent(id)}?range=${encodeURIComponent(range)}`,
      );
    },
    async adminSetMerchantStatus(id: string, status: Merchant["status"]) {
      return request<{ merchant: Merchant }>(`/v1/admin/merchants/${id}/status`, {
        method: "POST",
        body: JSON.stringify({ status }),
      });
    },
    async adminMerchantKycDocumentBlob(id: string, type: "owner-id" | "business-registration") {
      const res = await f(`${root}/v1/admin/merchants/${id}/kyc-documents/${type}`, { headers: authHeaders() });
      if (!res.ok) throw new Error(`API ${res.status}: failed to load merchant KYC document`);
      return res.blob();
    },
    async adminSetMerchantPaymentsEnabled(enabled: boolean) {
      return request<{ enabled: boolean; environment: PlatformEnvironment }>("/v1/admin/merchant-payments/activation", {
        method: "POST",
        body: JSON.stringify({ enabled }),
      });
    },
    async adminApproveMerchantCustody(input: {
      custodyProvider: string;
      payoutProvider: string;
      safeguardingReference: string;
      effectiveAt: string;
      expiresAt?: string | null;
    }) {
      return request<{ approval: { id: string; status: "active" } }>("/v1/admin/merchant-custody", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async adminRevokeMerchantCustody(id: string) {
      return request<{ ok: true }>(`/v1/admin/merchant-custody/${id}/revoke`, { method: "POST" });
    },
    async adminMerchantSettlementAccounts(status?: "pending_verification" | "verified" | "disabled") {
      const query = status ? `?status=${status}` : "";
      return request<{ settlementAccounts: AdminMerchantSettlementAccount[] }>(
        `/v1/admin/merchant-settlement-accounts${query}`,
      );
    },
    async adminSetMerchantSettlementAccountStatus(id: string, status: "verified" | "disabled") {
      return request<{ settlementAccount: { id: string; status: "verified" | "disabled" } }>(
        `/v1/admin/merchant-settlement-accounts/${id}/status`,
        { method: "POST", body: JSON.stringify({ status }) },
      );
    },
    async adminMerchantReconciliation() {
      return request<{
        merchants: MerchantReconciliationRow[];
        reconciled: boolean;
        withdrawalsFrozen: boolean;
        providerOperations: MerchantProviderOperation[];
      }>("/v1/admin/merchant-reconciliation");
    },
    async adminSetMerchantWithdrawalsFrozen(frozen: boolean) {
      return request<{ frozen: boolean }>("/v1/admin/merchant-reconciliation/freeze", {
        method: "POST",
        body: JSON.stringify({ frozen }),
      });
    },
    async adminListCustomers(q?: string) {
      const qs = q ? `?q=${encodeURIComponent(q)}` : "";
      return request<{ customers: AdminCustomer[] }>(`/v1/admin/customers${qs}`);
    },
    async adminGetCustomer(id: string) {
      return request<{ customer: AdminCustomer; orders: AdminOrderRow[] }>(`/v1/admin/customers/${id}`);
    },
    async adminListOrders(filters: { stage?: string; type?: OrderType; limit?: number } = {}) {
      const params = new URLSearchParams();
      if (filters.stage) params.set("stage", filters.stage);
      if (filters.type) params.set("type", filters.type);
      if (filters.limit) params.set("limit", String(filters.limit));
      const qs = params.toString();
      return request<{ orders: AdminOrderRow[] }>(`/v1/admin/orders${qs ? `?${qs}` : ""}`);
    },
    async adminSetUserStatus(userId: string, status: UserStatus) {
      return request<{ user: AuthUser }>(`/v1/admin/users/${userId}/status`, {
        method: "POST",
        body: JSON.stringify({ status }),
      });
    },

    // Staff accounts — Super Admin only, enforced server-side.
    async adminListStaff() {
      return request<{ staff: StaffMember[] }>("/v1/admin/staff");
    },
    async adminSetStaffFinancialAccess(userId: string, enabled: boolean) {
      return request<{ ok: true }>(`/v1/admin/staff/${encodeURIComponent(userId)}/financial-access`, {
        method: "PUT",
        body: JSON.stringify({ enabled }),
      });
    },
    async adminFinancialAccessRequests() {
      return request<{ requests: Array<{ id: string; email: string; note: string; createdAt: number }> }>("/v1/admin/financial-model/requests");
    },
    async adminReviewFinancialAccessRequest(id: string, approve: boolean) {
      return request<{ link: string | null }>(`/v1/admin/financial-model/requests/${encodeURIComponent(id)}`, {
        method: "POST",
        body: JSON.stringify({ approve }),
      });
    },
    async adminStaffRoles() {
      return request<{ roles: Array<{ role: AdminRole; label: string; description: string }> }>(
        "/v1/admin/staff/roles",
      );
    },
    async adminInviteStaff(input: { name: string; email: string; phone?: string; adminRole: AdminRole }) {
      return request<{ staff: StaffMember; emailFailed?: boolean; tempPassword?: string; message?: string }>(
        "/v1/admin/staff",
        { method: "POST", body: JSON.stringify(input) },
      );
    },
    async adminChangeStaffRole(userId: string, adminRole: AdminRole) {
      return request<{ ok: true }>(`/v1/admin/staff/${userId}/role`, {
        method: "POST",
        body: JSON.stringify({ adminRole }),
      });
    },
    async adminSetStaffStatus(userId: string, status: UserStatus) {
      return request<{ ok: true }>(`/v1/admin/staff/${userId}/status`, {
        method: "POST",
        body: JSON.stringify({ status }),
      });
    },
    async adminResetStaffPassword(userId: string) {
      return request<{ ok: true; emailed: boolean; tempPassword?: string; message?: string }>(
        `/v1/admin/staff/${userId}/reset-password`,
        { method: "POST" },
      );
    },

    // Activity log
    async adminActivityLog(options: { limit?: number; before?: string } = {}) {
      const params = new URLSearchParams();
      if (options.limit) params.set("limit", String(options.limit));
      if (options.before) params.set("before", options.before);
      const qs = params.toString();
      return request<{ entries: ActivityLogEntry[] }>(`/v1/admin/activity${qs ? `?${qs}` : ""}`);
    },
    async adminRevertActivity(id: string) {
      return request<{ ok: true }>(`/v1/admin/activity/${id}/revert`, { method: "POST" });
    },

    // A user's own profile photo (primarily customers) — riders keep their
    // separate uploadRiderProfilePhoto/riderPhotoBlob below.
    async uploadUserProfilePhoto(file: Blob) {
      const form = new FormData();
      form.append("file", file);
      const res = await f(`${root}/v1/users/me/profile-photo`, { method: "POST", headers: authHeaders(), body: form });
      return json<{ hasProfilePhoto: true }>(res);
    },
    async updateMyDisplayName(name: string) {
      return request<{ name: string }>("/v1/users/me/profile", { method: "PATCH", body: JSON.stringify({ name }) });
    },
    async deleteUserProfilePhoto() {
      return request<{ hasProfilePhoto: false }>("/v1/users/me/profile-photo", { method: "DELETE" });
    },
    async userPhotoBlob(userId: string): Promise<Blob> {
      const res = await f(`${root}/v1/users/${userId}/photo`, { headers: authHeaders() });
      if (!res.ok) throw new Error(`API ${res.status}: failed to load photo`);
      return res.blob();
    },

    // Rider Stage Savings Circles — cash-first, non-custodial group
    // savings/loans. See apps/api/src/stages/routes.ts.
    async getMyStages() {
      return request<{ stages: Stage[] }>("/v1/stages/mine");
    },
    async discoverStages() {
      return request<{ stages: AdminStageSummary[] }>("/v1/stages/discover");
    },
    async createStage(input: { name: string; area?: string; address?: string; description?: string }) {
      return request<{ stageId: string }>("/v1/stages", { method: "POST", body: JSON.stringify(input) });
    },
    async getStage(stageId: string) {
      return request<StageDetail>(`/v1/stages/${stageId}`);
    },
    async joinStage(stageId: string) {
      return request<{ ok: true }>(`/v1/stages/${stageId}/join`, { method: "POST" });
    },
    async startElectionSession(stageId: string, input: { roles: StageMemberRole[]; nominationDeadline: string; voteChangeGraceSeconds?: number }) {
      return request<{ sessionId: string }>(`/v1/stages/${stageId}/elections/sessions`, { method: "POST", body: JSON.stringify(input) });
    },
    async getActiveElectionSession(stageId: string) {
      return request<StageElectionSessionDetail>(`/v1/stages/${stageId}/elections/sessions/active`);
    },
    async applyForElection(electionId: string, statement?: string) {
      return request<{ ok: true }>(`/v1/stages/elections/${electionId}/apply`, { method: "POST", body: JSON.stringify({ statement }) });
    },
    async uploadElectionVoiceNote(electionId: string, file: Blob) {
      const form = new FormData();
      form.append("file", file);
      const res = await f(`${root}/v1/stages/elections/${electionId}/apply/voice`, { method: "POST", headers: authHeaders(), body: form });
      return json<{ ok: true }>(res);
    },
    /** Fetches a nominee's voice-note pitch as a Blob (not JSON — raw fetch), same pattern as chatMediaBlob. */
    async electionVoiceNoteBlob(electionId: string, candidateRiderId: string): Promise<Blob> {
      const res = await f(`${root}/v1/stages/elections/${electionId}/voice/${candidateRiderId}`, { headers: authHeaders() });
      if (!res.ok) throw new Error(`API ${res.status}: failed to load voice note`);
      return res.blob();
    },
    async startElectionVoting(stageId: string, sessionId: string, votingHours: number) {
      return request<{ ok: true }>(`/v1/stages/${stageId}/elections/sessions/${sessionId}/start-voting`, { method: "POST", body: JSON.stringify({ votingHours }) });
    },
    async voteInElection(electionId: string, candidateRiderId: string) {
      return request<{ ok: true }>(`/v1/stages/elections/${electionId}/vote`, {
        method: "POST",
        body: JSON.stringify({ candidateRiderId }),
      });
    },
    async publishElectionResults(stageId: string, sessionId: string) {
      return request<{ ok: true }>(`/v1/stages/${stageId}/elections/sessions/${sessionId}/publish`, { method: "POST" });
    },
    async startStageCycle(stageId: string, input: { startDate: string; interestRate?: number; loanableContributionMultiple?: number; maxLoanDurationMonths?: number; cycleMonths?: number; sharePrice?: number; election?: { roles: StageMemberRole[]; nominationDeadline: string; voteChangeGraceSeconds?: number } }) {
      return request<{ cycleId: string; sessionId?: string }>(`/v1/stages/${stageId}/cycles`, { method: "POST", body: JSON.stringify(input) });
    },
    async updateStageCycle(stageId: string, cycleId: string, input: { endDate?: string; interestRate?: number; loanableContributionMultiple?: number; maxLoanDurationMonths?: number; sharePrice?: number }) {
      return request<{ ok: true }>(`/v1/stages/${stageId}/cycles/${cycleId}`, { method: "PUT", body: JSON.stringify(input) });
    },
    async createStageFineType(stageId: string, cycleId: string, input: { name: string; schedule: StageFineSchedule; amount: number }) {
      return request<{ fineTypeId: string }>(`/v1/stages/${stageId}/cycles/${cycleId}/fine-types`, { method: "POST", body: JSON.stringify(input) });
    },
    async getStageFineTypes(stageId: string, cycleId: string) {
      return request<{ fineTypes: StageFineType[] }>(`/v1/stages/${stageId}/cycles/${cycleId}/fine-types`);
    },
    async deleteStageFineType(stageId: string, fineTypeId: string) {
      return request<{ ok: true }>(`/v1/stages/${stageId}/fine-types/${fineTypeId}`, { method: "DELETE" });
    },
    async getMyStageMemberProfile(stageId: string) {
      return request<StageMemberProfile>(`/v1/stages/${stageId}/members/me/profile`);
    },
    async updateMyStageMemberProfile(stageId: string, input: Partial<Omit<StageMemberProfile, "profile_completed_at">>) {
      return request<{ ok: true }>(`/v1/stages/${stageId}/members/me/profile`, { method: "PUT", body: JSON.stringify(input) });
    },
    async setStageLoanWorkflow(stageId: string, cycleId: string, workflow: StageLoanApprovalWorkflowRow[]) {
      return request<{ ok: true }>(`/v1/stages/${stageId}/cycles/${cycleId}/workflow`, {
        method: "PUT",
        body: JSON.stringify({
          workflow: workflow.map((w) => ({ role: w.role, approvalsRequired: w.approvals_required, rejectionsRequired: w.rejections_required })),
        }),
      });
    },
    async transferStageAdmin(stageId: string, targetRiderId: string) {
      return request<{ ok: true }>(`/v1/stages/${stageId}/transfer-admin`, { method: "POST", body: JSON.stringify({ targetRiderId }) });
    },
    async updateStageConstitution(stageId: string, constitution: string | null) {
      return request<{ ok: true; constitution: string | null }>(`/v1/stages/${stageId}/constitution`, {
        method: "PUT",
        body: JSON.stringify({ constitution }),
      });
    },
    async leaveStage(stageId: string) {
      return request<{ ok: true }>(`/v1/stages/${stageId}/leave`, { method: "POST" });
    },
    async adminGetStageOptionalSettings() {
      return request<{
        schemaReady: boolean;
        disputesReady: boolean;
        offlineReady: boolean;
        installmentsReady: boolean;
        correctionsReady: boolean;
        environment: "sandbox" | "live";
        smsProvider: string;
        smsCredentialsPresent: boolean;
        flags: {
          repayment_reminders: boolean;
          default_tracking: boolean;
          social_fund: boolean;
          offline_loan_approval: boolean;
          live_sms: boolean;
          disputes_live: boolean;
          offline_live: boolean;
          installments_live: boolean;
          corrections_live: boolean;
        };
      }>("/v1/admin/stages/optional/settings");
    },
    async adminSetStageOptionalSetting(
      feature:
        | "repayment_reminders"
        | "default_tracking"
        | "social_fund"
        | "offline_loan_approval"
        | "live_sms"
        | "disputes_live"
        | "offline_live"
        | "installments_live"
        | "corrections_live",
      enabled: boolean,
    ) {
      return request<{
        schemaReady: boolean;
        disputesReady: boolean;
        offlineReady: boolean;
        installmentsReady: boolean;
        correctionsReady: boolean;
        environment: "sandbox" | "live";
        smsProvider: string;
        smsCredentialsPresent: boolean;
        flags: {
          repayment_reminders: boolean;
          default_tracking: boolean;
          social_fund: boolean;
          offline_loan_approval: boolean;
          live_sms: boolean;
          disputes_live: boolean;
          offline_live: boolean;
          installments_live: boolean;
          corrections_live: boolean;
        };
      }>("/v1/admin/stages/optional/settings", {
        method: "PUT",
        body: JSON.stringify({ feature, enabled }),
      });
    },
    async getStageSocialFund(stageId: string) {
      return request<{
        available: boolean;
        balanceUgx: number;
        isOfficer: boolean;
        entries: Array<{
          id: string;
          member_id: string;
          kind: "contribution" | "grant";
          amount_ugx: number;
          status: string;
          reference_note: string;
          approve_votes: number;
          reject_votes: number;
          created_at: string;
        }>;
      }>(`/v1/stages/${stageId}/social-fund`);
    },
    async contributeStageSocialFund(stageId: string, input: { amountUgx: number; requestKey: string; referenceNote: string }) {
      return request<{ id: string; status: string; replay: boolean }>(`/v1/stages/${stageId}/social-fund/contribute`, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async voteStageSocialFundEntry(stageId: string, entryId: string, decision: "approve" | "reject") {
      return request<{ id: string; status: string }>(`/v1/stages/${stageId}/social-fund/entries/${entryId}/vote`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
    },
    async getStageDefaultCases(stageId: string) {
      return request<{
        available: boolean;
        isOfficer: boolean;
        cases: Array<{
          id: string;
          loan_id: string;
          kind: string;
          status: string;
          reason: string;
          approve_votes: number;
          reject_votes: number;
          created_at: string;
        }>;
      }>(`/v1/stages/${stageId}/default-cases`);
    },
    async setStageMemberRole(stageId: string, riderId: string, role: StageMemberRole) {
      return request<{ ok: true }>(`/v1/stages/${stageId}/members/${riderId}/role`, { method: "PUT", body: JSON.stringify({ role }) });
    },
    async launchStage(stageId: string) {
      return request<{ ok: true }>(`/v1/stages/${stageId}/launch`, { method: "POST" });
    },
    async inviteToStage(stageId: string, phone: string) {
      return request<{ ok: true; riderId: string; name: string }>(`/v1/stages/${stageId}/invite`, { method: "POST", body: JSON.stringify({ phone }) });
    },
    async getStageReports(stageId: string, cycleId?: string) {
      const query = cycleId ? `?cycleId=${encodeURIComponent(cycleId)}` : "";
      return request<StageReports>(`/v1/stages/${stageId}/reports${query}`);
    },
    async createStageContribution(stageId: string, input: { shares: number; method: "cash" | "momo"; idempotencyKey?: string }) {
      return request<{ contributionId: string; amount: number; momoRecipientMsisdn: string | null; alreadyRecorded?: boolean }>(`/v1/stages/${stageId}/contributions`, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async uploadStageContributionProof(contributionId: string, file: Blob) {
      const form = new FormData();
      form.append("file", file);
      const res = await f(`${root}/v1/stages/contributions/${contributionId}/proof`, {
        method: "POST",
        headers: authHeaders(),
        body: form,
      });
      return json<{ ok: true }>(res);
    },
    async confirmStageContribution(contributionId: string) {
      return request<{ ok: true; awaitingReview?: boolean }>(`/v1/stages/contributions/${contributionId}/confirm`, { method: "POST" });
    },
    async cancelStageContribution(contributionId: string) {
      return request<{ ok: true }>(`/v1/stages/contributions/${contributionId}/cancel`, { method: "POST" });
    },
    async getStageContributions(stageId: string) {
      return request<{ contributions: StageContribution[] }>(`/v1/stages/${stageId}/contributions`);
    },
    async getStageCashDisputes(stageId:string){return request<{available:boolean;cases:{id:string;kind:"contribution"|"repayment";record_id:string;owner_id:string;original_status:"pending"|"confirmed";original_amount:number;reason:string;evidence_reference:string;state:string;can_review:boolean;reviews:{id:string;decision:string;evidence_reference:string;revoked:number}[]}[];records:{id:string;kind:"contribution"|"repayment";amount:number;status:string}[]}>(`/v1/stages/${stageId}/finance/disputes`);},
    async openStageCashDispute(stageId:string,input:{kind:"contribution"|"repayment";recordId:string;uuid:string;reason:"wrong_amount"|"duplicate"|"not_received"|"other";reference:string}){return request<{id:string;replay:boolean}>(`/v1/stages/${stageId}/finance/disputes`,{method:"POST",body:JSON.stringify(input)});},
    async reviewStageCashDispute(stageId:string,caseId:string,input:{decision:"upheld"|"reject_pending"|"correction_required";reference:string}){return request<{state:string;matchingApprovals?:number}>(`/v1/stages/${stageId}/finance/disputes/${caseId}/review`,{method:"POST",body:JSON.stringify(input)});},
    async getStageFineDisputes(stageId:string){return request<{available:boolean;fines:{id:string;amount:number;narrative:string|null;created_at:string}[];cases:{id:string;fine_txn_id:string;fine_amount:number;reason:string;state:string;refund_amount:number|null;settlement:string|null;refund_status:string|null;review_count:number;can_review:boolean;is_owner:boolean}[]}>(`/v1/stages/${stageId}/finance/fine-disputes`);},
    async openStageFineDispute(stageId:string,input:{fineId:string;uuid:string;reason:"not_applicable"|"wrong_amount"|"duplicate"|"already_paid"|"other";reference:string}){return request<{id:string;replay:boolean}>(`/v1/stages/${stageId}/finance/fine-disputes`,{method:"POST",body:JSON.stringify(input)});},
    async reviewStageFineDispute(stageId:string,caseId:string,input:{decision:"reject";reference:string}|{decision:"refund";refundAmount:number;settlement:"waive_unpaid"|"cash_refund";reference:string}){return request<{state:string}>(`/v1/stages/${stageId}/finance/fine-disputes/${caseId}/review`,{method:"POST",body:JSON.stringify(input)});},
    async stageFineRefundStep(stageId:string,caseId:string,step:"handover"|"receipt"){return request<{status:string}>(`/v1/stages/${stageId}/finance/fine-disputes/${caseId}/refund/${step}`,{method:"POST"});},
    async getStagePayoutExceptions(stageId:string){return request<{available:boolean;lines:{line_id:string;amount:number;available:number}[];cases:{id:string;kind:string;amount:number;reason:string;status:string;approvals:number;rejections:number;is_recipient:boolean;is_proposer:boolean;can_decide:boolean;can_settle:boolean}[]}>(`/v1/stages/${stageId}/finance/payout-exceptions`);},
    async proposeStagePayoutException(stageId:string,input:{lineId:string;kind:"overpayment_recovery"|"erroneous_payout_reversal";amount:number;uuid:string;reason:string;reference:string}){return request<{id:string;replay:boolean}>(`/v1/stages/${stageId}/finance/payout-exceptions`,{method:"POST",body:JSON.stringify(input)});},
    async voteStagePayoutException(stageId:string,caseId:string,input:{decision:"approve"|"reject";reference:string}){return request<{state:string}>(`/v1/stages/${stageId}/finance/payout-exceptions/${caseId}/vote`,{method:"POST",body:JSON.stringify(input)});},
    async respondStagePayoutException(stageId:string,caseId:string,response:"acknowledge"|"dispute"){return request<{status:string}>(`/v1/stages/${stageId}/finance/payout-exceptions/${caseId}/respond`,{method:"POST",body:JSON.stringify({response})});},
    async settleStagePayoutException(stageId:string,caseId:string){return request<{status:string}>(`/v1/stages/${stageId}/finance/payout-exceptions/${caseId}/settle`,{method:"POST"});},
    async getStageStatement(stageId:string){return request<{statementId:string;sha256:string;totals:Record<string,number>;entries:{section:string;id:string;cycleId:string|null;date:string;amount:number;status:string;detail:string}[]}>(`/v1/stages/${stageId}/statement`);},
    async getStageInstallmentOptions(stageId:string){return request<{flags:StageInstallmentFlags}>(`/v1/stages/${stageId}/installments/options`);},
    async previewStageInstallments(stageId:string,input:{amount:number;count:number}){return request<{terms:StageInstallmentTerms;consent:string}>(`/v1/stages/${stageId}/installments/preview`,{method:"POST",body:JSON.stringify(input)});},
    async getStageReminderPreview(stageId:string){return request<StageReminderPreview>(`/v1/stages/${stageId}/installments/reminder-preview`);},
    async setStageReminderPreview(stageId:string,input:{enabled:boolean;leadDays:number}){return request<{ok:boolean}>(`/v1/stages/${stageId}/installments/reminder-preview`,{method:"PUT",body:JSON.stringify(input)});},
    async adminGetStageInstallmentSettings(){return request<{flags:StageInstallmentFlags;available:boolean;sandbox:boolean}>("/v1/admin/stages/installments/settings");},
    async adminSetStageInstallmentSettings(input:StageInstallmentFlags){return request<{flags:StageInstallmentFlags;available:boolean;sandbox:boolean}>("/v1/admin/stages/installments/settings",{method:"PUT",body:JSON.stringify(input)});},
    async requestStageLoan(stageId: string, input: { amount: number; reason?: string; numberOfInstallments?: number; scheduleConsent?:string; idempotencyKey?: string }) {
      return request<{ loanId: string }>(`/v1/stages/${stageId}/loans`, { method: "POST", body: JSON.stringify(input) });
    },
    async voteStageLoan(loanId: string, input: { status: "approved" | "rejected"; comment?: string }) {
      return request<{ ok: true }>(`/v1/stages/loans/${loanId}/vote`, { method: "POST", body: JSON.stringify(input) });
    },
    async recordStageLoanHandover(loanId:string) {
      return request<{ok:true}>(`/v1/stages/loans/${loanId}/handover`,{method:"POST"});
    },
    async confirmStageLoanDisbursement(loanId: string) {
      return request<{ ok: true }>(`/v1/stages/loans/${loanId}/disbursement-confirm`, { method: "POST" });
    },
    async getStageLoans(stageId: string) {
      return request<{ loans: StageLoan[] }>(`/v1/stages/${stageId}/loans`);
    },
    async requestStageRepayment(loanId: string, input: { amount: number; method: "cash" | "momo"; idempotencyKey?: string }) {
      return request<{ repaymentId: string; momoRecipientMsisdn: string | null; alreadyRecorded?: boolean }>(`/v1/stages/loans/${loanId}/repayments`, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async uploadStageRepaymentProof(repaymentId: string, file: Blob) {
      const form = new FormData();
      form.append("file", file);
      const res = await f(`${root}/v1/stages/repayments/${repaymentId}/proof`, {
        method: "POST",
        headers: authHeaders(),
        body: form,
      });
      return json<{ ok: true }>(res);
    },
    async confirmStageRepayment(repaymentId: string) {
      return request<{ ok: true; awaitingReview?: boolean }>(`/v1/stages/repayments/${repaymentId}/confirm`, { method: "POST" });
    },
    async getStageOfflineBootstrap(stageId:string){return request<StageOfflineBootstrap>(`/v1/stages/${stageId}/finance/offline/bootstrap`);},
    async syncStageOfflineIntent(stageId:string,intent:StageOfflineIntent){return request<StageOfflineReceipt>(`/v1/stages/${stageId}/finance/offline/sync`,{method:"POST",body:JSON.stringify(intent)});},
    async reviewStageOfflineProspect(stageId:string,id:string,input:{decision:"invite"|"reject";identityReviewed:boolean;reference:string}){return request<{state:string}>(`/v1/stages/${stageId}/finance/offline/prospects/${id}/review`,{method:"POST",body:JSON.stringify(input)});},
    async getStageOfflineInvitations(){return request<{invites:StageOfflineInvitation[]}>("/v1/stages/offline/invitations");},
    async respondStageOfflineInvitation(id:string,input:{accept:boolean;stageId:string;cycleSnapshot:string}){return request<{state:string}>(`/v1/stages/offline/invitations/${id}/respond`,{method:"POST",body:JSON.stringify(input)});},
    async adminGetStageOfflineSettings(){return request<{available:boolean;sandbox:boolean;flags:StageOfflineFlags}>("/v1/admin/stages/offline/settings");},
    async adminSetStageOfflineSettings(flags:StageOfflineFlags){return request<{available:boolean;sandbox:boolean;flags:StageOfflineFlags}>("/v1/admin/stages/offline/settings",{method:"PUT",body:JSON.stringify(flags)});},
    async getStageCloseout(stageId:string) {
      return request<{
        available:boolean; canManage?:boolean; cycleId?:string|null;
        preview?:{blockers:string[];verifiedBalance:number;accruedFines:number;payoutCount:number}|null;
        closeout?:{id:string;cycle_id:string;status:"proposed"|"approved"|"closed";proposer_id:string|null;approved_by:string|null;amount:number|null;accrued_fines:number|null}|null;
        lines?:{id:string;member_id:string;member_name:string;contributed:number;amount:number;status:"pending"|"handed_over"|"confirmed"|"zero";handover_by:string|null}[];
      }>(`/v1/stages/${stageId}/finance/closeout`);
    },
    async proposeStageCloseout(stageId:string){
      return request<{id:string;status:string}>(`/v1/stages/${stageId}/finance/closeout`,{method:"POST"});
    },
    async decideStageCloseout(stageId:string,id:string,approve:boolean){
      return request<{ok:boolean;status:string}>(`/v1/stages/${stageId}/finance/closeout/${id}/decision`,{method:"POST",body:JSON.stringify({approve})});
    },
    async recordStageShareOut(stageId:string,id:string,lineId:string,action:"handover"|"receipt"){
      return request<{ok:boolean}>(`/v1/stages/${stageId}/finance/closeout/${id}/lines/${lineId}/${action}`,{method:"POST"});
    },
    async getMyStageFinanceHistory() {
      type Base={id:string;stage_id:string;stage_name:string;amount:number;status:string};
      return request<{
        contributions:(Base & {cycle_id:string;method:"cash"|"momo";created_at:string;confirmed_at:string|null})[];
        loans:(Base & {cycle_id:string;total_repayment:number;remaining:number;requested_at:string;due_date:string|null})[];
        repayments:(Base & {loan_id:string;method:"cash"|"momo";created_at:string;confirmed_at:string|null})[];
        journal:(Omit<Base,"status"> & {cycle_id:string;type:StageTransaction["type"];created_at:string;narrative:string|null})[];
      }>("/v1/stages/finance/history");
    },
    async getStageCashReview(stageId: string) {
      return request<StageCashReview>(`/v1/stages/${stageId}/finance/review`);
    },
    async getStageCashProof(stageId: string, kind: "contribution" | "repayment", recordId: string): Promise<Blob> {
      const res = await f(`${root}/v1/stages/${encodeURIComponent(stageId)}/finance/${kind}/${encodeURIComponent(recordId)}/proof`, {headers:authHeaders()});
      if (!res.ok) throw new Error("This private receipt is unavailable.");
      return res.blob();
    },
    async getStageAdjustments(stageId: string) {
      return request<{adjustments:StageFinanceAdjustment[]; available:boolean}>(`/v1/stages/${stageId}/finance/adjustments`);
    },
    async decideStageAdjustment(stageId:string, id:string, approve:boolean) {
      return request<{ok:true}>(`/v1/stages/${stageId}/finance/adjustments/${id}/decision`, {method:"POST",body:JSON.stringify({approve})});
    },
    async getStageLedger(stageId: string) {
      return request<{ transactions: StageTransaction[] }>(`/v1/stages/${stageId}/ledger`);
    },
    async createStageTransaction(stageId: string, input: { type: StageTransaction["type"]; amount: number; memberId?: string | null; narrative: string; idempotencyKey?:string }) {
      return request<{ transactionId: string; awaitingReview?: boolean }>(`/v1/stages/${stageId}/transactions`, { method: "POST", body: JSON.stringify(input) });
    },
    async getStageMessages(stageId: string, withRiderId?: string) {
      const qs = withRiderId ? `?with=${encodeURIComponent(withRiderId)}` : "";
      return request<{ messages: StageMessage[] }>(`/v1/stages/${stageId}/messages${qs}`);
    },
    async sendStageMessage(stageId: string, input: { body: string; recipientId?: string }) {
      return request<{ messageId: string }>(`/v1/stages/${stageId}/messages`, { method: "POST", body: JSON.stringify(input) });
    },
    // Admin oversight — read-only, gated by the vslaAdminLedgerVisibility setting.
    async adminGetStages() {
      return request<{ stages: AdminStageSummary[] }>("/v1/admin/stages");
    },
    async adminCreateStage(input: { name: string; area?: string; address?: string; description?: string; chairmanRiderId?: string; groupAdminRiderId?: string }) {
      return request<{ stageId: string }>("/v1/admin/stages", { method: "POST", body: JSON.stringify(input) });
    },
    async adminGetStage(stageId: string) {
      return request<AdminStageDetail>(`/v1/admin/stages/${stageId}`);
    },
    async adminGetStageLedger(stageId: string) {
      return request<{ transactions: StageTransaction[] }>(`/v1/admin/stages/${stageId}/ledger`);
    },
    async adminGetPendingStages() {
      return request<{ stages: (AdminStageSummary & { proposer_name: string | null; proposer_phone: string | null })[] }>(
        "/v1/admin/stages/pending",
      );
    },
    async adminApproveStage(stageId: string) {
      return request<{ ok: true }>(`/v1/admin/stages/${stageId}/approve`, { method: "POST" });
    },
    async adminRejectStage(stageId: string, reason: string) {
      return request<{ ok: true }>(`/v1/admin/stages/${stageId}/reject`, { method: "POST", body: JSON.stringify({ reason }) });
    },
    // -----------------------------------------------------------------------
    // Peebee Gas: Fuel merchant network & attendant code redemption
    // -----------------------------------------------------------------------
    async gasStatus() {
      return request<{ ok: boolean; settings: { enabled: boolean; dailyLimitUgx: number; voucherExpiryMinutes: number; platformDiscountPercent: number } }>("/v1/gas/status");
    },
    async gasStations() {
      return request<{ outlets: FuelStationOutlet[] }>("/v1/gas/stations");
    },
    async gasProducts() {
      return request<{ products: FuelProduct[] }>("/v1/gas/products");
    },
    async gasOutletPrices(outletId: string) {
      return request<{ outlet_id: string; prices: FuelOutletPrice[] }>(`/v1/gas/outlets/${outletId}/prices`);
    },
    async updateGasOutletPrices(outletId: string, prices: { product_id: string; price_per_unit: number }[]) {
      return request<{ ok: true; updated: number }>(`/v1/gas/outlets/${outletId}/prices`, {
        method: "PUT",
        body: JSON.stringify({ prices }),
      });
    },
    async verifyGasCode(code: string, outletId?: string, recoverReceipt = false) {
      return request<{ valid: boolean; code: FuelCode; outlet_prices: FuelOutletPrice[]; receipt?: FuelReceipt }>("/v1/gas/verify-code", {
        method: "POST",
        body: JSON.stringify({ code, outletId, recoverReceipt }),
      });
    },
    async dispenseGas(input: {
      code: string;
      outletId: string;
      productId: string;
      litres?: number;
      totalUgx?: number;
      pumpNumber?: number;
      attendantName?: string;
      odometer?: number;
      expectedPricePerLitre?: number;
      recoverReceipt?: boolean;
    }) {
      return request<{ ok: true; receipt: FuelReceipt; refund_pending?: boolean; repeated?: boolean }>("/v1/gas/dispense", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async gasDispenses(outletId?: string) {
      const q = outletId ? `?outletId=${encodeURIComponent(outletId)}` : "";
      return request<{ dispenses: FuelReceipt[] }>(`/v1/gas/dispenses${q}`);
    },
    /** The signed-in customer's own fuel receipts. */
    async gasRiderDispenses() {
      return request<{ dispenses: FuelReceipt[]; refunds?: { id: string; status: string; refund_due_ugx: number }[] }>("/v1/gas/rider/dispenses");
    },
    async gasShiftSummary(outletId?: string) {
      const q = outletId ? `?outletId=${encodeURIComponent(outletId)}` : "";
      return request<{ summary: FuelShiftSummary }>(`/v1/gas/shift/summary${q}`);
    },
    async cancelRiderFuelCode() {
      return request<{ ok: true; refunded_ugx: number; refund_pending?: boolean; refund_due_ugx?: number }>("/v1/gas/rider/cancel-code", { method: "POST", body: JSON.stringify({}) });
    },
    async generateRiderFuelCode(input: {
      vehiclePlate?: string;
      amountUgx: number;
      productId?: string;
      outletId?: string;
    }) {
      return request<{ ok: true; code: FuelCode }>("/v1/gas/rider/generate-code", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    async getActiveRiderFuelCode() {
      return request<{ code: FuelCode | null }>("/v1/gas/rider/active-code");
    },
    async gasAttendantLogin(code: string, pin: string, outletId?: string) {
      return request<{
        ok: true;
        token: string;
        attendant: { id: string; code: string; name: string; phone: string; pump_lane: string; on_duty: boolean };
        outlet: FuelStationOutlet;
      }>("/v1/gas/attendants/login", {
        method: "POST",
        body: JSON.stringify({ code, pin, outletId }),
      });
    },
    async gasMe() {
      return request<{
        ok: true;
        attendant: { id: string; code: string; name: string; phone: string; pump_lane: string; on_duty: boolean };
        outlet: FuelStationOutlet;
      }>("/v1/gas/me");
    },
    async gasToggleDuty(onDuty: boolean) {
      return request<{ ok: true; on_duty: boolean }>("/v1/gas/attendants/toggle-duty", {
        method: "POST",
        body: JSON.stringify({ onDuty }),
      });
    },
    // Station Manager Portal Methods
    async gasManagerLogin(code: string | undefined, pin: string, outletId?: string) {
      return request<{
        ok: true;
        token: string;
        manager: FuelStationManager;
        outlet: FuelStationOutlet;
      }>("/v1/gas/manager/login", {
        method: "POST",
        body: JSON.stringify({ code, pin, outletId }),
      });
    },
    async gasManagerMe() {
      return request<{
        ok: true;
        manager: FuelStationManager;
        outlet: FuelStationOutlet;
      }>("/v1/gas/manager/me");
    },
    async gasManagerAttendants(outletId?: string, status?: string) {
      const params = new URLSearchParams();
      if (outletId) params.set("outletId", outletId);
      if (status) params.set("status", status);
      const q = params.toString() ? `?${params.toString()}` : "";
      return request<{ ok: true; attendants: FuelPumpAttendant[] }>(`/v1/gas/manager/attendants${q}`);
    },
    async gasManagerCommissionAttendant(data: {
      outletId: string;
      fullName: string;
      phone: string;
      attendantCode?: string;
      pumpLane?: string;
      pin?: string;
      approveImmediately?: boolean;
    }) {
      return request<{ ok: true; attendant: FuelPumpAttendant; temporary_pin?: string }>("/v1/gas/manager/attendants/commission", {
        method: "POST",
        body: JSON.stringify(data),
      });
    },
    async gasManagerApproveAttendant(attendantId: string) {
      return request<{ ok: true; attendant: FuelPumpAttendant }>(`/v1/gas/manager/attendants/${encodeURIComponent(attendantId)}/approve`, {
        method: "POST",
      });
    },
    async gasManagerSuspendAttendant(attendantId: string) {
      return request<{ ok: true; attendant: FuelPumpAttendant }>(`/v1/gas/manager/attendants/${encodeURIComponent(attendantId)}/suspend`, {
        method: "POST",
      });
    },
    async gasManagerReactivateAttendant(attendantId: string) {
      return request<{ ok: true; attendant: FuelPumpAttendant }>(`/v1/gas/manager/attendants/${encodeURIComponent(attendantId)}/reactivate`, {
        method: "POST",
      });
    },
    async gasManagerReassignPump(attendantId: string, pumpLane: string) {
      return request<{ ok: true; attendant: FuelPumpAttendant }>(`/v1/gas/manager/attendants/${encodeURIComponent(attendantId)}/reassign-pump`, {
        method: "POST",
        body: JSON.stringify({ pumpLane }),
      });
    },
    async gasManagerResetPin(attendantId: string, pin?: string) {
      return request<{ ok: true; temporary_pin?: string }>(`/v1/gas/manager/attendants/${encodeURIComponent(attendantId)}/reset-pin`, {
        method: "POST",
        body: JSON.stringify({ pin }),
      });
    },
    async gasManagerDeleteAttendant(attendantId: string) {
      return request<{ ok: true }>(`/v1/gas/manager/attendants/${encodeURIComponent(attendantId)}`, {
        method: "DELETE",
      });
    },
    async gasManagerSalesSummary(outletId?: string, period = "today") {
      const q = outletId ? `?outletId=${encodeURIComponent(outletId)}&period=${encodeURIComponent(period)}` : `?period=${encodeURIComponent(period)}`;
      return request<{ ok: true; summary: FuelStationSalesSummary }>(`/v1/gas/manager/sales-summary${q}`);
    },
    async gasManagerTransactions(outletId?: string, limit = 50, offset = 0) {
      const q = outletId ? `?outletId=${encodeURIComponent(outletId)}&limit=${limit}&offset=${offset}` : `?limit=${limit}&offset=${offset}`;
      return request<{ ok: true; transactions: FuelReceipt[] }>(`/v1/gas/manager/transactions${q}`);
    },
    async gasManagerPayoutAccounts(outletId?: string) {
      const q = outletId ? `?outletId=${encodeURIComponent(outletId)}` : "";
      return request<{ ok: true; accounts: FuelStationPayoutAccount[] }>(`/v1/gas/manager/payout-accounts${q}`);
    },
    async gasManagerAddPayoutAccount(data: {
      outletId: string;
      type: "momo" | "bank";
      accountRef: string;
      accountName: string;
      networkOrBank: string;
      isPrimary?: boolean;
    }) {
      return request<{ ok: true; account: FuelStationPayoutAccount }>("/v1/gas/manager/payout-accounts", {
        method: "POST",
        body: JSON.stringify(data),
      });
    },
    async gasManagerWithdrawals(outletId?: string) {
      const q = outletId ? `?outletId=${encodeURIComponent(outletId)}` : "";
      return request<{ ok: true; withdrawals: FuelStationWithdrawal[] }>(`/v1/gas/manager/withdrawals${q}`);
    },
    adminFuelWithdrawals(status: "pending" | "processing") {
      return request<{ withdrawals: Array<Omit<FuelStationWithdrawal, "destination_details"> & {
        outlet_name: string;
        destination_details: FuelStationWithdrawal["destination_details"] | string;
      }> }>(`/v1/gas/admin/withdrawals?status=${status}`);
    },
    adminRecordFuelWithdrawal(id: string, outcome: "complete" | "fail", evidence: string) {
      const body = outcome === "complete" ? { providerRef: evidence } : { reason: evidence };
      return request<{ ok: true }>(`/v1/gas/admin/withdrawals/${encodeURIComponent(id)}/${outcome}`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },
    async gasManagerRequestWithdrawal(data: {
      outletId: string;
      amountUgx: number;
      destinationType: "momo" | "bank";
      destinationDetails: any;
    }) {
      return request<{ ok: true; withdrawal: FuelStationWithdrawal }>("/v1/gas/manager/withdrawals", {
        method: "POST",
        body: JSON.stringify(data),
      });
    },
    ...workMethods(request),
    ...workAdminMethods(request),
    ...talentMethods(request),
    ...talentAdminMethods(request),
    ...careMethods(request),
    ...purposeAccountMethods(request),
    ...clearanceRequestMethods(request),
    ...educationMethods(request),
    ...learningCreatorMethods(request),
    ...learnStudioMethods(request, root),
    ...videoAdsMethods(request),
    ...channelsMethods(request),
    adminSaccoLiveAuthorizations() {
      return request<{ready:boolean;records:{id:string;product:string;status:string;proposed_by:string;approved_by:string|null;evidence:string}[]}>("/v1/admin/sacco-live/authorizations");
    },
    adminProposeSaccoLive(input:{product:string;evidence:Record<string,string>}) {
      return request<{id:string;status:string}>("/v1/admin/sacco-live/authorizations",{method:"POST",body:JSON.stringify(input)});
    },
    adminDecideSaccoLive(id:string,decision:"approve"|"revoke") {
      return request<{ok:boolean}>(`/v1/admin/sacco-live/authorizations/${encodeURIComponent(id)}/${decision}`,{method:"POST"});
    },
    ...clarionCirclesMethods(request),
    ...clarionPetitionsMethods(request),
    /** A job photo as a Blob (private: the request carries the sign-in header, so it can't be a plain image URL). */
    async workVoiceBlob(jobId: string): Promise<Blob> {
      const res = await f(`${root}/v1/work/fix/jobs/${encodeURIComponent(jobId)}/voice-note`, { headers: authHeaders() });
      if (!res.ok) throw new Error("Couldn't play the voice note.");
      return res.blob();
    },
    async workPhotoBlob(photoId: string): Promise<Blob> {
      const res = await f(`${root}/v1/work/photos/${encodeURIComponent(photoId)}`, { headers: authHeaders() });
      if (!res.ok) throw new Error("Couldn't load the photo.");
      return res.blob();
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

/** One dish row from GET /v1/food/nearby-items. */
/** One dish from GET /v1/food/signature-dishes. */
export interface FoodSignatureDish {
  restaurant: Restaurant;
  item: MenuItem;
  /** Orders that included this dish (cancelled ones left out). */
  orderCount: number;
  signatureRank: number | null;
  /** A required choice (e.g. Size) means Add opens the dish screen instead of adding straight away. */
  hasRequiredOptions: boolean;
}

export interface FoodNearbyItem {
  id: string; restaurantId: string; restaurantName: string; businessType: string;
  name: string; description: string | null; price: number; from: boolean;
  photoKey: string | null; updatedAt: string | null; isFeatured: boolean;
  prepTimeMinutes: number | null; badge: string | null; categoryName: string | null;
  distanceKm: number | null; isDemo: boolean;
}
