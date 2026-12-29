import { DEFAULT_ATTENTION_SETTINGS, handlePracticeRequest, practiceWalletBalance, practiceWalletSpend, practiceWalletRefund, practiceWalletTopup, type FollowUpMessage, type WorkJob, type WorkMessage } from "@peebee/shared";
import { demoFoodMenu } from "@peebee/shared/demo-food";
import { PRACTICE_FOOD_RESTAURANTS } from "@peebee/shared/practice-entebbe";
import laundry from "./laundry.fixture.json";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const at = () => new Date().toISOString();

export function createExtraSimulation() {
  type Movement = { id: string; amount: number; status: "pending" | "successful"; created_at: string };
  const topups: Array<Movement & { method: "card" | "mobile_money" }> = [];
  const withdrawals: Array<Movement & { msisdn: string; review_reason: null }> = [];
  const topupAttempts = new Map<string, (typeof topups)[number]>();
  const withdrawalAttempts = new Map<string, (typeof withdrawals)[number]>();
  const workProgress = new Map<string, number>();
  const workMessages = new Map<string, WorkMessage[]>();
  const followUpMessages = new Map<string, FollowUpMessage[]>();
  let locations = [{ id: "practice-location", user_id: "practice-customer", label: "Practice home", area: "Entebbe City", address: "Kitoro Road", lat: 0.0612, lng: 32.4637, created_at: at() }, { id: "practice-work", user_id: "practice-customer", label: "Work", area: "Entebbe", address: "Lakeside Gardens", lat: 0.055, lng: 32.469, created_at: at() }];
  let providerBalance = 50000;
  let practiceUsername = "amina";
  let practicePhoto: Blob | null = null;
  let supportStatus = "ai";
  const messages: Array<{ id: number; from: string; text: string; at: string; agentName?: string }> = [];
  const availability = { state: "online", reason: null, offer: "talk", hours: null, agentsOnline: 1 };
  const laundryItems = [
    { id: "practice-shirt", name: "Shirt", category: "Clothing", maxCount: 20, washUgx: 3000, dryCleanUgx: 5000, ironUgx: 2000, sortOrder: 1, active: true },
    { id: "practice-trousers", name: "Trousers", category: "Clothing", maxCount: 20, washUgx: 4000, dryCleanUgx: 6000, ironUgx: 2500, sortOrder: 2, active: true },
  ];
  const bagPolicy = { minLb: null, maxLb: null, included: ["T-shirts and shirts", "Underwear and socks", "Light trousers and skirts", "Light dresses"], notAllowed: ["Jeans", "Jackets and coats", "Duvets and blankets", "Shoes", "Heavy items"], bagProductId: null, bagPriceUgx: null, maxCount: 10, active: true };
  const laundryPackages = [
    { ...bagPolicy, id: "lp_single", name: "Single load", description: "Small Peebee laundry bag", capacity: "Fits about 8 shirts", popular: false, priceUgx: 20000, sortOrder: 10 },
    { ...bagPolicy, id: "lp_couple", name: "Couple load", description: "Medium Peebee laundry bag", capacity: "Fits about 20 shirts", popular: true, priceUgx: 35000, sortOrder: 20 },
    { ...bagPolicy, id: "lp_family", name: "Family load", description: "Large Peebee laundry bag", capacity: "Fits about 35 shirts", popular: false, included: [...bagPolicy.included, "Bedsheets and towels"], priceUgx: 55000, sortOrder: 30 },
  ];
  function laundryQuote(body: Record<string, unknown>) {
    const selections = (body.items ?? []) as Array<{ itemId: string; treatment: string; count: number }>;
    const lines = selections.map((selection) => { const item = laundryItems.find((entry) => entry.id === selection.itemId) ?? laundryItems[0]; const unitUgx = selection.treatment === "iron" ? item.ironUgx : selection.treatment === "dry_clean" ? item.dryCleanUgx : item.washUgx; return { ...selection, unitUgx, lineUgx: unitUgx * selection.count, name: item.name }; });
    const packageLines = ((body.packages ?? []) as Array<{ packageId: string; count: number }>).map((entry) => { const pkg = laundryPackages.find((item) => item.id === entry.packageId); const unitUgx = pkg?.priceUgx ?? 25000; return { ...entry, name: pkg?.name ?? "Laundry bag", unitUgx, lineUgx: unitUgx * entry.count }; });
    const catalogueUgx = lines.reduce((sum, line) => sum + line.lineUgx, 0) + packageLines.reduce((sum, line) => sum + line.lineUgx, 0);
    const tip = body.tip as { kind: string; amountUgx: number } ?? { kind: "none", amountUgx: 0 };
    return { currency: "UGX", lines, packageLines, catalogueUgx, pricingMode: "fixed", offerBand: null, goodsUgx: catalogueUgx, tip, rides: { customerUgx: 0, providerUgx: 0, pickup: { customer: 0, provider: 0 }, delivery: { customer: 0, provider: 0 } }, customerFeeUgx: 0, customerTotalUgx: catalogueUgx + tip.amountUgx };
  }
  return async (url: URL, method: string, body: Record<string, unknown>): Promise<Response | null> => {
    const path = url.pathname;
    if (path === "/v1/groceries/home") {
      return json({
        settings: { supermarketsEnabled: true, shopsEnabled: true, marketEnabled: true, smallSellerOnboardingEnabled: true, confirmAvailabilityEnabled: true, directoryRadiusKm: 15 },
        supermarkets: [],
        groceryShops: [],
        markets: [
          { id: "gmkt_kitoro", slug: "kitoro-market", name: "Kitoro Market", area: "Kitoro", city: "Entebbe", address: "Near Kitoro Taxi Park, Entebbe", lat: 0.0564, lng: 32.4637, default_shopping_fee: 3000, guide_count: 2, affiliated_vendor_count: 1, image_url: "/groceries/markets/kitoro.svg", market_days_label: "Daily · Practice sample" },
        ],
      });
    }
    const groceryDir = /^\/v1\/groceries\/directory\/(supermarkets|shops|markets)$/.exec(path);
    if (groceryDir) {
      const mode = groceryDir[1];
      const items = mode === "markets"
        ? [{ id: "gmkt_kitoro", slug: "kitoro-market", entityType: "market", name: "Kitoro Market", branchLabel: null, area: "Kitoro", city: "Entebbe", address: "Near Kitoro Taxi Park, Entebbe", lat: 0.0564, lng: 32.4637, distanceKm: 0.8, withinCoverage: true, openStatus: "unknown", inventoryMode: "market_guide", claimStatus: "candidate", orderingEnabled: true, imageUrl: "/groceries/markets/kitoro.svg", minOrderAmount: null, defaultShoppingFee: 3000, guideCount: 2, affiliatedVendorCount: 1, marketDaysLabel: "Daily · Practice sample", sourceNote: "Practice sample", sourceDate: "2026-12-26" }]
        : mode === "supermarkets"
          ? [{ id: "pe_lakeside_mart", slug: "lakeside-mart", entityType: "supermarket", name: "Lakeside Mart", branchLabel: "Entebbe Central", area: "Entebbe", city: "Entebbe", address: "Kampala Rd, Entebbe", lat: 0.061, lng: 32.464, distanceKm: 0.5, withinCoverage: true, openStatus: "open", inventoryMode: "stock_managed", claimStatus: "verified", orderingEnabled: true, imageUrl: null, minOrderAmount: 5000, defaultShoppingFee: null, guideCount: null, affiliatedVendorCount: null, marketDaysLabel: null, sourceNote: "Practice merchant", sourceDate: null }]
          : [{ id: "gdisc_ksl_kitooro", slug: "ksl-stores-kitooro", entityType: "grocery_shop", name: "KSL Stores Kitooro", branchLabel: "Kitoro Leisure Park", area: "Kitoro", city: "Entebbe", address: "Kitoro Leisure Park", lat: 0.0563, lng: 32.4622, distanceKm: 0.6, withinCoverage: true, openStatus: "unknown", inventoryMode: "confirm_availability", claimStatus: "unclaimed", orderingEnabled: false, imageUrl: null, minOrderAmount: null, defaultShoppingFee: null, guideCount: null, affiliatedVendorCount: null, marketDaysLabel: null, sourceNote: "Unclaimed practice candidate", sourceDate: "2026-12-26" }];
      return json({ mode, enabled: true, located: true, radiusKm: 15, total: items.length, offset: 0, limit: 40, items });
    }
    const groceryMarketDetail = /^\/v1\/groceries\/markets\/([^/]+)$/.exec(path);
    if (groceryMarketDetail && method === "GET") {
      return json({
        market: { id: groceryMarketDetail[1], slug: "kitoro-market", name: "Kitoro Market", area: "Kitoro", city: "Entebbe", address: "Near Kitoro Taxi Park, Entebbe", lat: 0.0564, lng: 32.4637, default_shopping_fee: 3000, market_days_label: "Daily · Practice sample", image_url: "/groceries/markets/kitoro.svg" },
        affiliatedVendorCount: 1,
        guides: [
          { id: "gmg_prac_1", market_id: groceryMarketDetail[1], variant_id: "gvar_tomatoes_kg", variant_label: "Fresh Tomatoes (1 kg)", variety: "Local", size_label: "Medium", color_label: "Red", ripeness_label: "Ripe", unit_label: "kg", unit_approximate: 0, quantity_step: 0.5, min_quantity: 0.5, image_url: "/groceries/variants/tomatoes-large.svg", image_is_illustrative: 1, quality_options_json: '["Firm ripe","Very ripe"]', family_id: "gfam_tomatoes", family_name: "Tomatoes", category: "Fresh Produce", is_perishable: 1, cold_chain_required: 0, min_price_ugx: 4000, max_price_ugx: 6000, availability_signal: "available", guide_source: "Practice sample", guide_updated_at: "2026-12-26" },
        ],
      });
    }
    if (/^\/v1\/groceries\/markets\/[^/]+\/orders$/.test(path) && method === "POST") {
      return json({ ok: true, order: { id: `practice-mkt-${Date.now()}`, estimated_total: Number(body.approvedBudgetUgx ?? 10000) + 6000, delivery_fee: 3000, shopping_fee: 3000 }, fees: { shoppingFee: 3000, deliveryFee: 3000, approvedBudgetUgx: Number(body.approvedBudgetUgx ?? 10000), total: Number(body.approvedBudgetUgx ?? 10000) + 6000 } }, 201);
    }
    if (path === "/v1/attention/settings") return json({ settings: DEFAULT_ATTENTION_SETTINGS, available: true });
    if (path === "/v1/attention/incoming") return json({ signal: null, settings: DEFAULT_ATTENTION_SETTINGS });
    if (path === "/v1/attention/messages/unread") return json({ message: null });
    const followUp = /^\/v1\/orders\/([^/]+)\/follow-up(?:\/messages(?:\/([^/]+))?(\/read)?)?$/.exec(path);
    if (followUp) {
      const { order } = await handlePracticeRequest("customer", `/v1/orders/${followUp[1]}`, "GET", {}).json();
      if (path.endsWith("/follow-up")) return json({ parties: order.rider_id ? [{ userId: order.rider_id, role: "rider", label: "Rider", name: order.rider_name }] : [], active: !["Settle", "Cancelled"].includes(order.stage) });
      if (path.endsWith("/read")) return json({ ok: true });
      const recipientId = followUp[2] ?? String(body.recipientId ?? order.rider_id);
      const key = `${order.created_at}:${recipientId}`;
      const thread = followUpMessages.get(key) ?? [];
      if (method === "POST") {
        const text = typeof body.body === "string" ? body.body.trim() : "";
        if (text) {
          thread.push({ id: crypto.randomUUID(), senderId: "practice-customer", body: text, createdAt: Date.now() }, { id: crypto.randomUUID(), senderId: recipientId, body: order.stage === "Arrived" ? "Thank you. I’m waiting at your delivery point with your order." : "Your instructions are received. I’ll let you know when I arrive.", createdAt: Date.now() });
          followUpMessages.set(key, thread);
        }
        return json({ ok: true });
      }
      return json({ messages: thread });
    }
    if (/^\/v1\/orders\/[^/]+\/attention$/.test(path)) return json({ id: `practice-attention-${crypto.randomUUID()}`, settings: DEFAULT_ATTENTION_SETTINGS });
    if (path === "/v1/payments/options") return json({ card: { available: true, direct: true }, mobileMoney: { direct: true } });
    const riderProfile = /^\/v1\/orders\/([^/]+)\/applicants\/([^/]+)\/profile$/.exec(path);
    if (riderProfile) return json({ riderId: riderProfile[2], riderName: "Daniel", joinedAt: "2024-01-01T00:00:00.000Z", verified: true, vehicleInfo: "Bajaj Boxer · Sample vehicle", area: "Entebbe", stage: { name: "Kitoro", area: "Entebbe", role: "member" }, bio: "Your simulated practice rider", totalKm: 2400, avgRating: 4.9, reviewCount: 120, recommendCount: 110, completed: { total: 200, rides: 140, parcels: 30, food: 20, shopping: 10 }, reviews: [{ id: "practice-review", rating: 5, comment: "A comfortable sample journey.", recommended: true, createdAt: at() }], nextOffset: null });
    const breakdown = /^\/v1\/orders\/([^/]+)\/breakdown$/.exec(path);
    if (breakdown && method === "GET") {
      // Prefer the shared receipt so browser Practice keeps the same store groups and line totals.
      const shared = handlePracticeRequest("customer", path, method, body);
      if (shared.ok) return shared;
      const detail = await handlePracticeRequest("customer", `/v1/orders/${breakdown[1]}`, "GET", {}).json();
      const order = detail.order;
      const total = order.final_total ?? order.estimated_total ?? 0;
      const delivery = order.delivery_fee ?? total;
      return json({ items: (detail.items ?? []).map((item: { name: string; quantity: number; unit_price: number | null }) => ({ orderId: order.id, storeName: order.restaurant_name ?? order.store_name ?? null, name: item.name, quantity: item.quantity, price: item.unit_price })), itemsSubtotal: Math.max(0, total - delivery), delivery: { total: delivery, mode: "rider", pickups: [order.pickup_address ?? "Entebbe"] }, total });
    }
    if (path === "/v1/orders/bundle-candidates") return json({ orders: [] });
    if (path === "/v1/personal-wallet/status") return json({ walletType: "personal", active: true, activationAvailable: true });
    if (path === "/v1/personal-wallet/activate" && method === "POST") return json({ walletType: "personal", active: true });
    if (path === "/v1/locations") {
      if (method === "POST") { const location = { ...locations[0], ...body, id: `practice-place-${crypto.randomUUID()}` }; locations.push(location); return json({ location, id: location.id }); }
      return json({ locations });
    }
    if (path.startsWith("/v1/locations/")) {
      if (method === "DELETE") locations = locations.filter((location) => !path.endsWith(location.id));
      if (method === "PATCH" || method === "PUT") locations.forEach((location) => { if (path.endsWith(location.id)) Object.assign(location, body); });
      return json({ ok: true });
    }
    if (path === "/v1/users/me/profile") { const user = JSON.parse(window.localStorage.getItem("peebee_customer_user")!); user.name = String(body.name ?? user.name); window.localStorage.setItem("peebee_customer_user", JSON.stringify(user)); return json({ name: user.name }); }
    if (path === "/v1/users/me/profile-photo") {
      if (method === "DELETE") { practicePhoto = null; return json({ hasProfilePhoto: false }); }
      if (body.file instanceof Blob) practicePhoto = body.file;
      return json({ hasProfilePhoto: true });
    }
    if (/^\/v1\/users\/[^/]+\/photo$/.test(path) && method === "GET") {
      if (!practicePhoto) return json({ error: "not_found" }, 404);
      return new Response(practicePhoto, { headers: { "Content-Type": practicePhoto.type || "image/jpeg", "Cache-Control": "no-store" } });
    }
    if (path === "/v1/users/me/username" && method === "GET") return json({ username: practiceUsername, canEdit: true, minLength: 3, maxLength: 30 });
    if (path === "/v1/users/me/username" && method === "PATCH") {
      const next = String(body.username ?? "").trim().replace(/^@/, "").toLowerCase();
      if (!/^[a-z0-9_]{3,30}$/.test(next)) return json({ error: "invalid_username", message: "Use 3–30 letters, numbers or underscores." }, 400);
      practiceUsername = next;
      return json({ username: practiceUsername });
    }
    if (path === "/v1/users/me/username/available" && method === "GET") {
      const u = (url.searchParams.get("u") ?? "").trim().replace(/^@/, "").toLowerCase();
      if (!/^[a-z0-9_]{3,30}$/.test(u)) return json({ username: u, available: false, reason: "invalid" });
      return json({ username: u, available: true });
    }
    if (path === "/v1/users/discovery/search") return json({ message: "People search is unavailable in Practice." }, 403);
    if (path.startsWith("/v1/users/discovery/profiles/")) return json({ message: "This profile is unavailable in Practice." }, 404);
    if (path.startsWith("/v1/account-tools/contact/")) return json({ message: "Contact details cannot be changed in Practice." }, 403);
    if (path === "/v1/users/me/deletion") return json({ enabled: true, blocker: null });
    if (path === "/v1/users/me/delete") return json({ deleted: true });
    if (path === "/v1/food/signature-dishes") {
      const type = url.searchParams.get("type") ?? "restaurant";
      const dishes = PRACTICE_FOOD_RESTAURANTS.filter((restaurant) => (restaurant.business_type ?? "restaurant") === type).flatMap((restaurant) =>
        (demoFoodMenu(restaurant.id)?.categories.flatMap((category) => category.items) ?? []).filter((item) => item.signature_rank != null).slice(0, 3)
          .map((item) => ({ restaurant, item, orderCount: 0, signatureRank: item.signature_rank ?? null, hasRequiredOptions: item.options.some((option) => !!option.required) })));
      return json({ dishes: dishes.sort((a, b) => Number(b.restaurant.is_open) - Number(a.restaurant.is_open) || (a.signatureRank ?? 99) - (b.signatureRank ?? 99)).slice(0, 12) });
    }
    if (path === "/v1/food/nearby-items") return json({ items: PRACTICE_FOOD_RESTAURANTS.flatMap((restaurant) => (demoFoodMenu(restaurant.id)?.categories.flatMap((category) => category.items) ?? []).slice(0, 3).map((item) => ({ id: item.id, restaurantId: restaurant.id, restaurantName: restaurant.name, businessType: restaurant.business_type, name: item.name, description: item.description, price: item.price, from: false, photoKey: item.photo_key, updatedAt: item.updated_at, isFeatured: true, prepTimeMinutes: item.prep_time_minutes, badge: item.badge ?? null, categoryName: "Popular", distanceKm: 1.2, isDemo: true }))), located: true, radiusKm: 10 });
    if (path === "/v1/wallet/provider-wallets") return json({ wallets: [{ providerType: "work", providerId: "practice-provider", label: "Sample work earnings", balance: providerBalance }], environment: "sandbox" });
    if (path === "/v1/wallet/provider-transfers") { const amount = Number(body.amount); if (!Number.isSafeInteger(amount) || amount <= 0 || amount > providerBalance) return new Response(JSON.stringify({ message: "Check the amount against your sample earnings." }), { status: 400 }); providerBalance -= amount; practiceWalletRefund(amount, "Sample earnings transfer"); return json({ transferId: `practice-transfer-${Date.now()}`, amount, providerBalance, personalBalance: practiceWalletBalance() }); }
    if (path === "/v1/wallet/topups" && method === "GET") return json({ topups });
    if (path === "/v1/wallet/topup" && method === "POST") {
      const amount = Number(body.amount);
      const attempt = typeof body.attemptKey === "string" ? body.attemptKey : null;
      const existing = attempt ? topupAttempts.get(attempt) : undefined;
      if (existing) return json({ topupId: existing.id, status: existing.status, network: null, replay: true });
      if (!Number.isSafeInteger(amount) || amount <= 0) return json({ error: "invalid_amount", message: "Enter a sample top-up amount." }, 400);
      const topup = { id: `practice-topup-${topups.length + 1}`, amount, method: body.method === "card" ? "card" as const : "mobile_money" as const, status: "pending" as const, created_at: at() };
      topups.unshift(topup);
      if (attempt) topupAttempts.set(attempt, topup);
      return json({ topupId: topup.id, status: topup.status, network: null });
    }
    const topupCheck = /^\/v1\/wallet\/topups\/([^/]+)\/refresh$/.exec(path);
    if (topupCheck && method === "GET") {
      const topup = topups.find(({ id }) => id === topupCheck[1]);
      if (!topup) return json({ error: "not_found", message: "Sample top-up not found." }, 404);
      if (topup.status === "pending") {
        practiceWalletTopup(topup.amount);
        topup.status = "successful";
      }
      return json({ topup });
    }
    if (path === "/v1/wallet/withdrawals" && method === "GET") return json({ enabled: true, cash: practiceWalletBalance(), locked: 0, allowed: practiceWalletBalance(), lockDays: 0, minAmount: 1000, withdrawals });
    if (path === "/v1/wallet/withdraw" && method === "POST") {
      const amount = Number(body.amount);
      const attempt = typeof body.attemptKey === "string" ? body.attemptKey : null;
      const existing = attempt ? withdrawalAttempts.get(attempt) : undefined;
      if (existing) return json({ id: existing.id, status: existing.status });
      if (!Number.isSafeInteger(amount) || amount < 1000 || !practiceWalletSpend(amount, "Sample withdrawal")) {
        return json({ error: "invalid_amount", message: "Enter an amount of at least UGX 1,000 covered by your practice balance." }, 400);
      }
      const withdrawal = { id: `practice-withdrawal-${withdrawals.length + 1}`, amount, status: "pending" as const, msisdn: "0700000000", review_reason: null, created_at: at() };
      withdrawals.unshift(withdrawal);
      if (attempt) withdrawalAttempts.set(attempt, withdrawal);
      return json({ id: withdrawal.id, status: withdrawal.status });
    }
    const withdrawalCheck = /^\/v1\/wallet\/withdrawals\/([^/]+)\/refresh$/.exec(path);
    if (withdrawalCheck && method === "GET") {
      const withdrawal = withdrawals.find(({ id }) => id === withdrawalCheck[1]);
      if (!withdrawal) return json({ error: "not_found", message: "Sample withdrawal not found." }, 404);
      withdrawal.status = "successful";
      return json({ withdrawal });
    }
    if (path === "/v1/wallet/alerts" || path === "/v1/wallet/alerts/read") return json({ alerts: [{ id: "practice-wallet-alert", event: "received", title: "Practice credit received", body: "Your sample wallet is ready to explore.", amount: 2000000, counterpartName: "Practice", accountName: "Personal", reference: "PRACTICE", createdAt: at() }], ok: true });
    if (path === "/v1/work/laundry/catalog") return json({ items: laundryItems, packages: laundryPackages, settings: { pricing: laundry.pricing, offer: { minPercent: laundry.offerMinPercent, maxPercent: laundry.offerMaxPercent, stepUgx: laundry.offerStepUgx }, tips: { freeEnabled: laundry.tipFreeEnabled, conditionalEnabled: laundry.tipConditionalEnabled, maxUgx: laundry.tipMaxUgx, stepUgx: laundry.offerStepUgx, ontimeHours: laundry.tipOntimeHours }, rides: { pickupPayer: laundry.ridePayerPickup, deliveryPayer: laundry.ridePayerDelivery, splitCustomerPercent: laundry.rideSplitCustomerPercent }, overageUgxPerLb: laundry.overageUgxPerLb } });
    if (path === "/v1/work/laundry/quote") return json(laundryQuote(body));
    if (path === "/v1/work/laundry/orders") {
      const quote = laundryQuote(body);
      const booked = await handlePracticeRequest("customer", "/v1/work/jobs", "POST", { ...body, serviceId: "wsv_laundry_wash_kg", quantity: 1, details: "Practice laundry order" }).json();
      return json({ ...booked, totalUgx: quote.customerTotalUgx });
    }
    const workPath = /^\/v1\/work\/jobs\/([^/]+)(?:\/(.*))?$/.exec(path);
    if (workPath) {
      const jobId = workPath[1];
      if (workPath[2] === "messages") {
        const list = workMessages.get(jobId) ?? [{ id: "practice-provider-message", from: "provider" as const, senderName: "Ruth", body: "Hello! I have received your sample booking.", createdAt: at() }];
        if (method === "POST") { const message: WorkMessage = { id: `practice-message-${crypto.randomUUID()}`, from: "customer", body: String(body.body ?? ""), createdAt: at() }; workMessages.set(jobId, [...list, message]); return json({ message }); }
        return json({ messages: list });
      }
      if (method === "GET" && !workPath[2]) {
        const upstream = await handlePracticeRequest("customer", path, method, body, url.searchParams);
        const result = await upstream.json() as { job?: WorkJob; actions: string[]; offers?: unknown[]; timeline?: unknown[] };
        // Keep the upstream status: a missing job is a 404, and turning it into a 200 made the job page crash on deep links.
        if (!upstream.ok || !result.job) return json(result, upstream.ok ? 404 : upstream.status);
        const job = result.job;
        if ((job.status === "booked" || job.status === "in_progress") && !workProgress.has(job.id)) workProgress.set(job.id, Date.now());
        const age = Date.now() - (workProgress.get(job.id) ?? Date.now());
        if (job.status === "booked" && age >= 8000) { job.status = "in_progress"; job.startedAt = at(); }
        if (job.status === "in_progress" && age >= 16000) { job.status = "completed"; job.completedAt = at(); }
        if (job.status === "completed") result.actions = ["confirm", "report_problem"];
        const saved = JSON.parse(window.localStorage.getItem("peebee_practice_work_v1") ?? '{"jobs":[]}') as { jobs: WorkJob[] };
        saved.jobs = saved.jobs.map((entry) => entry.id === job.id ? job : entry);
        window.localStorage.setItem("peebee_practice_work_v1", JSON.stringify(saved));
        return json({ ...result, job, offers: result.offers ?? [], timeline: result.timeline ?? [{ action: "booked", actor_kind: "customer", created_at: job.createdAt }] });
      }
    }
    if (path.startsWith("/v1/support-chat")) {
      if (path.endsWith("/config")) return json({ live: true, aiEnabled: true, humanEnabled: true, availability });
      if (path.endsWith("/resume") || path === "/v1/support-chat") return json({ id: "practice-support", secret: "practice-secret", status: supportStatus });
      if (path.endsWith("/handoff")) { supportStatus = "human"; messages.push({ id: messages.length + 1, from: "agent", text: "Hello, I am Sarah, your simulated support agent. How can I help?", agentName: "Sarah", at: at() }); }
      if (path.endsWith("/end")) supportStatus = "ai";
      if (path.endsWith("/messages") && method === "POST") {
        messages.push({ id: messages.length + 1, from: "user", text: String(body.text ?? ""), at: at() });
        messages.push({ id: messages.length + 1, from: supportStatus === "human" ? "agent" : "ai", text: "This is a simulated support conversation. Your sample request is received; you can review your order, try a payment again, or continue exploring the app.", at: at(), agentName: supportStatus === "human" ? "Sarah" : undefined });
      }
      return json({ status: supportStatus, agentName: supportStatus === "human" ? "Sarah" : null, position: null, availability, messages: messages.filter((entry) => entry.id > Number(url.searchParams.get("after") ?? 0)) });
    }
    return null;
  };
}
