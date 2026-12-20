import { DEFAULT_STAY_SETTINGS, quoteStayWindow, stayEatInstant, spaceBookingStart, spaceBookingTerms, spacesDefaults } from "@peebee/shared";
import type {
  Cluster,
  HostStayListing,
  Reservation,
  Space,
  StayBlock,
  StayCheckoutTarget,
  StayQuote,
  StaySelection,
  Values,
} from "@peebee/shared";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

const DEMO_PHOTOS: Record<string, string> = {
  stay_kololo: "/spaces-demo/stay_kololo.webp",
  stay_entebbe: "/spaces-demo/stay_entebbe.webp",
  home_bugolobi: "/spaces-demo/home_bugolobi.webp",
  home_ntinda: "/spaces-demo/home_ntinda.webp",
  office_nakasero: "/spaces-demo/office_nakasero.webp",
  office_kololo: "/spaces-demo/office_kololo.webp",
  storage_ntinda: "/spaces-demo/storage_ntinda.webp",
  storage_bweyogerere: "/spaces-demo/storage_bweyogerere.webp",
};

export const DEMO_STAY_PHOTOS: Record<string, string> = {
  stay_kololo_acacia: DEMO_PHOTOS.stay_kololo,
  stay_entebbe_lake: DEMO_PHOTOS.stay_entebbe,
  stay_jinja_veranda: DEMO_PHOTOS.stay_entebbe,
};

function hex20(seed: number): string {
  const base = (Date.now().toString(16) + seed.toString(16) + "a1b2c3d4e5f60718293a").replace(/[^0-9a-f]/g, "");
  return base.slice(0, 20).padEnd(20, "0");
}

function parseStaySelection(value: unknown): StaySelection | null {
  if (typeof value !== "object" || value === null) return null;
  const { mode, arrival, departure, time, hours, guests, extras } = value as Record<string, unknown>;
  if ((mode !== "hourly" && mode !== "nightly") || typeof arrival !== "string" || typeof departure !== "string"
    || stayEatInstant(arrival, "00:00") == null || stayEatInstant(departure, "00:00") == null
    || (time !== undefined && (typeof time !== "string" || stayEatInstant(arrival, time) == null))
    || (hours !== undefined && (typeof hours !== "number" || !Number.isInteger(hours) || hours < 1 || hours > 24))
    || typeof guests !== "number" || !Number.isInteger(guests) || guests < 1 || guests > 50
    || !Array.isArray(extras) || extras.length > 12 || !extras.every((item) => Number.isInteger(item) && item >= 0 && item <= 11)) return null;
  return { mode, arrival, departure, time, hours, guests, extras };
}

type DemoStayHold = { target: StayCheckoutTarget; listingId: string; blockedUntil: number };

function seedStays(): HostStayListing[] {
  return [
    {
      id: "stay_kololo_acacia",
      title: "Acacia Garden Studio",
      area: "Kampala",
      capacity: 2,
      hourlyUgx: 45_000,
      nightlyUgx: 180_000,
      minimumHours: 3,
      checkIn: "14:00",
      checkOut: "11:00",
      bufferMinutes: 60,
      weeklyDiscountPercent: 10,
      monthlyDiscountPercent: 20,
      extras: [
        { label: "Entebbe airport transfer", unit: "booking", priceUgx: 80_000 },
        { label: "Late check-out", unit: "booking", priceUgx: 35_000 },
      ],
      status: "published",
    },
    {
      id: "stay_entebbe_lake",
      title: "Lakeside Courtyard Suite",
      area: "Entebbe",
      capacity: 4,
      hourlyUgx: 60_000,
      nightlyUgx: 260_000,
      minimumHours: 3,
      checkIn: "14:00",
      checkOut: "11:00",
      bufferMinutes: 60,
      weeklyDiscountPercent: 12,
      monthlyDiscountPercent: 22,
      extras: [
        { label: "Breakfast basket", unit: "guest", priceUgx: 25_000 },
        { label: "Airport pickup", unit: "booking", priceUgx: 50_000 },
      ],
      status: "published",
    },
    {
      id: "stay_jinja_veranda",
      title: "Nile Breeze Retreat",
      area: "Jinja",
      capacity: 3,
      hourlyUgx: null,
      nightlyUgx: 210_000,
      minimumHours: 3,
      checkIn: "14:00",
      checkOut: "11:00",
      bufferMinutes: 60,
      weeklyDiscountPercent: 10,
      monthlyDiscountPercent: 18,
      extras: [{ label: "Mid-stay cleaning", unit: "booking", priceUgx: 30_000 }],
      status: "published",
    },
  ];
}

function seedSpaces(): Space[] {
  return [
    {
      id: "sp_home_bugolobi",
      cluster: "homes",
      status: "verified",
      revision: 1,
      data: {
        title: "Bugolobi 2-Bedroom Terrace Apartment",
        description: "Bright 2-bedroom terrace apartment with sunny balcony, fitted kitchen, and quiet compound.",
        photos: "Living room:home_bugolobi\nCompound view:home_ntinda",
        house_rules: "Quiet hours after 10 PM. No unauthorised subletting.",
        district: "Kampala",
        division: "Nakawa",
        parish: "Bugolobi",
        zone: "Bandali Rise",
        public_radius_meters: "350",
        power_tier: "solar_inverter_backup",
        internet_tier: "100 Mbps Fibre ready",
        water_reserve: "5,000L rooftop tank",
        security_tier: "24/7 askari + electric fence",
        pricing_currency: "UGX",
        is_efris_ready: "yes",
        rate: "1850000",
        unit: "month",
        furnishing: "furnished",
        sleeping: "complete_bedding",
        kitchen: "full_kitchenware_and_cutlery",
        bath: "starter_kit",
        yaka: "independent_prepaid",
        water_billing: "Independent NWSC meter",
        garbage_security: "Included in rent",
        internet: "active_wifi_tenant_tops_up",
        cleaning: "tenant",
        move_out_cleaning: "100000",
        minimum_months: "3",
        deposit: "1850000",
      },
    },
    {
      id: "sp_home_ntinda",
      cluster: "homes",
      status: "verified",
      revision: 1,
      data: {
        title: "Ntinda 3-Bedroom Family Duplex",
        description: "Spacious unfurnished family duplex in a paved gated compound with landscaped lawn and parking for 2 cars.",
        photos: "Exterior & compound:home_ntinda\nInterior sample:home_bugolobi",
        house_rules: "Family residential use. Pets allowed with owner approval.",
        district: "Kampala",
        division: "Nakawa",
        parish: "Ntinda",
        zone: "Ministers Village",
        public_radius_meters: "400",
        power_tier: "standby_generator",
        internet_tier: "Fibre to the home",
        water_reserve: "10,000L reserve tank",
        security_tier: "24/7 guard + CCTV gate",
        pricing_currency: "UGX",
        is_efris_ready: "yes",
        rate: "2400000",
        unit: "month",
        furnishing: "unfurnished",
        sleeping: "no_bed",
        kitchen: "empty_fitted",
        bath: "fixtures_only",
        yaka: "independent_prepaid",
        water_billing: "Independent NWSC meter",
        garbage_security: "UGX 50,000 / month",
        internet: "fibre_ready_tenant_activates",
        cleaning: "tenant",
        move_out_cleaning: "120000",
        minimum_months: "6",
        deposit: "2400000",
      },
    },
    {
      id: "sp_office_nakasero",
      cluster: "offices",
      status: "verified",
      revision: 1,
      data: {
        title: "Nakasero Executive Boardroom & Suite",
        description: "Glass-partitioned private office suite and 10-seat boardroom overlooking Kampala hills.",
        photos: "Boardroom & suite:office_nakasero\nLounge desks:office_kololo",
        house_rules: "Business hours 07:00–20:00 EAT. Reception signs in guests.",
        district: "Kampala",
        division: "Central",
        parish: "Nakasero",
        zone: "Lumumba Avenue",
        public_radius_meters: "250",
        power_tier: "standby_generator",
        internet_tier: "150 Mbps dedicated fibre",
        water_reserve: "Building borehole + NWSC",
        security_tier: "24/7 reception + access cards",
        pricing_currency: "UGX",
        is_efris_ready: "yes",
        rate: "180000",
        format: "private_suite",
        unit: "day",
        sqm: "65",
        seats: "10",
        fibre_mbps: "150",
        cooling: "air_conditioned",
        security_24h: "yes",
        access_hours: "07:00 – 20:00 EAT",
        parking_slots: "3",
        projector: "40000",
        refreshments: "25000",
        extra_hour: "30000",
      },
    },
    {
      id: "sp_office_kololo",
      cluster: "offices",
      status: "verified",
      revision: 1,
      data: {
        title: "Kololo Creative Coworking Studio",
        description: "Sunlit open-plan oak desks, fast fibre, backup solar inverter, and specialty coffee bar.",
        photos: "Coworking desks:office_kololo\nMeeting room:office_nakasero",
        house_rules: "Use phone booths for long calls.",
        district: "Kampala",
        division: "Central",
        parish: "Kololo",
        zone: "Acacia Road",
        public_radius_meters: "300",
        power_tier: "solar_inverter_backup",
        internet_tier: "100 Mbps symmetric fibre",
        water_reserve: "Filtered dispenser + NWSC",
        security_tier: "24/7 guard + keycard",
        pricing_currency: "UGX",
        is_efris_ready: "yes",
        rate: "45000",
        format: "hot_desk",
        unit: "day",
        sqm: "120",
        seats: "24",
        fibre_mbps: "100",
        cooling: "air_conditioned",
        security_24h: "yes",
        access_hours: "07:30 – 19:30 EAT",
        parking_slots: "8",
        projector: "20000",
        refreshments: "15000",
        extra_hour: "10000",
      },
    },
    {
      id: "sp_storage_ntinda",
      cluster: "storage",
      status: "verified",
      revision: 1,
      data: {
        title: "Ntinda Vault Dry Self-Storage",
        description: "Clean, dry lockable indoor steel rooms with 24/7 CCTV, loading bay, and Peebee vetted pickup.",
        photos: "Storage units:storage_ntinda",
        house_rules: "Permitted dry goods only. Photo handover required on drop-off and pick-up.",
        district: "Kampala",
        division: "Nakawa",
        parish: "Ntinda",
        zone: "Ntinda Industrial Area",
        public_radius_meters: "300",
        power_tier: "solar_inverter_backup",
        internet_tier: "On-site CCTV telemetry",
        water_reserve: "Fire suppression compliant",
        security_tier: "24/7 armed guard + CCTV",
        pricing_currency: "UGX",
        is_efris_ready: "yes",
        rate: "140000",
        environment: "dry_ambient",
        unit: "month",
        capacity_unit: "full_room",
        capacity: "12",
        temperature_range: "18°C – 26°C ambient",
        monitoring: "Daily humidity log",
        security_24h: "yes",
        cctv: "yes",
        locks: "Dual padlock + tamper seal",
        access_hours: "07:00 – 19:00 EAT",
      },
    },
    {
      id: "sp_storage_bweyogerere",
      cluster: "storage",
      status: "verified",
      revision: 1,
      data: {
        title: "Bweyogerere Cold-Chain & Pallet Hub",
        description: "Temperature-controlled chilled racks for produce, dairy, and medical supplies with backup generator.",
        photos: "Cold-chain warehouse:storage_bweyogerere",
        house_rules: "Sealed crates or wrapped pallets only. Temperature logged at handover.",
        district: "Wakiso",
        division: "Kira",
        parish: "Bweyogerere",
        zone: "Industrial Park",
        public_radius_meters: "500",
        power_tier: "standby_generator",
        internet_tier: "Live cold-chain telemetry",
        water_reserve: "Wash-down bay",
        security_tier: "24/7 perimeter + CCTV",
        pricing_currency: "UGX",
        is_efris_ready: "yes",
        rate: "95000",
        environment: "chilled_refrigerated",
        unit: "week",
        capacity_unit: "pallet_rack",
        capacity: "40",
        temperature_range: "2°C – 8°C chilled",
        monitoring: "Continuous digital logger",
        security_24h: "yes",
        cctv: "yes",
        locks: "Keycard cold bay",
        access_hours: "06:00 – 21:00 EAT",
      },
    },
  ];
}

function seedBookings(): Reservation[] {
  const now = Date.now();
  const day = 86_400_000;
  return [
    {
      id: "sb_10000000000000000001",
      cluster: "homes",
      title: "Bugolobi 2-Bedroom Terrace Apartment",
      status: "accepted",
      role: "customer",
      starts: now + 5 * day,
      ends: now + 95 * day,
      detail: {
        environment: "live",
        currency: "UGX",
        total: "200000",
        deposit: "50000",
        included_platform_fee: "14000",
        unit: "month",
        units: "3",
        kind: "booking",
      },
      events: [
        {
          id: "ev_home_req",
          kind: "chat",
          mine: false,
          recorded_at: new Date(now - 3_600_000).toISOString().slice(0, 16).replace("T", " "),
          payload: { message: "Welcome! Your dates are open. Tap Review payment to confirm." },
        },
      ],
    },
    {
      id: "sb_10000000000000000002",
      cluster: "storage",
      title: "Ntinda Vault Dry Self-Storage",
      status: "confirmed",
      role: "customer",
      starts: now - 3 * day,
      ends: now + 27 * day,
      detail: {
        environment: "live",
        currency: "UGX",
        total: "140000",
        deposit: "0",
        included_platform_fee: "9800",
        unit: "month",
        units: "1",
        kind: "booking",
      },
      access: {
        gate_code: "Gate B · Bay 14 (Demo)",
        instructions: "Present booking ID at Ntinda Industrial security desk.",
      },
      events: [
        {
          id: "ev_storage_pay",
          kind: "payment",
          mine: true,
          recorded_at: new Date(now - 3 * day).toISOString().slice(0, 16).replace("T", " "),
          payload: { method: "Wallet", amount: "140000", deposit: "0" },
        },
        {
          id: "ev_storage_intake",
          kind: "intake",
          mine: true,
          confirmed_at: new Date(now - 2 * day).toISOString().slice(0, 16).replace("T", " "),
          recorded_at: new Date(now - 2 * day).toISOString().slice(0, 16).replace("T", " "),
          payload: { count: "6 boxes", condition: "Dry & sealed", temperature: "22C", photo: "storage_ntinda" },
        },
      ],
    },
    {
      id: "sb_10000000000000000003",
      cluster: "offices",
      title: "Nakasero Executive Boardroom & Suite",
      status: "confirmed",
      role: "customer",
      starts: now + 2 * day,
      ends: now + 3 * day,
      detail: {
        environment: "live",
        currency: "UGX",
        total: "220000",
        deposit: "0",
        included_platform_fee: "15400",
        unit: "day",
        units: "1",
        kind: "booking",
      },
      access: {
        reception: "Floor 4, Lumumba Avenue (Demo)",
        wifi: "Peebee-Nakasero-5G",
      },
      events: [
        {
          id: "ev_office_pay",
          kind: "payment",
          mine: true,
          recorded_at: new Date(now - 7_200_000).toISOString().slice(0, 16).replace("T", " "),
          payload: { method: "Wallet", amount: "220000", deposit: "0" },
        },
      ],
    },
  ];
}

export function createSpacesSimulation({ now = Date.now }: { now?: () => number } = {}) {
  let seq = 10;
  const stays = seedStays();
  const stayBlocks = new Map<string, StayBlock[]>([
    [
      "stay_kololo_acacia",
      [
        {
          id: "blk_demo_1",
          startsAt: now() + 10 * 86_400_000,
          endsAt: now() + 12 * 86_400_000,
        },
      ],
    ],
  ]);
  const stayCheckouts = new Map<string, DemoStayHold>();
  const stayRequests = new Map<string, { request: string; id: string }>();
  const practiceStayFee = (total: number) => Math.round(total * DEFAULT_STAY_SETTINGS.hostFeeBps / 10_000);
  const viewStay = (hold: DemoStayHold): StayCheckoutTarget => {
    const status = hold.target.status === "held" && hold.target.holdUntil <= now() ? "expired" : hold.target.status;
    return { ...hold.target, status, paymentAvailable: status === "held" || status === "confirmed" };
  };
  function stayConflict(listingId: string, startsAt: number, blockedUntil: number) {
    const overlaps = (start: number, end: number) => start < blockedUntil && end > startsAt;
    const blocks = stayBlocks.get(listingId) ?? [];
    return blocks.some(b => overlaps(b.startsAt, b.endsAt)) || [...stayCheckouts.values()].some(hold => {
      const target = viewStay(hold);
      return hold.listingId === listingId && (target.status === "held" || target.status === "confirmed")
        && overlaps(target.quote.startsAt, hold.blockedUntil);
    });
  }
  const spaces = seedSpaces();
  const mySpaces: Space[] = [
    { ...spaces[0], status: "verified" },
    { ...spaces[2], status: "verified" },
  ];
  const bookings = seedBookings();
  const spaceRequests = new Map<string, { fingerprint: string; id: string }>();
  const practiceTerms = spacesDefaults;
  const uploadedMedia = new Map<string, string>(Object.entries(DEMO_PHOTOS));

  return function handle(url: URL, method: string, body: Record<string, unknown>): Response | null {
    const p = url.pathname;

    // --- STAY ENDPOINTS ---
    if (p === "/v1/stay/listings" && method === "GET") {
      const area = (url.searchParams.get("area") ?? "").trim();
      const published = stays.filter((s) => s.status === "published" && (!area || s.area === area));
      return json({ listings: published });
    }

    const stayQuoteMatch = p.match(/^\/v1\/stay\/listings\/([^/]+)\/quote$/);
    if (stayQuoteMatch && method === "POST") {
      const listing = stays.find((s) => s.id === decodeURIComponent(stayQuoteMatch[1]) && s.status === "published");
      if (!listing) return json({ error: "stay_not_found", message: "That stay is not available." }, 404);
      const selection = parseStaySelection(body);
      const quote = selection && quoteStayWindow(listing, selection, now());
      if (!quote) return json({ error: "invalid_stay", message: "Choose a valid stay window and eligible extras." }, 400);
      if (stayConflict(listing.id, quote.startsAt, quote.endsAt + listing.bufferMinutes * 60_000)) {
        return json({ error: "stay_unavailable", message: "That time is already taken. Try another window." }, 409);
      }
      return json({ quote });
    }

    if (p === "/v1/stay/checkout-capabilities" && method === "GET") {
      return json({ checkoutReviewEnabled: true });
    }

    const stayCheckoutCreateMatch = p.match(/^\/v1\/stay\/listings\/([^/]+)\/checkout$/);
    if (stayCheckoutCreateMatch && method === "POST") {
      const listingId = decodeURIComponent(stayCheckoutCreateMatch[1]);
      const { requestKey, acceptedAmountUgx } = body;
      const selection = parseStaySelection(body.selection);
      if (typeof requestKey !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestKey)
        || typeof acceptedAmountUgx !== "number" || !Number.isSafeInteger(acceptedAmountUgx) || acceptedAmountUgx <= 0 || !selection) {
        return json({ error: "invalid_stay_checkout", message: "Check the stay details and price." }, 400);
      }
      const request = JSON.stringify({ listingId, acceptedAmountUgx, selection });
      const previous = stayRequests.get(requestKey);
      if (previous) {
        if (previous.request !== request) return json({ error: "stay_checkout_request_conflict", message: "Start a new checkout for changed stay details." }, 409);
        const hold = stayCheckouts.get(previous.id);
        if (hold) return json({ checkout: viewStay(hold) });
      }
      const listing = stays.find((s) => s.id === listingId && s.status === "published");
      if (!listing) return json({ error: "stay_not_found", message: "That stay is not available." }, 404);
      const quote = quoteStayWindow(listing, selection, now());
      if (!quote) return json({ error: "invalid_stay", message: "Choose a valid stay window and eligible extras." }, 400);
      if (quote.totalUgx !== acceptedAmountUgx) return json({ error: "stay_price_changed", message: "The price changed. Check the latest quote before continuing." }, 409);
      const blockedUntil = quote.endsAt + listing.bufferMinutes * 60_000;
      if (stayConflict(listingId, quote.startsAt, blockedUntil)) return json({ error: "stay_unavailable", message: "That time is already taken. Try another window." }, 409);
      if ([...stayCheckouts.values()].some(hold => viewStay(hold).status === "held")) {
        return json({ error: "stay_checkout_changed", message: "Return to your current checkout or release that hold first." }, 409);
      }
      const id = `staybk_${hex20(++seq)}`;
      const target: StayCheckoutTarget = {
        kind: "stay", id, title: listing.title, quote, currency: "UGX",
        holdUntil: Math.min(now() + DEFAULT_STAY_SETTINGS.checkoutHoldMinutes * 60_000, quote.startsAt),
        status: "held", paymentAvailable: true,
      };
      stayCheckouts.set(id, { target, listingId, blockedUntil });
      stayRequests.set(requestKey, { request, id });
      return json({ checkout: target }, 201);
    }

    const stayCheckoutMatch = p.match(/^\/v1\/stay\/checkout\/([^/]+)$/);
    if (stayCheckoutMatch) {
      const id = decodeURIComponent(stayCheckoutMatch[1]);
      const hold = stayCheckouts.get(id);
      if (!hold) return json({ error: "stay_checkout_not_found", message: "This Stay checkout was not found." }, 404);
      if (method === "GET") return json({ checkout: viewStay(hold) });
      if (method === "DELETE") {
        if (viewStay(hold).status === "held") hold.target.status = "released";
        return json({ ok: true });
      }
    }

    if (p === "/v1/stay/host/listings" && method === "GET") {
      return json({ listings: stays, hostFeeBps: 700 });
    }

    if (p === "/v1/stay/host/listings" && method === "POST") {
      const hourlyUgx = body.hourlyUgx ? Number(body.hourlyUgx) : null;
      const nightlyUgx = body.nightlyUgx ? Number(body.nightlyUgx) : null;
      const unit: "hour" | "night" = nightlyUgx != null ? "night" : "hour";
      const base = nightlyUgx ?? hourlyUgx ?? 100_000;
      const feeUgx = Math.round(base * 0.07);
      const created: HostStayListing = {
        id: `stay_demo_${++seq}`,
        title: String(body.title ?? "New Stay"),
        area: (body.area as HostStayListing["area"]) ?? "Kampala",
        capacity: Number(body.capacity ?? 2),
        hourlyUgx,
        nightlyUgx,
        minimumHours: Number(body.minimumHours ?? 3),
        checkIn: String(body.checkIn ?? "14:00"),
        checkOut: String(body.checkOut ?? "11:00"),
        bufferMinutes: Number(body.bufferMinutes ?? 60),
        weeklyDiscountPercent: Number(body.weeklyDiscountPercent ?? 0),
        monthlyDiscountPercent: Number(body.monthlyDiscountPercent ?? 0),
        extras: Array.isArray(body.extras) ? (body.extras as HostStayListing["extras"]) : [],
        status: "draft",
      };
      stays.unshift(created);
      return json({
        listing: created,
        ratePreview: { base, hostFeeBps: 700, feeUgx, hostNetUgx: base - feeUgx, unit },
      });
    }

    const stayBlocksMatch = p.match(/^\/v1\/stay\/host\/listings\/([^/]+)\/blocks$/);
    if (stayBlocksMatch) {
      const id = decodeURIComponent(stayBlocksMatch[1]);
      if (method === "GET") return json({ blocks: stayBlocks.get(id) ?? [] });
      if (method === "POST") {
        const startsAt = stayEatInstant(String(body.startDate ?? ""), String(body.startTime ?? ""));
        const endsAt = stayEatInstant(String(body.endDate ?? ""), String(body.endTime ?? ""));
        if (startsAt == null || endsAt == null || startsAt <= now() || endsAt <= startsAt) {
          return json({ error: "invalid_stay", message: "Choose a valid future block." }, 400);
        }
        if (stayConflict(id, startsAt, endsAt)) return json({ error: "stay_unavailable", message: "That time is already taken." }, 409);
        const block: StayBlock = { id: `blk_${++seq}`, startsAt, endsAt };
        const current = stayBlocks.get(id) ?? [];
        current.push(block);
        stayBlocks.set(id, current);
        return json({ block });
      }
    }

    const stayBlockDelMatch = p.match(/^\/v1\/stay\/host\/listings\/([^/]+)\/blocks\/([^/]+)$/);
    if (stayBlockDelMatch && method === "DELETE") {
      const id = decodeURIComponent(stayBlockDelMatch[1]);
      const blockId = decodeURIComponent(stayBlockDelMatch[2]);
      stayBlocks.set(
        id,
        (stayBlocks.get(id) ?? []).filter((b) => b.id !== blockId),
      );
      return json({ ok: true });
    }

    // --- SPACES ENDPOINTS ---
    if (!p.startsWith("/v1/spaces")) return null;

    if (p === "/v1/spaces" && method === "GET") {
      const cluster = url.searchParams.get("cluster");
      return json(cluster ? spaces.filter((s) => s.cluster === cluster) : spaces);
    }

    if (p === "/v1/spaces/mine" && method === "GET") {
      return json(mySpaces);
    }

    if (p === "/v1/spaces" && method === "POST") {
      const cluster = (body.cluster as Cluster) ?? "homes";
      const data = (body.data as Values) ?? {};
      const privateData = (body.privateData as Values) ?? {};
      const status = body.draft ? "draft" : "pending_verification";
      const existingIdx = body.id ? mySpaces.findIndex((s) => s.id === body.id) : -1;
      const item: Space = {
        id: existingIdx >= 0 ? mySpaces[existingIdx].id : `sp_mine_${++seq}`,
        cluster,
        status,
        revision: existingIdx >= 0 ? mySpaces[existingIdx].revision + 1 : 1,
        data,
        privateData,
      };
      if (existingIdx >= 0) mySpaces[existingIdx] = item;
      else mySpaces.unshift(item);
      return json(item);
    }

    if (p === "/v1/spaces/media" && method === "POST") {
      const id = `media_${++seq}`;
      if (typeof body.image === "string") uploadedMedia.set(id, body.image);
      return json({ id });
    }

    const mediaMatch = p.match(/^\/v1\/spaces\/media\/([^/]+)(?:\/private)?$/);
    if (mediaMatch && method === "GET") {
      const key = decodeURIComponent(mediaMatch[1]);
      const src = uploadedMedia.get(key) ?? DEMO_PHOTOS[key] ?? DEMO_PHOTOS.home_bugolobi;
      return json(src);
    }

    if (p === "/v1/spaces/bookings" && method === "GET") {
      return json(bookings);
    }

    if (p === "/v1/spaces/bookings" && method === "POST") {
      const space = spaces.find((s) => s.id === body.space);
      if (!space || space.cluster === "stay") return json({ error: "not_found", message: "Space not found." }, 404);
      const kind = body.kind;
      const viewing = kind === "viewing";
      const starts = spaceBookingStart(String(body.start ?? ""));
      const units = Number(body.units);
      const quantity = Number(body.quantity ?? 1);
      const extra = Number(body.extra ?? 0);
      const home = space.cluster === "homes";
      const office = space.cluster === "offices";
      const storage = space.cluster === "storage";
      const data = space.data;
      if ((kind !== "booking" && !viewing) || !Number.isFinite(starts) || starts <= Date.now()
        || !Number.isInteger(units) || units < 1 || !Number.isInteger(quantity) || quantity < 1
        || !Number.isInteger(extra) || extra < 0 || (viewing && !home)
        || (home && !viewing && units < Number(data.minimum_months))
        || (storage && (!body.category || body.permitted !== "yes" || quantity > Number(data.capacity)))
        || (body.kit && (!home || viewing || data.furnishing === "furnished")) || (office && !!body.company !== !!body.tin)) {
        return json({ error: "terms", message: "Check the start, minimum term, company details and permitted goods." }, 400);
      }
      const details = { kind, units, quantity, extra, projector: body.projector === "yes" ? "yes" : undefined, refreshments: body.refreshments === "yes" ? "yes" : undefined };
      const fingerprint = JSON.stringify([space.id, starts, details, body.category, body.kit, body.company, body.tin]);
      const requestKey = typeof body.requestKey === "string" ? body.requestKey : undefined;
      const previous = requestKey ? spaceRequests.get(requestKey) : undefined;
      if (previous) return previous.fingerprint === fingerprint
        ? json({ id: previous.id })
        : json({ error: "booking_request_conflict", message: "Start a new request for different booking details." }, 409);
      const { end, periodRate, base, deposit, projector, refreshments, extraHours, subtotal, fee, total, unit } =
        spaceBookingTerms(space.cluster, data, details, starts, practiceTerms, 1);
      if (!Number.isSafeInteger(end) || end <= starts || !Number.isSafeInteger(total) || !Number.isSafeInteger(subtotal * practiceTerms.feeBps)) {
        return json({ error: "range", message: "Check the dates and quantities." }, 400);
      }
      const created: Reservation = {
        id: `sb_${hex20(++seq)}`, cluster: space.cluster, title: data.title, status: "requested", role: "customer", starts, ends: end,
        detail: {
          environment: "practice", currency: data.pricing_currency || "UGX",
          total: String(total), base: String(base), deposit: String(deposit), period_rate: String(periodRate),
          included_platform_fee: String(fee), unit: viewing ? "viewing" : unit, units: String(viewing ? 1 : units),
          quantity: String(storage ? quantity : 1), projector: String(projector), refreshments: String(refreshments), extra_hours: String(extraHours), kind,
          ...(body.kit ? { kit: String(body.kit) } : {}),
        },
        events: [{
          id: `ev_${++seq}`, kind: "chat", mine: false,
          recorded_at: new Date().toISOString().slice(0, 16).replace("T", " "),
          payload: { message: "Practice request sent. Waiting for host approval." },
        }],
      };
      bookings.unshift(created);
      if (requestKey) spaceRequests.set(requestKey, { fingerprint, id: created.id });
      return json({ id: created.id });
    }

    const bookingActionMatch = p.match(/^\/v1\/spaces\/bookings\/([^/]+)$/);
    if (bookingActionMatch && method === "POST") {
      const id = decodeURIComponent(bookingActionMatch[1]);
      const booking = bookings.find((b) => b.id === id);
      if (!booking) return json({ error: "not_found", message: "Booking not found." }, 404);
      const kind = String(body.kind ?? "chat");
      const payload = (body.payload as Values) ?? {};
      const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");

      if (kind === "cancel") {
        booking.status = "cancelled";
      } else if (kind === "accept") {
        booking.status = "accepted";
      } else if (kind === "pay") {
        booking.status = "confirmed";
        booking.events.push({
          id: `ev_${++seq}`,
          kind: "payment",
          mine: true,
          recorded_at: stamp,
          payload: { method: payload.method || "Wallet", amount: booking.detail.total, deposit: booking.detail.deposit },
        });
      } else if (kind === "confirm") {
        const target = booking.events.find((e) => e.id === payload.event);
        if (target) target.confirmed_at = stamp;
      } else if (kind === "approve_extension") {
        const target = booking.events.find((e) => e.id === payload.event);
        if (target) target.confirmed_at = stamp;
      } else if (kind === "settle") {
        booking.events.push({
          id: `ev_${++seq}`,
          kind: "receipt",
          mine: true,
          recorded_at: stamp,
          payload: { event: payload.event, method: payload.method || "Wallet", amount: "100000", deposit: "0" },
        });
      } else {
        booking.events.push({
          id: `ev_${++seq}`,
          kind,
          mine: true,
          recorded_at: stamp,
          ...(kind === "intake" || kind === "extension" ? { confirmed_at: stamp } : {}),
          payload,
        });
      }
      return json({ ok: true, booking });
    }

    const checkoutMatch = p.match(/^\/v1\/spaces\/checkout\/([^/]+)$/);
    if (checkoutMatch) {
      const id = decodeURIComponent(checkoutMatch[1]);
      const stayHold = stayCheckouts.get(id);
      if (stayHold) {
        const stayTarget = viewStay(stayHold);
        if (method === "POST" && stayTarget.status === "confirmed") return json({ ok: true });
        if (stayTarget.status !== "held") return json({ error: "stay_checkout_changed", message: "This hold is no longer payable. Check availability again." }, 409);
        if (method === "GET") {
          return json({
            title: stayTarget.title,
            cluster: "stay",
            item: "initial",
            amount: stayTarget.quote.totalUgx,
            deposit: 0,
            fee: practiceStayFee(stayTarget.quote.totalUgx),
            currency: "UGX",
          });
        }
        if (method === "POST") {
          if (body.amount !== stayTarget.quote.totalUgx) return json({ error: "stay_price_changed", message: "Confirm the latest stay total." }, 409);
          stayHold.target.status = "confirmed";
          bookings.unshift({
            id: stayTarget.id,
            cluster: "stay",
            title: stayTarget.title,
            status: "confirmed",
            role: "customer",
            starts: stayTarget.quote.startsAt,
            ends: stayTarget.quote.endsAt,
            detail: {
              environment: "practice",
              currency: "UGX",
              total: String(stayTarget.quote.totalUgx),
              deposit: "0",
              included_platform_fee: String(practiceStayFee(stayTarget.quote.totalUgx)),
              unit: "stay",
            },
            access: {
              arrival_note: "Gate code 4821 · Check in at main reception (Practice demo)",
            },
            events: [
              {
                id: `ev_${++seq}`,
                kind: "payment",
                mine: true,
                recorded_at: new Date().toISOString().slice(0, 16).replace("T", " "),
                payload: { method: "Wallet", amount: String(stayTarget.quote.totalUgx), deposit: "0" },
              },
            ],
          });
          return json({ ok: true });
        }
      }

      const booking = bookings.find((b) => b.id === id);
      if (!booking) return json({ error: "not_found", message: "Checkout not found." }, 404);
      if (method === "GET") {
        return json({
          title: booking.title,
          cluster: booking.cluster,
          item: url.searchParams.get("item") || "initial",
          amount: Number(booking.detail.total || 0),
          deposit: Number(booking.detail.deposit || 0),
          fee: Number(booking.detail.included_platform_fee || 0),
          currency: booking.detail.currency || "UGX",
        });
      }
      if (method === "POST") {
        booking.status = "confirmed";
        booking.events.push({
          id: `ev_${++seq}`,
          kind: "payment",
          mine: true,
          recorded_at: new Date().toISOString().slice(0, 16).replace("T", " "),
          payload: {
            method: "Wallet",
            amount: String(body.amount ?? booking.detail.total),
            deposit: booking.detail.deposit || "0",
          },
        });
        return json({ ok: true });
      }
    }

    const resolveMatch = p.match(/^\/v1\/spaces\/checkout\/([^/]+)\/resolve$/);
    if (resolveMatch && method === "POST") {
      const id = decodeURIComponent(resolveMatch[1]);
      const booking = bookings.find((b) => b.id === id);
      if (!booking) return json({ error: "not_found", message: "Booking not found." }, 404);
      const receipt = String(body.receipt ?? "");
      const action = String(body.action ?? "release");
      booking.events.push({
        id: (action === "return_deposit" ? "deposit_" : "settle_") + receipt,
        kind: action === "return_deposit" ? "deposit_returned" : "owner_credit",
        mine: true,
        recorded_at: new Date().toISOString().slice(0, 16).replace("T", " "),
        payload: { action, amount: booking.detail.total, fee: booking.detail.included_platform_fee || "0" },
      });
      return json({ ok: true });
    }

    return null;
  };
}
