/**
 * Typed calls for the Peebee Work engine (`/v1/work`): used by the Peebee Work
 * provider app and, later, the customer app. Mirrors apps/api/src/work.
 */

export type WorkServiceType = "clean" | "fix" | "laundry";
export type WorkPricingMode = "fixed" | "quote";
export type WorkMatchingMode = "broadcast" | "customer_picks" | "admin_assigns";

export type WorkService = {
  id: string;
  type: WorkServiceType;
  category: string;
  name: string;
  description: string;
  pricingMode: WorkPricingMode;
  unitLabel: string;
  unitPriceUgx: number;
  calloutFeeUgx: number;
  minQuantity: number;
  maxQuantity: number;
};

export type WorkPublicSettings = {
  enabled: boolean;
  serviceTypes: WorkServiceType[];
  pricingModes: WorkPricingMode[];
  matchingModes: WorkMatchingMode[];
  defaultMatching: WorkMatchingMode;
  providerKinds?: string[];
  /** Photos, chat and live location for jobs; each is off until its migration is in and admin allows it. */
  photosEnabled?: boolean;
  maxPhotosPerJob?: number;
  maxPhotoKb?: number;
  chatEnabled?: boolean;
  trackingEnabled?: boolean;
  quoteValidHours: number;
  freeCancelMinutes: number;
  lateCancelFeePercent: number;
  autoConfirmHours: number;
  disputeWindowHours: number;
  minLeadMinutes: number;
  maxAdvanceDays: number;
  /** Quick scheduling choices; absent from an older API (the app then uses 60 and 180 minutes, and tomorrow at 09:00). */
  scheduleQuickMinutes?: number[];
  scheduleTomorrowEnabled?: boolean;
  scheduleTomorrowTime?: string;
  fixFinishCodeRequired?: boolean;
  fixMinQuoteUgx?: number;
  fixNoShowGraceMinutes?: number;
  fixSelectionDeadlineMinutes?: number;
  fixQuoteWindowMinutes?: number;
  fixMaxQuotes?: number;
  fixEtaMinutesPerKm?: number;
  fixEtaMinMinutes?: number;
  fixVoiceMaxSeconds?: number;
  boost?: import("./work-blueprints.js").WorkBoostConfig;
  cleanWaterFeeUgx?: number;
  cleanPowerFeeUgx?: number;
  cleanHaulAwayFeeUgx?: number;
  individualMaxCategories?: number;
  providerRequireVerification?: boolean;
};

export type WorkJobStatus =
  | "open" | "assigned" | "quoted" | "booked" | "in_progress" | "completed" | "settled" | "cancelled" | "expired" | "disputed" | "refunded";

export type WorkJobProvider = { id: string; kind: string; name: string; bio: string; rating: number | null; ratingCount: number; jobsCompleted: number };

export type WorkOfferView = {
  id: string;
  priceUgx: number;
  etaMinutes: number | null;
  distanceKm: number | null;
  version: number;
  message: string;
  provider: WorkJobProvider;
  quoteBreakdown?: import("./work-blueprints.js").WorkQuoteBreakdown | null;
  questions?: import("./work-blueprints.js").WorkQuoteQuestion[];
};

export type WorkJob = {
  id: string;
  status: WorkJobStatus;
  /** Only present for a provider once the job is theirs. */
  customer: { name: string; phone: string | null } | null;
  service: { id: string; type: WorkServiceType; name: string };
  pricingMode: WorkPricingMode;
  matchingMode: WorkMatchingMode;
  quantity: number;
  details: string;
  address: string;
  area: string | null;
  lat: number | null;
  lng: number | null;
  scheduledFor: string | null;
  unitPriceUgx: number;
  calloutFeeUgx: number;
  priceUgx: number;
  heldUgx: number;
  commissionPercent: number;
  commissionUgx: number;
  expiresAt: string | null;
  quoteExpiresAt: string | null;
  confirmBy: string | null;
  provider: WorkJobProvider | null;
  workerName: string | null;
  rating: number | null;
  review: string | null;
  cancelReason: string | null;
  cancelledBy: string | null;
  disputeReason: string | null;
  resolutionNote: string | null;
  createdAt: string;
  assignedAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  settledAt: string | null;
  /** How many times this job has gone back out to other providers. */
  rematchCount?: number;
  /** When the provider marked themselves as arrived at the address (only while the job is booked or in progress). */
  arrivedAt?: string | null;
  /** Where the provider is while the job is booked or in progress (customer and staff only). */
  providerLocation?: { lat: number; lng: number; updatedAt: string | null } | null;
  /** On the provider's open-jobs feed: their own offer, if any. */
  myOffer?: { price_ugx: number; eta_minutes: number | null; status: string; quote_breakdown?: import("./work-blueprints.js").WorkQuoteBreakdown | null } | null;
  /** Pending quotes on an open Fix job, when the list endpoint counted them. */
  offerCount?: number;
  /** The open-job feed sets this when the admin quote cap is already full. */
  quotesFull?: boolean;
  /** Lowest Fix quote the admin allows, on the open-job feed. */
  minQuoteUgx?: number | null;
  /** Set once the customer holds payment on a Fix job. Share it only when the work is done. */
  finishCode?: string | null;
  /** Phone of the chosen pro, only while the job is booked, underway or just finished. */
  providerPhone?: string | null;
  /** True when a voice note was saved on a Fix job. */
  hasVoiceNote?: boolean;
  /** The chips, vehicle, utilities and time the customer sent with a Fix job. */
  fix?: import("./fix-trades.js").FixBrief | null;
  /** Approximate distance from the provider to the job, computed server-side without exposing exact coordinates. */
  distanceKm?: number | null;
  /** Boost & Aided Discovery state. */
  boostTier?: import("./work-blueprints.js").WorkBoostTier | null;
  boosted?: boolean;
  boostedUntil?: string | null;
  urgentBonusUgx?: number;
  /** Server estimate or actual ledger payout; absent on older builds. */
  providerEarnings?: { amountUgx: number; status: "estimated" | "pending" | "paid" } | null;
  calloutGuaranteed?: boolean;
  savedByMe?: boolean;
  /** Completion report checklist and notes submitted by the pro. */
  completionReport?: { checklist: string[]; partsNote?: string; completedAt?: string } | null;
  /** Laundry orders only. */
  laundry?: WorkLaundryDetail | null;
};

/** Like food, the customer and the laundry never meet: rider leg 1 brings the bag in, rider leg 2 takes it home. */
export const LAUNDRY_STAGES = ["booked", "received", "washing", "ready", "delivery_requested", "out_for_delivery", "delivered"] as const;
export type LaundryStage = (typeof LAUNDRY_STAGES)[number];

export type WorkLaundryDetail = {
  mode: "package" | "custom";
  pricingMode: "fixed" | "estimate";
  frequency: string;
  detergent: string;
  contactless: boolean;
  notes: string;
  goodsUgx: number;
  tipKind: string;
  tipUgx: number;
  customerRideUgx: number;
  providerRideUgx: number;
  feeUgx: number;
  stage: LaundryStage;
  /** When each stage was reached, keyed by stage (and policy_flagged / policy_approved / policy_returned). */
  stageTimes: Record<string, string>;
  /** Rider legs (parcel orders): pickup = customer to laundry, delivery = laundry to customer. */
  legs?: Record<"pickup" | "delivery", { orderId: string; stage: string; riderName: string | null } | null>;
  /** Set when clean bags should go to a different address than pickup. */
  returnAddress?: string | null;
  returnArea?: string | null;
  pickupRiderPaidUgx?: number;
  deliveryRiderPaidUgx?: number;
  riderFeeUgx?: number;
  /** Wash & fold: whether the customer said they're using approved Peebee bags (null when not asked). */
  hasApprovedBag?: boolean | null;
  /**
   * Something for the customer to approve. "policy": items outside the bag policy, charged per item. "counter": a new
   * total for an order sent without approved bags (extraUgx can be negative). Approve, or return as is.
   */
  policy: {
    status: "none" | "awaiting_approval" | "approved" | "return_as_is";
    kind?: "policy" | "counter";
    extraUgx: number;
    items: { itemId: string; name: string; count: number; unitUgx: number }[];
    note: string | null;
    photoId: string | null;
    flaggedAt: string | null;
  };
  lines: { id: string; kind: "item" | "package"; name: string; treatment: string | null; count: number; unitPriceUgx: number; lineTotalUgx: number }[];
};

export type WorkNearby = {
  radiusKm: number;
  total: number;
  counts: Record<WorkServiceType, number>;
  pins: { type: WorkServiceType; lat: number; lng: number }[];
  degraded?: boolean;
};

export type WorkCustomerAction = "cancel" | "accept_quote" | "decline_quote" | "choose_provider" | "confirm" | "report_problem" | "rate";

export type WorkProviderProfile = {
  id: string;
  kind: "individual" | "company";
  displayName: string;
  companyName: string | null;
  phone: string | null;
  bio: string;
  status: "pending" | "approved" | "suspended" | "rejected";
  statusNote: string | null;
  online: boolean;
  role: "owner" | "staff";
  rating: number | null;
  ratingCount: number;
  jobsCompleted: number;
  services: { id: string; type: WorkServiceType; category: string; name: string }[];
  primaryField?: string | null;
  workingZones?: string[];
  serviceRadiusKm?: number | null;
  baseArea?: string | null;
  experienceYears?: number | null;
  idType?: import("./work-provider-fields.js").WorkProviderIdType | null;
  idNumber?: string | null;
  tradeCert?: string | null;
  verificationStatus?: import("./work-provider-fields.js").WorkProviderVerificationStatus;
  lat?: number | null;
  lng?: number | null;
};

export type WorkStaffMember = { user_id: string; role: "owner" | "staff"; status: "active" | "revoked"; name: string; phone: string | null };

/** A laundry supply (bag, zipper cover…): a normal product in the laundry store. */
export type WorkLaundrySupply = { id: string; title: string; description: string; price: number; kind: string; images: string[]; active: boolean; sortOrder: number };
export type WorkPhoto = { id: string; phase: "request" | "before" | "after" | "parts"; uploaderKind: "customer" | "provider"; note: string | null; sizeBytes: number; createdAt: string };
export type WorkMessage = { id: string; from: "customer" | "provider"; senderName?: string; body: string; createdAt: string };

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;

export function workMethods(request: Request) {
  const post = <T>(path: string, body: unknown = {}) => request<T>(path, { method: "POST", body: JSON.stringify(body) });
  return {
    // ---- Laundry Marketplace ----
    laundryCatalog() {
      return request<{
        items: Array<{
          id: string;
          name: string;
          category: string;
          maxCount: number;
          washUgx: number | null;
          dryCleanUgx: number | null;
          ironUgx: number | null;
          sortOrder: number;
          active: boolean;
        }>;
        packages: Array<{
          id: string;
          name: string;
          description: string;
          minLb: number | null;
          maxLb: number | null;
          /** Bag size as text set in Admin, e.g. "Fits about 20 shirts". */
          capacity: string;
          popular: boolean;
          /** The bag policy: what may go in the bag, and what is charged separately. */
          included: string[];
          notAllowed: string[];
          /** The store product that sells this (reusable) bag, and its price. */
          bagProductId: string | null;
          bagPriceUgx: number | null;
          priceUgx: number;
          maxCount: number;
          sortOrder: number;
          active: boolean;
        }>;
        settings: {
          pricing: Record<string, "fixed" | "estimate">;
          offer: { minPercent: number; maxPercent: number; stepUgx: number };
          tips: { freeEnabled: boolean; conditionalEnabled: boolean; maxUgx: number; stepUgx: number; ontimeHours: number };
          rides: { pickupPayer: string; deliveryPayer: string; splitCustomerPercent: number };
          overageUgxPerLb: number;
          rideFeeUgx?: number;
          pickup?: { startHour: number; endHour: number; slotMinutes: number };
          turnaroundDays?: number;
          /** The Peebee store selling laundry supplies, listed through the normal marketplace. */
          storeId?: string | null;
        };
        /** Settled laundry-store purchases (bags and covers) for this customer, used to default the bag prompt. */
        ownedBags?: number;
      }>("/v1/work/laundry/catalog");
    },
    laundryQuote(input: {
      items?: Array<{ itemId: string; treatment: "wash" | "dry_clean" | "iron"; count: number }>;
      packages?: Array<{ packageId: string; count: number }>;
      offerUgx?: number;
      tip?: { kind: "none" | "free" | "conditional"; amountUgx: number };
    }) {
      return post<{
        currency: string;
        lines: Array<{ itemId: string; treatment: string; count: number; unitUgx: number; lineUgx: number; name?: string }>;
        packageLines: Array<{ packageId: string; name: string; count: number; unitUgx: number; lineUgx: number }>;
        catalogueUgx: number;
        pricingMode: "fixed" | "estimate";
        offerBand: { minUgx: number; averageUgx: number; maxUgx: number; stepUgx: number } | null;
        goodsUgx: number;
        tip: { kind: string; amountUgx: number };
        rides: { customerUgx: number; providerUgx: number; pickup: { customer: number; provider: number }; delivery: { customer: number; provider: number } };
        customerFeeUgx: number;
        customerTotalUgx: number;
      }>("/v1/work/laundry/quote", input);
    },
    laundryOrder(input: {
      items?: Array<{ itemId: string; treatment: "wash" | "dry_clean" | "iron"; count: number }>;
      packages?: Array<{ packageId: string; count: number }>;
      offerUgx?: number;
      tip?: { kind: "none" | "free" | "conditional"; amountUgx: number };
      address: string;
      area?: string;
      lat?: number;
      lng?: number;
      scheduledFor?: string;
      matchingMode?: WorkMatchingMode;
      idempotencyKey?: string;
      frequency?: "one_time" | "weekly" | "biweekly";
      detergent?: "standard" | "fragrance_free";
      contactless?: boolean;
      hasApprovedBag?: boolean;
      returnAddress?: string;
      returnArea?: string;
      returnLat?: number;
      returnLng?: number;
      notes?: string;
      expectedTotalUgx?: number;
    }) {
      return post<{ job: WorkJob; actions: WorkCustomerAction[]; repeated?: boolean; totalUgx: number }>("/v1/work/laundry/orders", input);
    },
    // ---- Customer ----
    workCatalog(type?: WorkServiceType) {
      return request<{ services: WorkService[]; settings: WorkPublicSettings }>(`/v1/work/catalog${type ? `?type=${type}` : ""}`);
    },
    /** Nearby providers by trade for the Hive map. Pins are coarse and jittered; no ids or exact positions. */
    workNearby(lat: number, lng: number) {
      return request<WorkNearby>(`/v1/work/nearby?lat=${lat}&lng=${lng}`);
    },
    workBook(input: {
      spacePickup?:{booking:string;destination:string;expectedCharge:number};
      serviceId: string;
      quantity?: number;
      details?: string;
      address: string;
      area?: string;
      lat?: number;
      lng?: number;
      scheduledFor?: string;
      matchingMode?: WorkMatchingMode;
      waterSource?: "customer" | "provider";
      powerSource?: "customer" | "provider";
      wasteHandling?: "bag_leave" | "haul_away";
      boostTier?: import("./work-blueprints.js").WorkBoostTier;
      urgentBonusUgx?: number;
      idempotencyKey?: string;
    }) {
      return post<{ job: WorkJob; actions: WorkCustomerAction[]; repeated?: boolean }>("/v1/work/jobs", input);
    },
    workMyJobs() {
      return request<{ jobs: (WorkJob & { actions: WorkCustomerAction[] })[] }>("/v1/work/jobs");
    },
    workJob(id: string) {
      return request<{
        job: WorkJob;
        actions: WorkCustomerAction[];
        offers: WorkOfferView[];
        revisions?: import("./work-blueprints.js").WorkScopeRevision[];
        timeline: { action: string; actor_kind: string; created_at: string }[];
      }>(`/v1/work/jobs/${encodeURIComponent(id)}`);
    },
    /** Trades, questions, boost options and the quote window for the Fix flow. */
    workFixConfig() {
      return request<{
        quoteWindowMinutes: number;
        maxQuotes: number;
        minLeadMinutes?: number;
        maxAdvanceDays?: number;
        voiceMaxSeconds?: number;
        maxPhotoKb?: number;
        trades: import("./fix-trades.js").FixTrade[];
        photosEnabled: boolean;
        voiceEnabled: boolean;
        boost?: import("./work-blueprints.js").WorkBoostConfig;
      }>("/v1/work/fix/config");
    },
    /** Post a Fix job. Optional Call-out Guarantee or Express Bonus / Boost may be selected upfront. */
    workPostFixJob(input: {
      tradeId: string;
      subserviceId?: string;
      answers: Record<string, string>;
      subserviceAnswers?: Record<string, string | string[]>;
      vehicle?: import("./work-blueprints.js").WorkVehicleSpec | null;
      partsPolicy?: import("./work-blueprints.js").WorkPartsPolicy | null;
      utilities?: import("./work-blueprints.js").WorkSiteUtilities | null;
      accessNotes?: string;
      calloutGuarantee?: boolean;
      expectedUpfront?: import("./work-blueprints.js").WorkFixUpfront;
      boostTier?: import("./work-blueprints.js").WorkBoostTier;
      urgentBonusUgx?: number;
      note?: string;
      address: string;
      area?: string;
      lat: number;
      lng: number;
      placeLabel?: string;
      timeBand: "asap" | "morning" | "afternoon" | "evening";
      scheduledFor?: string;
      scheduledLabel?: string;
      idempotencyKey?: string;
    }) {
      return post<{ job: WorkJob; actions: WorkCustomerAction[]; repeated?: boolean }>("/v1/work/fix/jobs", input);
    },
    workBoostJob(jobId: string, input: { tier?: import("./work-blueprints.js").WorkBoostTier; urgentBonusUgx?: number; idempotencyKey?: string }) {
      return post<{ ok: true; job: WorkJob; chargedUgx: number; invitedProviders: number }>(`/v1/work/jobs/${encodeURIComponent(jobId)}/boost`, input);
    },
    workAskOfferQuestion(jobId: string, offerId: string, body: string) {
      return post<{ question: import("./work-blueprints.js").WorkQuoteQuestion }>(`/v1/work/jobs/${encodeURIComponent(jobId)}/offers/${encodeURIComponent(offerId)}/questions`, { body });
    },
    workDecideRevision(jobId: string, revisionId: string, decision: "approve" | "decline") {
      return post<{ ok: true; job: WorkJob }>(`/v1/work/jobs/${encodeURIComponent(jobId)}/revisions/${encodeURIComponent(revisionId)}/decide`, { decision });
    },
    workCareReminders() {
      return request<{ reminders: import("./work-blueprints.js").WorkCareReminder[] }>("/v1/work/care-reminders");
    },
    workCreateCareReminder(input: {
      serviceType: "clean" | "fix";
      tradeId?: string;
      subserviceId?: string;
      title: string;
      area?: string;
      cadenceDays: number;
      prefill?: Record<string, unknown>;
    }) {
      return post<{ reminder: import("./work-blueprints.js").WorkCareReminder }>("/v1/work/care-reminders", input);
    },
    workUpdateCareReminder(id: string, action: "skip" | "pause" | "resume" | "cancel") {
      return post<{ ok: true; reminder?: import("./work-blueprints.js").WorkCareReminder }>(`/v1/work/care-reminders/${encodeURIComponent(id)}/${action}`);
    },
    workUploadFixVoice(jobId: string, file: Blob) {
      const form = new FormData();
      form.append("audio", file, "voice-note.webm");
      return request<{ ok: true }>(`/v1/work/fix/jobs/${encodeURIComponent(jobId)}/voice-note`, { method: "POST", body: form });
    },
    workSelectOffer(jobId: string, offerId: string, seen?: { priceUgx: number; version: number }) {
      return post<{ job: WorkJob }>(`/v1/work/jobs/${encodeURIComponent(jobId)}/offers/${encodeURIComponent(offerId)}/select`, seen ?? {});
    },
    workAcceptQuote(jobId: string) {
      return post<{ job: WorkJob }>(`/v1/work/jobs/${encodeURIComponent(jobId)}/quote/accept`);
    },
    workDeclineQuote(jobId: string) {
      return post<{ ok: true }>(`/v1/work/jobs/${encodeURIComponent(jobId)}/quote/decline`);
    },
    workCancel(jobId: string, reason?: string) {
      return post<{ ok: true }>(`/v1/work/jobs/${encodeURIComponent(jobId)}/cancel`, { reason });
    },
    workConfirm(jobId: string) {
      return post<{ ok: true }>(`/v1/work/jobs/${encodeURIComponent(jobId)}/confirm`);
    },
    workReportProblem(jobId: string, reason: string) {
      return post<{ ok: true }>(`/v1/work/jobs/${encodeURIComponent(jobId)}/dispute`, { reason });
    },
    workRate(jobId: string, rating: number, review?: string) {
      return post<{ ok: true }>(`/v1/work/jobs/${encodeURIComponent(jobId)}/rate`, { rating, review });
    },

    workJobPhotos(jobId: string) {
      return request<{ photos: WorkPhoto[] }>(`/v1/work/jobs/${encodeURIComponent(jobId)}/photos`);
    },
    workUploadJobPhoto(jobId: string, file: Blob, note?: string) {
      const form = new FormData();
      form.append("file", file, "photo.jpg");
      if (note) form.append("note", note);
      return request<{ photo: WorkPhoto }>(`/v1/work/jobs/${encodeURIComponent(jobId)}/photos`, { method: "POST", body: form });
    },
    workJobMessages(jobId: string, after?: string) {
      return request<{ messages: WorkMessage[] }>(`/v1/work/jobs/${encodeURIComponent(jobId)}/messages${after ? `?after=${encodeURIComponent(after)}` : ""}`);
    },
    workSendJobMessage(jobId: string, body: string) {
      return post<{ message: WorkMessage }>(`/v1/work/jobs/${encodeURIComponent(jobId)}/messages`, { body });
    },

    // ---- Laundry Admin ----
    workAdminLaundrySettings() {
      return request<{
        settings: {
          pricing: Record<string, "fixed" | "estimate">;
          offerMinPercent: number;
          offerMaxPercent: number;
          offerStepUgx: number;
          ridePayerPickup: "customer" | "provider" | "split";
          ridePayerDelivery: "customer" | "provider" | "split";
          rideSplitCustomerPercent: number;
          rideFeeUgx: number;
          overageUgxPerLb: number;
          pickupStartHour: number;
          pickupEndHour: number;
          pickupSlotMinutes: number;
          turnaroundDays: number;
          storeId: string;
          tipFreeEnabled: boolean;
          tipConditionalEnabled: boolean;
          tipMaxUgx: number;
          tipOntimeHours: number;
          commissionTiming: "on_payout" | "at_checkout";
          cancelCommission: "refund" | "keep";
          providerCommissionPercent: number;
          customerFeeEnabled: boolean;
          customerFeeType: "flat" | "percent";
          customerFeeValue: number;
          customerFeeMaxSharePercent: number;
        };
      }>("/v1/work/admin/laundry/settings");
    },
    workAdminUpdateLaundrySettings(input: Record<string, any>) {
      return request<{ settings: any }>("/v1/work/admin/laundry/settings", {
        method: "PUT",
        body: JSON.stringify(input),
      });
    },
    workAdminLaundryItems() {
      return request<{
        items: Array<{
          id: string;
          name: string;
          category: string;
          washUgx: number | null;
          dryCleanUgx: number | null;
          ironUgx: number | null;
          maxCount: number;
          sortOrder: number;
          active: boolean;
        }>;
        packages: Array<{
          id: string;
          name: string;
          description: string;
          minLb: number | null;
          maxLb: number | null;
          capacity: string;
          popular: boolean;
          included: string[];
          notAllowed: string[];
          bagProductId: string | null;
          bagPriceUgx: number | null;
          priceUgx: number;
          maxCount: number;
          sortOrder: number;
          active: boolean;
        }>;
      }>("/v1/work/admin/laundry/items");
    },
    workAdminUpdateLaundryItem(id: string, input: Record<string, any>) {
      return request<{ ok: true }>(`/v1/work/admin/laundry/items/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      });
    },
    workAdminCreateLaundryItem(input: Record<string, any>) {
      return request<{ id: string }>("/v1/work/admin/laundry/items", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    workAdminLaundrySupplies() {
      return request<{ store: { id: string; name: string } | null; products: WorkLaundrySupply[] }>("/v1/work/admin/laundry/store/products");
    },
    workAdminCreateLaundrySupply(input: Partial<Omit<WorkLaundrySupply, "id">>) {
      return request<{ id: string }>("/v1/work/admin/laundry/store/products", { method: "POST", body: JSON.stringify(input) });
    },
    workAdminUpdateLaundrySupply(id: string, input: Partial<Omit<WorkLaundrySupply, "id">>) {
      return request<{ ok: true }>(`/v1/work/admin/laundry/store/products/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(input) });
    },
    workAdminUploadLaundrySupplyPhoto(file: Blob) {
      const form = new FormData();
      form.append("file", file, "photo.jpg");
      return request<{ url: string; path: string }>(`/v1/work/admin/laundry/store/media`, { method: "POST", body: form });
    },
    workAdminCreateLaundryPackage(input: Record<string, any>) {
      return request<{ id: string }>("/v1/work/admin/laundry/packages", { method: "POST", body: JSON.stringify(input) });
    },
    workAdminDeleteLaundryPackage(id: string) {
      return request<{ ok: true }>(`/v1/work/admin/laundry/packages/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    workAdminUpdateLaundryPackage(id: string, input: Record<string, any>) {
      return request<{ ok: true }>(`/v1/work/admin/laundry/packages/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      });
    },
    // ---- Provider ----
    workProviderRegister(input: {
      kind: "individual" | "company";
      displayName: string;
      companyName?: string;
      phone?: string;
      bio?: string;
      serviceIds: string[];
      primaryField?: string;
      workingZones?: string[];
      serviceRadiusKm?: number;
      baseArea?: string;
      experienceYears?: number;
      idType?: import("./work-provider-fields.js").WorkProviderIdType;
      idNumber?: string;
      tradeCert?: string;
      lat?: number;
      lng?: number;
    }) {
      return post<{ provider: WorkProviderProfile }>("/v1/work/provider/register", input);
    },
    workProviderMe() {
      return request<{ provider: WorkProviderProfile; canWork: boolean }>("/v1/work/provider/me");
    },
    workProviderUpdate(input: {
      displayName?: string;
      companyName?: string;
      phone?: string;
      bio?: string;
      serviceIds?: string[];
      primaryField?: string;
      workingZones?: string[];
      serviceRadiusKm?: number;
      baseArea?: string;
      experienceYears?: number;
      idType?: import("./work-provider-fields.js").WorkProviderIdType;
      idNumber?: string;
      tradeCert?: string;
      online?: boolean;
      lat?: number;
      lng?: number;
    }) {
      return request<{ provider: WorkProviderProfile }>("/v1/work/provider/me", { method: "PUT", body: JSON.stringify(input) });
    },
    workStaff() {
      return request<{ staff: WorkStaffMember[] }>("/v1/work/provider/staff");
    },
    workAddStaff(identifier: string) {
      return post<{ ok: true; staff: { userId: string; name: string } }>("/v1/work/provider/staff", { identifier });
    },
    workRemoveStaff(userId: string) {
      return request<{ ok: true }>(`/v1/work/provider/staff/${encodeURIComponent(userId)}`, { method: "DELETE" });
    },
    workOpenJobs() {
      return request<{ jobs: WorkJob[] }>("/v1/work/provider/jobs/open");
    },
    workProviderJob(jobId: string) {
      return request<{
        job: WorkJob;
        role: "owner" | "staff";
        questions?: import("./work-blueprints.js").WorkQuoteQuestion[];
        revisions?: import("./work-blueprints.js").WorkScopeRevision[];
      }>(`/v1/work/provider/jobs/${encodeURIComponent(jobId)}`);
    },
    workProviderJobs(status?: string) {
      return request<{ jobs: WorkJob[] }>(`/v1/work/provider/jobs${status ? `?status=${encodeURIComponent(status)}` : ""}`);
    },
    workToggleSavedJob(jobId: string) {
      return post<{ saved: boolean }>(`/v1/work/provider/jobs/${encodeURIComponent(jobId)}/save`);
    },
    workSavedJobs() {
      return request<{ jobs: WorkJob[] }>("/v1/work/provider/jobs/saved");
    },
    workAcceptJob(jobId: string) {
      return post<{ job: WorkJob }>(`/v1/work/provider/jobs/${encodeURIComponent(jobId)}/accept`);
    },
    workOfferOnJob(
      jobId: string,
      input: {
        priceUgx?: number;
        etaMinutes?: number;
        message?: string;
        quoteBreakdown?: import("./work-blueprints.js").WorkQuoteBreakdown | null;
      },
    ) {
      return post<{ ok: true; priceUgx: number }>(`/v1/work/provider/jobs/${encodeURIComponent(jobId)}/offer`, input);
    },
    workReplyOfferQuestion(jobId: string, body: string) {
      return post<{ question: import("./work-blueprints.js").WorkQuoteQuestion }>(`/v1/work/provider/jobs/${encodeURIComponent(jobId)}/offer/questions`, { body });
    },
    workProposeRevision(
      jobId: string,
      input: { reason: string; items: import("./work-blueprints.js").WorkQuoteLineItem[]; photoId?: string },
    ) {
      return post<{ revision: import("./work-blueprints.js").WorkScopeRevision }>(`/v1/work/provider/jobs/${encodeURIComponent(jobId)}/revisions`, input);
    },
    workWithdrawOffer(jobId: string) {
      return request<{ ok: true }>(`/v1/work/provider/jobs/${encodeURIComponent(jobId)}/offer`, { method: "DELETE" });
    },
    workQuote(jobId: string, priceUgx: number, quoteBreakdown?: import("./work-blueprints.js").WorkQuoteBreakdown | null) {
      return post<{ job: WorkJob }>(`/v1/work/provider/jobs/${encodeURIComponent(jobId)}/quote`, { priceUgx, ...(quoteBreakdown ? { quoteBreakdown } : {}) });
    },
    workAssignWorker(jobId: string, workerId: string) {
      return post<{ job: WorkJob }>(`/v1/work/provider/jobs/${encodeURIComponent(jobId)}/assign-worker`, { workerId });
    },
    /** Accepted only when the provider\'s latest location is at the job address; the API explains if not. */
    workArrived(jobId: string) {
      return post<{ ok: true; repeated?: boolean }>(`/v1/work/provider/jobs/${encodeURIComponent(jobId)}/arrived`);
    },
    /** Laundry: the provider moves the order to its next stage. */
    workLaundryStage(jobId: string, stage: "received" | "washing" | "ready" | "delivery_requested" | "out_for_delivery" | "delivered", pin?: string) {
      return post<{ job: WorkJob }>(`/v1/work/provider/jobs/${encodeURIComponent(jobId)}/laundry/stage`, { stage, pin });
    },
    /** Laundry: send a new total for an order sent without approved Peebee bags (reason required, photo optional). */
    workLaundryCounter(jobId: string, input: { totalUgx: number; reason: string; photoId?: string }) {
      return post<{ job: WorkJob }>(`/v1/work/provider/jobs/${encodeURIComponent(jobId)}/laundry/counter`, input);
    },
    /** Laundry: flag items that don't fit the bag policy, with a photo already added to the job. */
    workLaundryPolicyFlag(jobId: string, input: { items: { itemId: string; count: number }[]; note?: string; photoId: string }) {
      return post<{ job: WorkJob }>(`/v1/work/provider/jobs/${encodeURIComponent(jobId)}/laundry/policy-flag`, input);
    },
    /** Laundry: the customer approves the per-item charge for flagged items, or has them returned as they are. */
    workLaundryPolicyDecision(jobId: string, decision: "approve" | "return") {
      return post<{ job: WorkJob; actions: WorkCustomerAction[] }>(`/v1/work/jobs/${encodeURIComponent(jobId)}/laundry/policy`, { decision });
    },
    workStartJob(jobId: string) {
      return post<{ job: WorkJob }>(`/v1/work/provider/jobs/${encodeURIComponent(jobId)}/start`);
    },
    workCompleteJob(jobId: string, note?: string, code?: string, completion?: { checklist?: string[]; partsNote?: string }) {
      return post<{ job: WorkJob }>(`/v1/work/provider/jobs/${encodeURIComponent(jobId)}/complete`, { note, code, ...completion });
    },
    workProviderServices() {
      return request<{
        services: { id: string; type: string; category: string; name: string; description?: string; pricingMode?: string }[];
        minQuoteUgx: number;
        maxQuoteUgx: number;
        finishCodeRequired: boolean;
        quoteWindowMinutes: number;
        individualMaxCategories?: number;
      }>("/v1/work/provider/services");
    },
    workNotices() {
      return request<{ notices: { id: string; jobId: string | null; kind: string; title: string; body: string; createdAt: string }[] }>("/v1/work/provider/notices");
    },
    workReadNotice(id: string) {
      return post<{ ok: true }>(`/v1/work/provider/notices/${encodeURIComponent(id)}/read`);
    },
    workProviderCancel(jobId: string, reason?: string) {
      return post<{ ok: true; rematched?: boolean }>(`/v1/work/provider/jobs/${encodeURIComponent(jobId)}/cancel`, { reason });
    },
    workProviderJobPhotos(jobId: string) {
      return request<{ photos: WorkPhoto[] }>(`/v1/work/provider/jobs/${encodeURIComponent(jobId)}/photos`);
    },
    workProviderUploadPhoto(jobId: string, file: Blob, phase: "before" | "after" | "parts", note?: string) {
      const form = new FormData();
      form.append("file", file, "photo.jpg");
      form.append("phase", phase);
      if (note) form.append("note", note);
      return request<{ photo: WorkPhoto }>(`/v1/work/provider/jobs/${encodeURIComponent(jobId)}/photos`, { method: "POST", body: form });
    },
    workProviderMessages(jobId: string, after?: string) {
      return request<{ messages: WorkMessage[] }>(`/v1/work/provider/jobs/${encodeURIComponent(jobId)}/messages${after ? `?after=${encodeURIComponent(after)}` : ""}`);
    },
    workProviderSendMessage(jobId: string, body: string) {
      return post<{ message: WorkMessage }>(`/v1/work/provider/jobs/${encodeURIComponent(jobId)}/messages`, { body });
    },
    /** `accuracy` is the device's own estimate of its error in metres; low-quality fixes are ignored by the on-site checks. */
    workShareLocation(jobId: string, lat: number, lng: number, accuracy?: number) {
      return post<{ ok: true; stored: boolean }>(`/v1/work/provider/jobs/${encodeURIComponent(jobId)}/location`, { lat, lng, ...(accuracy != null && Number.isFinite(accuracy) ? { accuracy } : {}) });
    },
    workEarnings() {
      return request<{ providerId: string; paidUgx: number; paidJobs: number; upcomingUgx: number; upcomingJobs: number; jobsCompleted: number; workWalletReady: boolean; workWalletBalance: number; personalWalletActive: boolean; personalWalletActivationAvailable: boolean; providerWalletTransfersEnabled: boolean }>("/v1/work/provider/earnings");
    },
  };
}
