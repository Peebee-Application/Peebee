/**
 * Domain blueprints, Ugandan market price guides (2026 UGX), Uganda vehicle/boda
 * selectors, itemised quote schemas, boost tiers and Hire role wage benchmarks.
 *
 * Every price, surcharge, boost fee and blueprint here is a safe Ugandan market
 * default. Admin can override trades, catalogue prices, boost rules and role
 * rate guides from the Admin app without deploying code.
 */

import { CAR_MODEL_CATALOG } from "./car-model-catalog.js";

// ---------------------------------------------------------------------------
// Uganda Vehicle & Motorcycle / Boda Selector
// ---------------------------------------------------------------------------

export type WorkVehicleKind = "saloon" | "suv" | "van" | "boda" | "truck";

export type WorkVehicleSpec = {
  kind: WorkVehicleKind;
  make: string;
  model: string;
  year: string;
  fuel: "petrol" | "diesel" | "hybrid" | "electric" | "not_sure";
  transmission: "automatic" | "manual" | "not_sure";
  drivable?: "yes" | "limp" | "no" | "not_sure";
};

export type SavedWorkVehicle = WorkVehicleSpec & {
  id: string;
  nickname?: string;
};

export const WORK_VEHICLE_KINDS: { id: WorkVehicleKind; label: string; hint: string }[] = [
  { id: "saloon", label: "Car / Hatchback", hint: "Premio, Fielder, Vitz, Ist, Impreza…" },
  { id: "suv", label: "SUV / 4WD", hint: "Harrier, RAV4, Prado, Forester…" },
  { id: "van", label: "Van / Taxi", hint: "Wish, Noah, Hiace Drone, Probox…" },
  { id: "boda", label: "Boda / Motorcycle", hint: "Boxer BM100/150, TVS HLX, Spiro EV…" },
  { id: "truck", label: "Pickup / Truck", hint: "Hilux, D-Max, Canter, Isuzu Elf…" },
];

export const WORK_VEHICLE_YEARS = [
  "2022+",
  "2018–2021",
  "2014–2017",
  "2010–2013",
  "2005–2009",
  "Before 2005",
  "Not sure",
] as const;

export const UGANDA_BODA_MODELS: { make: string; models: string[] }[] = [
  { make: "Bajaj", models: ["Boxer BM100", "Boxer BM150", "Boxer X125", "RE Tuk-Tuk"] },
  { make: "TVS", models: ["HLX 125", "HLX 150", "Star HLX", "Apache"] },
  { make: "Spiro / EV", models: ["Spiro Commando EV", "Zembo Electric", "Gogo Electric"] },
  { make: "Honda", models: ["Ace CB125", "XR 150L", "CGL 125"] },
  { make: "Yamaha / Haojue", models: ["Crux", "YBR 125", "DT 125", "Haojue KA150"] },
  { make: "Other Bike", models: ["Other Motorcycle / Boda"] },
];

export const UGANDA_TRUCK_MODELS: { make: string; models: string[] }[] = [
  { make: "Toyota", models: ["Hilux Double Cabin", "Hilux Single Cabin", "Dyna", "Land Cruiser 70 Pickup"] },
  { make: "Isuzu", models: ["D-Max", "Elf (NHR / NKR)", "Forward (FRR / FSR)"] },
  { make: "Mitsubishi", models: ["Fuso Canter", "L200 Triton", "Fighter"] },
  { make: "Ford / Nissan", models: ["Ford Ranger", "Nissan Hardbody / Navara", "Tata Xenon"] },
  { make: "Other Truck", models: ["Other Pickup / Lorry"] },
];

/** Ugandan makes and models grouped by vehicle kind, reusing CAR_MODEL_CATALOG for passenger cars. */
export function ugandaVehicleCatalogFor(kind: WorkVehicleKind): { make: string; models: string[] }[] {
  if (kind === "boda") return UGANDA_BODA_MODELS;
  if (kind === "truck") return UGANDA_TRUCK_MODELS;

  const byMake = new Map<string, Set<string>>();
  for (const row of CAR_MODEL_CATALOG) {
    const body = row.bodyType ?? "Saloon";
    const match =
      kind === "suv"
        ? body === "SUV" || body === "Coupe"
        : kind === "van"
          ? body === "Minivan" || body === "Van" || body === "Safari Van" || body === "Minibus" || row.id.includes("probox")
          : body === "Saloon" || body === "Hatchback" || body === "Station Wagon";
    if (!match) continue;
    const set = byMake.get(row.make) ?? new Set<string>();
    set.add(row.model);
    byMake.set(row.make, set);
  }
  // Ensure ubiquitous Ugandan models are always quick to tap even if absent in rental trims.
  if (kind === "suv") {
    const toyota = byMake.get("Toyota") ?? new Set<string>();
    ["RAV4", "Vanguard", "Kluger", "Fortuner"].forEach((m) => toyota.add(m));
    byMake.set("Toyota", toyota);
    const subaru = byMake.get("Subaru") ?? new Set<string>();
    ["Forester", "Outback", "XV"].forEach((m) => subaru.add(m));
    byMake.set("Subaru", subaru);
  }
  const out = [...byMake.entries()].map(([make, set]) => ({ make, models: [...set] }));
  out.push({ make: "Other", models: ["Other / Not listed"] });
  return out;
}

export function formatVehicleSpec(v: WorkVehicleSpec | null | undefined): string {
  if (!v || !v.make) return "";
  const yr = v.year && v.year !== "Not sure" ? `${v.year} ` : "";
  const fuel = v.fuel && v.fuel !== "not_sure" ? ` · ${v.fuel[0]!.toUpperCase()}${v.fuel.slice(1)}` : "";
  const tx = v.transmission && v.transmission !== "not_sure" ? ` (${v.transmission === "automatic" ? "Auto" : "Manual"})` : "";
  return `${yr}${v.make} ${v.model}${fuel}${tx}`.trim();
}

// ---------------------------------------------------------------------------
// Trade Blueprints & Sub-Services
// ---------------------------------------------------------------------------

export type SubserviceGroup = "roadside" | "urgent" | "planned";

export type SubservicePrompt = {
  id: string;
  label: string;
  kind: "single" | "multi";
  options: string[];
};

export type WorkSubservice = {
  id: string;
  name: string;
  group: SubserviceGroup;
  summary: string;
  /** Researched Ugandan labour/service benchmark range in UGX (parts itemised separately on quote). */
  guideMinUgx: number;
  guideAvgUgx: number;
  guideMaxUgx: number;
  calloutUgx: number;
  unitLabel: string;
  prompts?: SubservicePrompt[];
};

export type WorkPartsPolicy = "pro_supplies" | "customer_has_parts" | "inspect_first";

export type WorkSiteUtilities = {
  water: "customer" | "provider" | "not_needed";
  power: "customer" | "provider" | "not_needed";
};

export type WorkTradeBlueprint = {
  tradeId: string;
  tagline: string;
  groupLabels?: { urgent: string; planned: string };
  calloutDefaultUgx: number;
  guideMinUgx: number;
  guideAvgUgx: number;
  guideMaxUgx: number;
  unitLabel: string;
  allowVehicle: boolean;
  allowPartsPolicy: boolean;
  allowUtilities: boolean;
  utilityWaterFeeUgx: number;
  utilityPowerFeeUgx: number;
  careReminderDays: number | null;
  checklist: string[];
  photoSlots: ("before" | "after" | "parts")[];
  subservices: WorkSubservice[];
};

export const DEFAULT_TRADE_BLUEPRINTS: Record<string, WorkTradeBlueprint> = {
  mechanic: {
    tradeId: "mechanic",
    tagline: "Roadside rescue, computerised diagnostics & mobile servicing at home or office",
    groupLabels: { urgent: "Need roadside help now?", planned: "Book servicing & quoted repairs" },
    calloutDefaultUgx: 20_000,
    guideMinUgx: 30_000,
    guideAvgUgx: 55_000,
    guideMaxUgx: 150_000,
    unitLabel: "labour (parts itemised)",
    allowVehicle: true,
    allowPartsPolicy: true,
    allowUtilities: false,
    utilityWaterFeeUgx: 0,
    utilityPowerFeeUgx: 0,
    careReminderDays: 90,
    checklist: [
      "Vehicle inspected & fault verified",
      "Approved repair or service completed",
      "Replaced parts shown / photographed",
      "Fluid levels, wheel nuts & safety tested",
    ],
    photoSlots: ["before", "parts", "after"],
    subservices: [
      {
        id: "flat-tyre",
        name: "Flat Tyre / Puncture",
        group: "roadside",
        summary: "Spare wheel change, tubeless plug or mobile tyre rescue where you are parked.",
        guideMinUgx: 25_000,
        guideAvgUgx: 35_000,
        guideMaxUgx: 55_000,
        calloutUgx: 10_000,
        unitLabel: "per wheel rescue",
        prompts: [
          { id: "wheel", label: "Which wheel is affected?", kind: "single", options: ["Front left", "Front right", "Rear left", "Rear right", "More than one"] },
          { id: "spare", label: "Do you have a usable spare tyre?", kind: "single", options: ["Yes, spare is inflated", "No — bring plug / repair kit", "Not sure"] },
        ],
      },
      {
        id: "dead-battery",
        name: "Dead Battery / Jumpstart",
        group: "roadside",
        summary: "12V/24V booster jumpstart, alternator charging check, or replacement battery delivery.",
        guideMinUgx: 30_000,
        guideAvgUgx: 40_000,
        guideMaxUgx: 60_000,
        calloutUgx: 15_000,
        unitLabel: "jumpstart & charging test",
        prompts: [
          { id: "symptom", label: "What happens when you turn the key / push start?", kind: "single", options: ["Clicking sound", "Total silence / no dash lights", "Cranks slowly", "Not sure"] },
          { id: "access", label: "Bonnet access for jumper leads", kind: "single", options: ["Open compound / roadside", "Nose-in tight parking", "Basement parking"] },
        ],
      },
      {
        id: "wont-start",
        name: "Vehicle Won't Start",
        group: "roadside",
        summary: "On-site starter, fuel pump, immobiliser, fuse or crank sensor roadside diagnosis.",
        guideMinUgx: 40_000,
        guideAvgUgx: 60_000,
        guideMaxUgx: 100_000,
        calloutUgx: 20_000,
        unitLabel: "callout + diagnosis",
        prompts: [
          { id: "crank", label: "Engine behaviour", kind: "single", options: ["Cranks but won't fire", "Doesn't crank at all", "Starts then stalls immediately", "Overheated & cut out"] },
        ],
      },
      {
        id: "fuel-delivery",
        name: "Emergency Fuel Delivery",
        group: "roadside",
        summary: "Sealed jerrycan delivery from a verified station plus priming if diesel ran dry.",
        guideMinUgx: 25_000,
        guideAvgUgx: 30_000,
        guideMaxUgx: 45_000,
        calloutUgx: 10_000,
        unitLabel: "delivery fee (fuel billed at pump price)",
        prompts: [
          { id: "fuel_kind", label: "Fuel needed", kind: "single", options: ["Petrol (PMS)", "Diesel (AGO)"] },
          { id: "litres", label: "Litres to bring", kind: "single", options: ["5 Litres", "10 Litres", "20 Litres"] },
        ],
      },
      {
        id: "towing",
        name: "Towing / Breakdown Carrier",
        group: "roadside",
        summary: "Flatbed carrier or tow truck recovery to your preferred workshop or home.",
        guideMinUgx: 120_000,
        guideAvgUgx: 160_000,
        guideMaxUgx: 280_000,
        calloutUgx: 0,
        unitLabel: "within town (~15 km)",
        prompts: [
          { id: "condition", label: "Vehicle condition", kind: "single", options: ["Rolls & steers freely", "Gearbox / wheels locked (needs flatbed)", "Stuck in mud / ditch", "After collision"] },
        ],
      },
      {
        id: "boda-rescue",
        name: "Boda / Motorcycle Rescue",
        group: "roadside",
        summary: "Puncture tube, snapped chain/clutch cable, spark plug or electrical fix on site.",
        guideMinUgx: 10_000,
        guideAvgUgx: 18_000,
        guideMaxUgx: 35_000,
        calloutUgx: 5_000,
        unitLabel: "labour (parts itemised)",
        prompts: [
          { id: "boda_fault", label: "What needs fixing?", kind: "multi", options: ["Tyre / tube puncture", "Chain or sprocket", "Clutch / throttle cable", "Won't start / spark", "Brakes"] },
        ],
      },
      {
        id: "oil-service",
        name: "Oil & Filter Service",
        group: "planned",
        summary: "Engine oil, oil/air/cabin filter change & 21-point safety check at your home or office.",
        guideMinUgx: 35_000,
        guideAvgUgx: 50_000,
        guideMaxUgx: 80_000,
        calloutUgx: 15_000,
        unitLabel: "service labour (oil & filters itemised)",
        prompts: [
          { id: "tier", label: "Service package", kind: "single", options: ["Minor (Oil + Oil Filter)", "Full Service (Oil + All Filters + Plugs)", "Boda Full Service"] },
          { id: "oil_pref", label: "Oil preference", kind: "single", options: ["Shell Helix / Total (Pro supplies)", "Genuine Toyota / OEM oil", "I already bought oil & filter", "Not sure — advise me"] },
        ],
      },
      {
        id: "brake-pads",
        name: "Brake Pads & Discs",
        group: "planned",
        summary: "Replace front or rear brake pads, inspect discs/calipers, bleed & top up DOT4 fluid.",
        guideMinUgx: 40_000,
        guideAvgUgx: 55_000,
        guideMaxUgx: 90_000,
        calloutUgx: 15_000,
        unitLabel: "labour per axle (pads itemised)",
        prompts: [
          { id: "axle", label: "Which brakes?", kind: "single", options: ["Front", "Rear", "Both front & rear", "Not sure"] },
          { id: "symptoms", label: "What are you noticing?", kind: "multi", options: ["Squeaking noise", "Metal grinding", "Brake warning light", "Vibration when braking", "Soft pedal", "Routine replacement"] },
        ],
      },
      {
        id: "obd-diagnostic",
        name: "Computerised OBD Diagnostic",
        group: "planned",
        summary: "Full OBD-II scanner fault readout, live sensor stream, hybrid health & clear repair quote.",
        guideMinUgx: 40_000,
        guideAvgUgx: 55_000,
        guideMaxUgx: 90_000,
        calloutUgx: 20_000,
        unitLabel: "full scan & fault report",
        prompts: [
          { id: "warnings", label: "Warning lights or symptoms", kind: "multi", options: ["Check Engine light", "Hybrid system warning", "ABS / Traction light", "Jerking / rough idle", "High fuel consumption", "Loss of power on hills"] },
        ],
      },
      {
        id: "suspension",
        name: "Suspension, Shocks & Bushes",
        group: "planned",
        summary: "Shock absorbers, stabiliser links, ball joints, rack ends & bushes worn by rough roads.",
        guideMinUgx: 50_000,
        guideAvgUgx: 75_000,
        guideMaxUgx: 130_000,
        calloutUgx: 20_000,
        unitLabel: "labour (parts itemised)",
        prompts: [
          { id: "corner", label: "Where is the noise or wear?", kind: "single", options: ["Front", "Rear", "Steering / wheel play", "Not sure"] },
          { id: "susp_symp", label: "What do you feel or hear?", kind: "multi", options: ["Knocking over humps/potholes", "Squeaking rubber bushes", "Pulling to one side", "Leaking shock absorber"] },
        ],
      },
      {
        id: "car-ac",
        name: "Car AC Regas & Cooling",
        group: "planned",
        summary: "R134a refrigerant refill, UV leak check, cabin filter & compressor clutch test.",
        guideMinUgx: 90_000,
        guideAvgUgx: 120_000,
        guideMaxUgx: 180_000,
        calloutUgx: 20_000,
        unitLabel: "regas & pressure check",
        prompts: [
          { id: "ac_symp", label: "AC symptom", kind: "single", options: ["Blowing warm air", "Cools weakly in traffic", "Musty smell", "Noisy when AC turned on"] },
        ],
      },
      {
        id: "pre-purchase",
        name: "Pre-Purchase / Safari Check",
        group: "planned",
        summary: "Independent 25-point mechanical, body, chassis & OBD check before buying or travelling upcountry.",
        guideMinUgx: 60_000,
        guideAvgUgx: 75_000,
        guideMaxUgx: 120_000,
        calloutUgx: 20_000,
        unitLabel: "full inspection & photo report",
        prompts: [
          { id: "purpose", label: "Inspection type", kind: "single", options: ["Buying a used car (bond / seller)", "Before upcountry trip", "General health check"] },
        ],
      },
    ],
  },

  plumbing: {
    tradeId: "plumbing",
    tagline: "Leaks, blocked drains, overhead Crestanks, booster pumps & septic services",
    groupLabels: { urgent: "Urgent leaks & blockages", planned: "Installations, tanks & pumps" },
    calloutDefaultUgx: 15_000,
    guideMinUgx: 30_000,
    guideAvgUgx: 50_000,
    guideMaxUgx: 120_000,
    unitLabel: "labour (fittings itemised)",
    allowVehicle: false,
    allowPartsPolicy: true,
    allowUtilities: true,
    utilityWaterFeeUgx: 0,
    utilityPowerFeeUgx: 15_000,
    careReminderDays: 180,
    checklist: [
      "Water supply & pressure tested",
      "All joints checked leak-free",
      "Drains flowing smoothly",
      "Work area wiped dry & clean",
    ],
    photoSlots: ["before", "parts", "after"],
    subservices: [
      {
        id: "burst-leak",
        name: "Active Leak / Burst Pipe",
        group: "urgent",
        summary: "Stop leaking PPR, PVC or GI pipes, concealed wall leaks, gate valves or flexible hoses.",
        guideMinUgx: 30_000,
        guideAvgUgx: 45_000,
        guideMaxUgx: 85_000,
        calloutUgx: 15_000,
        unitLabel: "repair labour",
        prompts: [
          { id: "severity", label: "Leak severity", kind: "single", options: ["Actively spraying / flooding", "Steady drip", "Damp wall / underground", "Shut-off valve stuck"] },
          { id: "pipe_kind", label: "Pipe type (if visible)", kind: "single", options: ["Green PPR", "Grey/White PVC", "Metal (GI)", "Flexible braided hose", "Not sure"] },
        ],
      },
      {
        id: "blocked-drain",
        name: "Blocked Toilet, Sink or Gulley",
        group: "urgent",
        summary: "Clear blocked WC pan, kitchen grease trap, shower drain or outside inspection chamber.",
        guideMinUgx: 35_000,
        guideAvgUgx: 50_000,
        guideMaxUgx: 90_000,
        calloutUgx: 15_000,
        unitLabel: "unblocking labour",
        prompts: [
          { id: "fixture", label: "What is blocked?", kind: "single", options: ["Toilet / WC", "Kitchen sink", "Bathroom floor / shower", "Outside manhole / gulley"] },
        ],
      },
      {
        id: "tap-cistern",
        name: "Tap, Mixer, Toilet Cistern & Shower",
        group: "planned",
        summary: "Fix running toilet flush syphon, dripping mixer tap, Shattaf bidet spray or shower head.",
        guideMinUgx: 25_000,
        guideAvgUgx: 40_000,
        guideMaxUgx: 65_000,
        calloutUgx: 15_000,
        unitLabel: "per fixture labour",
        prompts: [
          { id: "item", label: "Which fitting?", kind: "multi", options: ["Kitchen / basin tap", "Toilet flush / ball valve", "Shower mixer", "Instant hot shower (Lorenzetti/Enerbras)"] },
        ],
      },
      {
        id: "tank-pump",
        name: "Overhead Tank, Float Valve & Booster Pump",
        group: "planned",
        summary: "Overflowing water tank, automatic float switch, pressure switch or Pedrollo/booster pump fix.",
        guideMinUgx: 45_000,
        guideAvgUgx: 70_000,
        guideMaxUgx: 130_000,
        calloutUgx: 20_000,
        unitLabel: "diagnosis & labour",
        prompts: [
          { id: "tank_pos", label: "Where is the tank?", kind: "single", options: ["Steel tower / stand", "Inside roof space", "Concrete slab", "Ground level + pump"] },
        ],
      },
      {
        id: "septic-cesspool",
        name: "Septic Tank / Cesspool Emptying",
        group: "planned",
        summary: "Licensed vacuum truck sludge removal & soak-pit unblocking with authorised disposal.",
        guideMinUgx: 160_000,
        guideAvgUgx: 200_000,
        guideMaxUgx: 320_000,
        calloutUgx: 0,
        unitLabel: "per vacuum truck trip",
        prompts: [
          { id: "truck_size", label: "Estimated tank / truck size", kind: "single", options: ["Standard home (4,000 L)", "Large / apartments (10,000 L)", "Not sure"] },
          { id: "hose_dist", label: "Distance from truck road to tank", kind: "single", options: ["Under 20m (direct access)", "20–45m (extra suction hose)", "Narrow lane (inspect first)"] },
        ],
      },
    ],
  },

  electrical: {
    tradeId: "electrical",
    tagline: "Power faults, Yaka! keypad issues, wiring, security floodlights & earthing",
    groupLabels: { urgent: "Power outage & safety faults", planned: "Installations & upgrades" },
    calloutDefaultUgx: 15_000,
    guideMinUgx: 30_000,
    guideAvgUgx: 50_000,
    guideMaxUgx: 110_000,
    unitLabel: "labour (materials itemised)",
    allowVehicle: false,
    allowPartsPolicy: true,
    allowUtilities: false,
    utilityWaterFeeUgx: 0,
    utilityPowerFeeUgx: 0,
    careReminderDays: null,
    checklist: [
      "Circuit isolated safely before work",
      "Voltage, polarity & earthing verified",
      "MCB / RCD breaker tested under load",
      "All faceplates & conduits secured",
    ],
    photoSlots: ["before", "parts", "after"],
    subservices: [
      {
        id: "tripping-outage",
        name: "No Power / Tripping Breaker / Sparking",
        group: "urgent",
        summary: "Trace short circuits, burnt consumer unit MCBs, earth leakage or partial house blackout.",
        guideMinUgx: 35_000,
        guideAvgUgx: 50_000,
        guideMaxUgx: 90_000,
        calloutUgx: 15_000,
        unitLabel: "fault-finding & fix",
        prompts: [
          { id: "elec_symp", label: "What is happening?", kind: "multi", options: ["Main switch keeps tripping", "Sparks / burning smell at socket", "Half the house has no power", "Lights flickering / dim"] },
        ],
      },
      {
        id: "yaka-ciu",
        name: "Yaka! CIU Keypad / Changeover Check",
        group: "urgent",
        summary: "Customer-side Yaka keypad communication wire, mains changeover switch or AVS protector check.",
        guideMinUgx: 30_000,
        guideAvgUgx: 45_000,
        guideMaxUgx: 75_000,
        calloutUgx: 15_000,
        unitLabel: "customer-side wiring check",
        prompts: [
          { id: "yaka_symp", label: "Symptom", kind: "single", options: ["Keypad says Failed / Comm Error", "Power on meter but not in house", "Manual / Auto changeover stuck"] },
        ],
      },
      {
        id: "sockets-lighting",
        name: "Sockets, Switches & Security Lights",
        group: "planned",
        summary: "Install MK twin sockets, cooker control units, chandeliers, LED security floodlights or photocells.",
        guideMinUgx: 25_000,
        guideAvgUgx: 40_000,
        guideMaxUgx: 80_000,
        calloutUgx: 15_000,
        unitLabel: "installation labour",
        prompts: [
          { id: "points", label: "How many points / fittings?", kind: "single", options: ["1–2 points", "3–5 points", "6+ points / full room"] },
        ],
      },
      {
        id: "fence-cctv",
        name: "Electric Fence, Gate Motor & CCTV",
        group: "planned",
        summary: "Energiser false alarms, Centurion sliding gate motor, intercom or CCTV camera cabling.",
        guideMinUgx: 50_000,
        guideAvgUgx: 80_000,
        guideMaxUgx: 160_000,
        calloutUgx: 20_000,
        unitLabel: "specialist diagnosis & labour",
        prompts: [
          { id: "sec_sys", label: "System type", kind: "single", options: ["Sliding / swing gate motor", "Razor / electric fence energiser", "CCTV cameras / NVR", "Wi-Fi / Ethernet cabling"] },
        ],
      },
    ],
  },

  "solar-power": {
    tradeId: "solar-power",
    tagline: "Solar inverters, lithium/tubular batteries, roof panel cleaning & backup generators",
    groupLabels: { urgent: "Backup power down", planned: "Solar maintenance & installations" },
    calloutDefaultUgx: 25_000,
    guideMinUgx: 50_000,
    guideAvgUgx: 85_000,
    guideMaxUgx: 180_000,
    unitLabel: "specialist solar/backup labour",
    allowVehicle: false,
    allowPartsPolicy: true,
    allowUtilities: false,
    utilityWaterFeeUgx: 0,
    utilityPowerFeeUgx: 0,
    careReminderDays: 180,
    checklist: [
      "PV array open-circuit & MPPT input checked",
      "Battery bank cell voltage & terminals torqued",
      "Inverter AC output & changeover tested",
      "Safety breakers & surge protection verified",
    ],
    photoSlots: ["before", "parts", "after"],
    subservices: [
      {
        id: "inverter-fault",
        name: "Solar Inverter / Battery Fault",
        group: "urgent",
        summary: "Fix inverter error codes/beeping, fast-draining batteries, MPPT controller or tripping backup.",
        guideMinUgx: 60_000,
        guideAvgUgx: 90_000,
        guideMaxUgx: 160_000,
        calloutUgx: 25_000,
        unitLabel: "diagnosis & repair labour",
        prompts: [
          { id: "sys_size", label: "System size (if known)", kind: "single", options: ["Small DC solar kit (lights/TV)", "1kVA – 3kVA home hybrid", "5kVA+ home / office", "Not sure"] },
          { id: "fault", label: "What is happening?", kind: "multi", options: ["Inverter beeping / error code", "Batteries die within minutes", "Not charging from solar panels", "Not charging from UMEME"] },
        ],
      },
      {
        id: "panel-clean",
        name: "Solar Panel Cleaning & Roof Check",
        group: "planned",
        summary: "Wash red Kampala dust & bird droppings off roof panels to restore 15–25% lost solar output.",
        guideMinUgx: 50_000,
        guideAvgUgx: 70_000,
        guideMaxUgx: 130_000,
        calloutUgx: 0,
        unitLabel: "array wash & MC4 connector check",
        prompts: [
          { id: "panels", label: "Number of panels", kind: "single", options: ["1–4 panels", "5–8 panels", "9–16 panels", "17+ commercial array"] },
        ],
      },
      {
        id: "generator-fix",
        name: "Generator Service & Changeover",
        group: "planned",
        summary: "Petrol or silent diesel generator oil/filters, carburettor, AVR voltage or ATS changeover.",
        guideMinUgx: 60_000,
        guideAvgUgx: 85_000,
        guideMaxUgx: 150_000,
        calloutUgx: 20_000,
        unitLabel: "service / repair labour",
        prompts: [
          { id: "gen_fuel", label: "Generator type", kind: "single", options: ["Small petrol portable", "Silent diesel (5kVA–20kVA)", "3-Phase commercial", "Not sure"] },
        ],
      },
    ],
  },

  "ac-cooling": {
    tradeId: "ac-cooling",
    tagline: "Split AC servicing, deep coil wash, R410A/R32 gas refill & new mounting",
    groupLabels: { urgent: "AC leaking or not cooling", planned: "Routine AC servicing & mounting" },
    calloutDefaultUgx: 20_000,
    guideMinUgx: 60_000,
    guideAvgUgx: 80_000,
    guideMaxUgx: 250_000,
    unitLabel: "per AC unit",
    allowVehicle: false,
    allowPartsPolicy: true,
    allowUtilities: true,
    utilityWaterFeeUgx: 10_000,
    utilityPowerFeeUgx: 0,
    careReminderDays: 180,
    checklist: [
      "Indoor evaporator & filters washed",
      "Condensate drain line flushed clear",
      "Outdoor condenser & gas pressure checked",
      "Vent outlet temperature verified",
    ],
    photoSlots: ["before", "after"],
    subservices: [
      {
        id: "ac-service",
        name: "Split AC Cleaning & Preventive Service",
        group: "planned",
        summary: "Jet-bag wash indoor coil, clear blocked water drain pipe, clean outdoor condenser & check gas.",
        guideMinUgx: 60_000,
        guideAvgUgx: 75_000,
        guideMaxUgx: 110_000,
        calloutUgx: 0,
        unitLabel: "per unit (discounts on 3+ units)",
        prompts: [
          { id: "units", label: "How many AC units?", kind: "single", options: ["1 unit", "2 units", "3–5 units", "6+ office units"] },
        ],
      },
      {
        id: "ac-not-cooling",
        name: "AC Not Cooling / Water Leaking Inside",
        group: "urgent",
        summary: "Fix indoor water dripping on wall, capacitor failure, PCB error or R410A/R32 refrigerant leak.",
        guideMinUgx: 70_000,
        guideAvgUgx: 120_000,
        guideMaxUgx: 200_000,
        calloutUgx: 20_000,
        unitLabel: "repair / regas",
        prompts: [
          { id: "ac_fault", label: "Symptom", kind: "multi", options: ["Blowing warm air", "Water dripping indoors", "Outdoor fan/compressor silent", "Blinking error code"] },
        ],
      },
      {
        id: "ac-install",
        name: "New Split AC Mounting / Relocation",
        group: "planned",
        summary: "Wall bracket mounting, copper piping, vacuuming & commissioning for 9,000–24,000 BTU units.",
        guideMinUgx: 180_000,
        guideAvgUgx: 220_000,
        guideMaxUgx: 300_000,
        calloutUgx: 20_000,
        unitLabel: "installation labour (extra copper itemised)",
        prompts: [
          { id: "btu", label: "Unit size", kind: "single", options: ["9,000 – 12,000 BTU", "18,000 – 24,000 BTU", "Relocating existing AC", "Not sure"] },
        ],
      },
    ],
  },

  appliances: {
    tradeId: "appliances",
    tagline: "Fridges, deep freezers, washing machines, cookers & home electronics",
    groupLabels: { urgent: "Fridge / freezer emergencies", planned: "Washers, cookers & TVs" },
    calloutDefaultUgx: 20_000,
    guideMinUgx: 45_000,
    guideAvgUgx: 75_000,
    guideMaxUgx: 150_000,
    unitLabel: "diagnosis & repair labour",
    allowVehicle: false,
    allowPartsPolicy: true,
    allowUtilities: false,
    utilityWaterFeeUgx: 0,
    utilityPowerFeeUgx: 0,
    careReminderDays: null,
    checklist: [
      "Fault isolated & explained before repair",
      "Voltage / surge guard checked",
      "Full test cycle / cooling temperature verified",
      "Appliance re-levelled & area cleaned",
    ],
    photoSlots: ["before", "parts", "after"],
    subservices: [
      {
        id: "fridge-freezer",
        name: "Fridge / Deep Freezer Repair",
        group: "urgent",
        summary: "R600a/R134a gas recharge, relay/overload, thermostat, fan motor or defrost heater repair.",
        guideMinUgx: 60_000,
        guideAvgUgx: 90_000,
        guideMaxUgx: 160_000,
        calloutUgx: 20_000,
        unitLabel: "labour / gas refill",
        prompts: [
          { id: "fridge_symp", label: "What is wrong?", kind: "multi", options: ["Freezer cold, bottom warm", "Not cooling at all", "Clicking every few minutes", "Ice build-up / leaking water", "Power surge damage"] },
        ],
      },
      {
        id: "washing-machine",
        name: "Washing Machine Repair",
        group: "planned",
        summary: "Front-load & top-load drain pump, door lock, bearings, inlet valve or spin fault.",
        guideMinUgx: 50_000,
        guideAvgUgx: 80_000,
        guideMaxUgx: 140_000,
        calloutUgx: 20_000,
        unitLabel: "repair labour",
        prompts: [
          { id: "wash_symp", label: "Symptom", kind: "multi", options: ["Won't drain water", "Door locked shut", "Loud banging on spin", "Error code on screen", "Won't power on"] },
        ],
      },
      {
        id: "cooker-oven",
        name: "Gas / Electric Cooker & Oven",
        group: "planned",
        summary: "Blocked gas jets, regulator leak check, igniter, oven heating element or glass door hinge.",
        guideMinUgx: 40_000,
        guideAvgUgx: 65_000,
        guideMaxUgx: 120_000,
        calloutUgx: 15_000,
        unitLabel: "repair & leak test",
        prompts: [
          { id: "cooker_kind", label: "Cooker type", kind: "single", options: ["Gas + Electric standing cooker", "All-gas burners", "Built-in electric oven / hob", "Microwave"] },
        ],
      },
      {
        id: "tv-audio",
        name: "Smart TV & Home Electronics",
        group: "planned",
        summary: "Wall bracket mounting, backlight replacement (sound but dark screen), power board or HDMI.",
        guideMinUgx: 35_000,
        guideAvgUgx: 60_000,
        guideMaxUgx: 130_000,
        calloutUgx: 15_000,
        unitLabel: "mounting / repair labour",
        prompts: [
          { id: "tv_job", label: "What do you need?", kind: "single", options: ["Wall-mount TV cleanly", "Sound plays, screen dark", "No power / standby blink", "Soundbar / home theatre setup"] },
        ],
      },
    ],
  },

  carpentry: {
    tradeId: "carpentry",
    tagline: "Doors, mortise locks, wardrobes, kitchen cabinets & timber roof repairs",
    groupLabels: { urgent: "Jammed doors & lockouts", planned: "Cabinets, doors & furniture" },
    calloutDefaultUgx: 15_000,
    guideMinUgx: 30_000,
    guideAvgUgx: 50_000,
    guideMaxUgx: 120_000,
    unitLabel: "carpentry labour",
    allowVehicle: false,
    allowPartsPolicy: true,
    allowUtilities: true,
    utilityWaterFeeUgx: 0,
    utilityPowerFeeUgx: 15_000,
    careReminderDays: null,
    checklist: [
      "Smooth opening, closing & latch alignment",
      "Hinges & screws firmly anchored",
      "Sawdust & wood shavings swept clean",
    ],
    photoSlots: ["before", "after"],
    subservices: [
      {
        id: "door-lock",
        name: "Door, Frame & Lock Replacement",
        group: "urgent",
        summary: "Swollen/scraping hardwood door planing, Union/Yale mortise lock fit, or broken frame repair.",
        guideMinUgx: 30_000,
        guideAvgUgx: 45_000,
        guideMaxUgx: 80_000,
        calloutUgx: 15_000,
        unitLabel: "per door / lock",
        prompts: [
          { id: "door_issue", label: "What needs work?", kind: "multi", options: ["Replace mortise / cylinder lock", "Door swollen / won't close", "Loose hinges / frame split", "Fit new wooden door"] },
        ],
      },
      {
        id: "cabinets-wardrobe",
        name: "Kitchen Cabinets & Wardrobes",
        group: "planned",
        summary: "Soft-close hinges, drawer runners, sagging MDF shelves, curtain rods or flat-pack assembly.",
        guideMinUgx: 35_000,
        guideAvgUgx: 60_000,
        guideMaxUgx: 130_000,
        calloutUgx: 15_000,
        unitLabel: "repair / assembly labour",
        prompts: [
          { id: "cab_type", label: "Item", kind: "single", options: ["Kitchen cabinet doors/drawers", "Bedroom wardrobe / sliding track", "Bed frame / dining set", "Curtain rails / shelving"] },
        ],
      },
    ],
  },

  welding: {
    tradeId: "welding",
    tagline: "On-site steel gate repair, rollers, burglar proofing, window grilles & car shades",
    groupLabels: { urgent: "Gate off-track or broken latch", planned: "Fabrication & burglar-proofing" },
    calloutDefaultUgx: 15_000,
    guideMinUgx: 45_000,
    guideAvgUgx: 70_000,
    guideMaxUgx: 160_000,
    unitLabel: "on-site welding labour",
    allowVehicle: false,
    allowPartsPolicy: true,
    allowUtilities: true,
    utilityWaterFeeUgx: 0,
    utilityPowerFeeUgx: 25_000,
    careReminderDays: null,
    checklist: [
      "Strong full-penetration welds ground smooth",
      "Red-oxide anti-rust primer applied to bare welds",
      "Gate / grille alignment & lock lug tested",
      "Slag & metal offcuts cleared safely",
    ],
    photoSlots: ["before", "after"],
    subservices: [
      {
        id: "gate-repair",
        name: "Main Gate Hinges, Rollers & Lock",
        group: "urgent",
        summary: "Re-weld snapped gate hinges, replace seized sliding gate rollers, guide rail or padlock lug.",
        guideMinUgx: 50_000,
        guideAvgUgx: 75_000,
        guideMaxUgx: 140_000,
        calloutUgx: 15_000,
        unitLabel: "mobile welding visit",
        prompts: [
          { id: "gate_kind", label: "Gate type", kind: "single", options: ["Sliding steel gate", "Two-leaf swing gate", "Pedestrian small gate"] },
        ],
      },
      {
        id: "burglar-shade",
        name: "Window Grilles, Burglar Bars & Car Shade",
        group: "planned",
        summary: "Measure, fabricate or repair steel burglar proofing, balcony railings, water-tank stand or car port.",
        guideMinUgx: 60_000,
        guideAvgUgx: 100_000,
        guideMaxUgx: 250_000,
        calloutUgx: 20_000,
        unitLabel: "measure & quote",
        prompts: [
          { id: "fab_item", label: "What needs welding?", kind: "single", options: ["Door / window burglar bars", "Car parking shade net/roof", "Balcony / staircase rail", "Metal bed / rack / stand"] },
        ],
      },
    ],
  },

  painting: {
    tradeId: "painting",
    tagline: "Damp wall treatment, interior room repainting, exterior WeatherGuard & tiling touch-ups",
    groupLabels: { urgent: "Move-out touch-ups & leaks", planned: "Room painting, damp & tiling" },
    calloutDefaultUgx: 15_000,
    guideMinUgx: 45_000,
    guideAvgUgx: 90_000,
    guideMaxUgx: 220_000,
    unitLabel: "labour (paint/materials itemised)",
    allowVehicle: false,
    allowPartsPolicy: true,
    allowUtilities: false,
    utilityWaterFeeUgx: 0,
    utilityPowerFeeUgx: 0,
    careReminderDays: 365,
    checklist: [
      "Floors & furniture masked with drop sheets",
      "Cracks filled, sanded & undercoated",
      "Two even finish coats applied",
      "Masking tape removed & edges clean",
    ],
    photoSlots: ["before", "after"],
    subservices: [
      {
        id: "room-repaint",
        name: "Interior Room / Flat Repainting",
        group: "planned",
        summary: "Skim cracks, sand & apply 2 coats silk vinyl or matt emulsion (Sadolin / Plascon / Crown).",
        guideMinUgx: 70_000,
        guideAvgUgx: 100_000,
        guideMaxUgx: 180_000,
        calloutUgx: 15_000,
        unitLabel: "labour per standard room",
        prompts: [
          { id: "rooms", label: "Scope size", kind: "single", options: ["Touch-up / 1 wall", "1 standard room", "2–3 rooms / flat", "Full house / exterior"] },
        ],
      },
      {
        id: "damp-tiling",
        name: "Peeling Damp Wall, Ceiling or Cracked Tiles",
        group: "planned",
        summary: "Scrape rising damp, apply damp-seal binder & skimming, gypsum patch or replace loose floor tiles.",
        guideMinUgx: 50_000,
        guideAvgUgx: 85_000,
        guideMaxUgx: 180_000,
        calloutUgx: 15_000,
        unitLabel: "surface repair labour",
        prompts: [
          { id: "surface", label: "What needs fixing?", kind: "multi", options: ["Peeling lower wall (rising damp)", "Water-stained ceiling / gypsum", "Loose or cracked floor/wall tiles", "Perimeter wall WeatherGuard"] },
        ],
      },
    ],
  },
};

export function getTradeBlueprint(tradeId: string, override?: Partial<WorkTradeBlueprint> | null): WorkTradeBlueprint | null {
  const base = DEFAULT_TRADE_BLUEPRINTS[tradeId] ?? null;
  if (!base && !override) return null;
  const fallback: WorkTradeBlueprint = base ?? {
    tradeId,
    tagline: "Compare itemised quotes from verified local pros",
    calloutDefaultUgx: 15_000,
    guideMinUgx: 30_000,
    guideAvgUgx: 50_000,
    guideMaxUgx: 120_000,
    unitLabel: "labour",
    allowVehicle: false,
    allowPartsPolicy: true,
    allowUtilities: false,
    utilityWaterFeeUgx: 0,
    utilityPowerFeeUgx: 0,
    careReminderDays: null,
    checklist: ["Work inspected on arrival", "Approved scope completed", "Area left clean & tidy"],
    photoSlots: ["before", "after"],
    subservices: [],
  };
  if (!override) return fallback;
  return {
    ...fallback,
    ...override,
    subservices: Array.isArray(override.subservices) && override.subservices.length > 0 ? override.subservices : fallback.subservices,
    checklist: Array.isArray(override.checklist) && override.checklist.length > 0 ? override.checklist : fallback.checklist,
  };
}

// ---------------------------------------------------------------------------
// Itemised Quotes, Scope Revisions (v2), Boosts & Care Reminders
// ---------------------------------------------------------------------------

export type WorkQuoteItemKind = "parts" | "labour" | "fee";

export type WorkQuoteLineItem = {
  label: string;
  kind: WorkQuoteItemKind;
  qty: number;
  unitUgx: number;
};

export type WorkQuoteBreakdown = {
  items: WorkQuoteLineItem[];
  includes: string[];
  excludes: string[];
  warrantyDays: number | null;
};

export type WorkQuoteQuestion = {
  id: string;
  offerId: string;
  senderKind: "customer" | "provider";
  senderName?: string;
  body: string;
  createdAt: string;
};

export type WorkScopeRevision = {
  id: string;
  jobId: string;
  version: number;
  reason: string;
  items: WorkQuoteLineItem[];
  extraUgx: number;
  photoId: string | null;
  status: "pending" | "approved" | "declined";
  createdAt: string;
  decidedAt: string | null;
};

/** The three independently reviewed charges on a new Fix post. */
export type WorkFixUpfront = { inspectionUgx: number; expressUgx: number; spotlightUgx: number };

export function readWorkFixUpfront(value: unknown): WorkFixUpfront | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Partial<WorkFixUpfront>;
  return [v.inspectionUgx, v.expressUgx, v.spotlightUgx].every((n) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0)
    ? { inspectionUgx: v.inspectionUgx!, expressUgx: v.expressUgx!, spotlightUgx: v.spotlightUgx! } : null;
}

export function workFixUpfrontTotal(v: WorkFixUpfront): number {
  return v.inspectionUgx + v.expressUgx + v.spotlightUgx;
}

export function workFixUpfrontMatches(expected: WorkFixUpfront | null | undefined, actual: WorkFixUpfront): boolean {
  return expected ? expected.inspectionUgx === actual.inspectionUgx && expected.expressUgx === actual.expressUgx
    && expected.spotlightUgx === actual.spotlightUgx : workFixUpfrontTotal(actual) === 0;
}

export type WorkBoostTier = "none" | "priority" | "wide_invite";

export type WorkBoostConfig = {
  enabled: boolean;
  priorityFeeUgx: number;
  wideInviteFeeUgx: number;
  wideRadiusMultiplier: number;
  autoInviteCount: number;
  urgentBonusOptionsUgx: number[];
  urgentBonusCommissionPercent: number;
  calloutGuaranteeEnabled: boolean;
  careRemindersEnabled: boolean;
};

export const DEFAULT_WORK_BOOST_CONFIG: WorkBoostConfig = {
  enabled: true,
  priorityFeeUgx: 5_000,
  wideInviteFeeUgx: 10_000,
  wideRadiusMultiplier: 2,
  autoInviteCount: 5,
  urgentBonusOptionsUgx: [10_000, 20_000, 35_000],
  urgentBonusCommissionPercent: 0,
  calloutGuaranteeEnabled: true,
  careRemindersEnabled: true,
};

export type WorkCareReminder = {
  id: string;
  serviceType: "clean" | "fix";
  tradeId: string | null;
  subserviceId: string | null;
  title: string;
  area: string | null;
  cadenceDays: number;
  nextDueAt: string;
  status: "active" | "paused" | "cancelled";
  prefill: Record<string, unknown>;
};

export function sumQuoteItems(items: WorkQuoteLineItem[]): number {
  return items.reduce((sum, item) => sum + Math.max(0, Math.round(item.qty * item.unitUgx)), 0);
}

export function parseQuoteBreakdown(raw: unknown): WorkQuoteBreakdown | null {
  if (!raw) return null;
  let obj: Record<string, unknown> | null = null;
  if (typeof raw === "string") {
    try { obj = JSON.parse(raw) as Record<string, unknown>; } catch { return null; }
  } else if (typeof raw === "object" && !Array.isArray(raw)) {
    obj = raw as Record<string, unknown>;
  }
  if (!obj) return null;
  const itemsIn = Array.isArray(obj.items) ? obj.items : [];
  const items: WorkQuoteLineItem[] = [];
  for (const row of itemsIn.slice(0, 20)) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const label = String(r.label ?? "").trim().slice(0, 100);
    const kind = r.kind === "parts" || r.kind === "fee" ? r.kind : "labour";
    const qty = Number(r.qty);
    const unitUgx = Number(r.unitUgx);
    if (!label || !Number.isFinite(qty) || qty <= 0 || qty > 1000 || !Number.isFinite(unitUgx) || unitUgx < 0 || unitUgx > 500_000_000) continue;
    items.push({ label, kind, qty: Math.round(qty * 100) / 100, unitUgx: Math.round(unitUgx) });
  }
  const includes = Array.isArray(obj.includes)
    ? obj.includes.map((x) => String(x ?? "").trim().slice(0, 80)).filter(Boolean).slice(0, 8)
    : [];
  const excludes = Array.isArray(obj.excludes)
    ? obj.excludes.map((x) => String(x ?? "").trim().slice(0, 80)).filter(Boolean).slice(0, 8)
    : [];
  const w = Number(obj.warrantyDays);
  const warrantyDays = Number.isInteger(w) && w >= 0 && w <= 365 ? w : null;
  if (items.length === 0 && includes.length === 0 && excludes.length === 0 && warrantyDays == null) return null;
  return { items, includes, excludes, warrantyDays };
}

// ---------------------------------------------------------------------------
// Clean Utility & Extra Pricing Rules
// ---------------------------------------------------------------------------

export const DEFAULT_CLEAN_UTILITY_FEES = {
  waterFeeUgx: 15_000,
  powerFeeUgx: 15_000,
  haulAwayFeeUgx: 25_000,
} as const;

/** Categories where water/power utility readiness matters in Uganda (car wash, pressure wash, sofa/carpet extraction, tank clean). */
export function cleanNeedsUtilities(category: string, serviceId: string): { water: boolean; power: boolean; waste: boolean } {
  const c = category.toLowerCase();
  if (c === "car" || c === "vehicle") return { water: true, power: true, waste: false };
  if (c === "household" || c === "upholstery") return { water: true, power: true, waste: false };
  if (c === "compound") return { water: false, power: false, waste: true };
  if (serviceId.includes("post_build") || serviceId.includes("deep") || serviceId.includes("water_tank")) {
    return { water: true, power: true, waste: serviceId.includes("post_build") };
  }
  return { water: false, power: false, waste: false };
}

// ---------------------------------------------------------------------------
// Hire (Talent) Ugandan Role Wage Benchmarks & Guided Prompts
// ---------------------------------------------------------------------------

export type HireCategoryGuide = {
  categoryId: string;
  dailyMinUgx: number;
  dailyAvgUgx: number;
  dailyMaxUgx: number;
  monthlyAvgUgx: number;
  scopeChips: string[];
  defaultPerks: string[];
};

export const HIRE_SITE_PERKS = [
  "Lunch provided",
  "Transport refund included",
  "Tools & materials on site",
  "Protective gear provided",
  "Accommodation / live-in",
] as const;

export const DEFAULT_HIRE_CATEGORY_GUIDES: Record<string, HireCategoryGuide> = {
  "home-and-domestic": {
    categoryId: "home-and-domestic",
    dailyMinUgx: 20_000,
    dailyAvgUgx: 25_000,
    dailyMaxUgx: 40_000,
    monthlyAvgUgx: 300_000,
    scopeChips: ["8am – 5pm day shift", "General cleaning & ironing", "Family meal prep", "LC1 & National ID required"],
    defaultPerks: ["Lunch provided"],
  },
  "childcare-and-elder-care": {
    categoryId: "childcare-and-elder-care",
    dailyMinUgx: 25_000,
    dailyAvgUgx: 35_000,
    dailyMaxUgx: 55_000,
    monthlyAvgUgx: 380_000,
    scopeChips: ["Infant / toddler experience", "First-aid & hygiene", "References required", "Daytime care"],
    defaultPerks: ["Lunch provided"],
  },
  "construction-and-site": {
    categoryId: "construction-and-site",
    dailyMinUgx: 20_000,
    dailyAvgUgx: 40_000,
    dailyMaxUgx: 60_000,
    monthlyAvgUgx: 900_000,
    scopeChips: ["7:30am – 5pm site shift", "Bricklaying / plastering", "Site porter / mixing", "Safety boots required"],
    defaultPerks: ["Tools & materials on site", "Lunch provided"],
  },
  "building-trades": {
    categoryId: "building-trades",
    dailyMinUgx: 35_000,
    dailyAvgUgx: 50_000,
    dailyMaxUgx: 75_000,
    monthlyAvgUgx: 1_100_000,
    scopeChips: ["Bring own trade tools", "Materials already on site", "Clean finishing required", "Inspect & agree milestones"],
    defaultPerks: ["Materials on site"],
  },
  "driving-and-transport": {
    categoryId: "driving-and-transport",
    dailyMinUgx: 35_000,
    dailyAvgUgx: 50_000,
    dailyMaxUgx: 85_000,
    monthlyAvgUgx: 750_000,
    scopeChips: ["Valid Uganda Driving Permit", "Town & upcountry routes", "Defensive driving", "5+ years clean record"],
    defaultPerks: ["Lunch provided"],
  },
  "events-and-entertainment": {
    categoryId: "events-and-entertainment",
    dailyMinUgx: 40_000,
    dailyAvgUgx: 75_000,
    dailyMaxUgx: 200_000,
    monthlyAvgUgx: 1_000_000,
    scopeChips: ["Kwanjula / Wedding / Corporate", "Smart dress code", "Setup + teardown", "Punctual arrival"],
    defaultPerks: ["Lunch provided", "Transport refund included"],
  },
  "hospitality-and-catering": {
    categoryId: "hospitality-and-catering",
    dailyMinUgx: 30_000,
    dailyAvgUgx: 50_000,
    dailyMaxUgx: 100_000,
    monthlyAvgUgx: 600_000,
    scopeChips: ["Local & continental dishes", "Food hygiene standards", "Buffet service", "Kitchen cleanup included"],
    defaultPerks: ["Lunch provided"],
  },
  "education-and-tutoring": {
    categoryId: "education-and-tutoring",
    dailyMinUgx: 30_000,
    dailyAvgUgx: 45_000,
    dailyMaxUgx: 80_000,
    monthlyAvgUgx: 650_000,
    scopeChips: ["UNEB (PLE / UCE / UACE)", "2-hour home sessions", "Weekend / evening", "Past papers & revision"],
    defaultPerks: ["Transport refund included"],
  },
  "tourism-and-travel": {
    categoryId: "tourism-and-travel",
    dailyMinUgx: 60_000,
    dailyAvgUgx: 100_000,
    dailyMaxUgx: 200_000,
    monthlyAvgUgx: 1_500_000,
    scopeChips: ["Licensed tour / safari guide", "Fluent English + local languages", "Upcountry park knowledge"],
    defaultPerks: ["Accommodation / live-in", "Lunch provided"],
  },
  "farm-and-agriculture": {
    categoryId: "farm-and-agriculture",
    dailyMinUgx: 15_000,
    dailyAvgUgx: 22_000,
    dailyMaxUgx: 40_000,
    monthlyAvgUgx: 350_000,
    scopeChips: ["Weeding / clearing / planting", "Poultry / dairy care", "Irrigation & spraying", "Early morning start"],
    defaultPerks: ["Tools & materials on site", "Lunch provided"],
  },
  "office-and-admin": {
    categoryId: "office-and-admin",
    dailyMinUgx: 30_000,
    dailyAvgUgx: 45_000,
    dailyMaxUgx: 80_000,
    monthlyAvgUgx: 800_000,
    scopeChips: ["Excel / QuickBooks / Tally", "Front-desk communication", "8:30am – 5pm", "Organised filing"],
    defaultPerks: ["Lunch provided"],
  },
  "beauty-and-wellness": {
    categoryId: "beauty-and-wellness",
    dailyMinUgx: 30_000,
    dailyAvgUgx: 55_000,
    dailyMaxUgx: 120_000,
    monthlyAvgUgx: 650_000,
    scopeChips: ["Home-call kit included", "Bridal / event styling", "Clean sterilised tools"],
    defaultPerks: ["Transport refund included"],
  },
  "tech-and-creative": {
    categoryId: "tech-and-creative",
    dailyMinUgx: 50_000,
    dailyAvgUgx: 90_000,
    dailyMaxUgx: 200_000,
    monthlyAvgUgx: 1_500_000,
    scopeChips: ["Portfolio samples required", "Clear deliverables & source files", "Fast turnaround"],
    defaultPerks: [],
  },
  "health-care": {
    categoryId: "health-care",
    dailyMinUgx: 50_000,
    dailyAvgUgx: 80_000,
    dailyMaxUgx: 150_000,
    monthlyAvgUgx: 1_200_000,
    scopeChips: ["Valid practicing licence", "Home nursing / post-op care", "Day or 12-hour night shift"],
    defaultPerks: ["Lunch provided", "Transport refund included"],
  },
  "shop-and-sales": {
    categoryId: "shop-and-sales",
    dailyMinUgx: 20_000,
    dailyAvgUgx: 30_000,
    dailyMaxUgx: 50_000,
    monthlyAvgUgx: 450_000,
    scopeChips: ["Stock counting & mobile money", "Honest daily balancing", "Customer-friendly"],
    defaultPerks: ["Lunch provided"],
  },
  "auto-and-mechanics": {
    categoryId: "auto-and-mechanics",
    dailyMinUgx: 45_000,
    dailyAvgUgx: 65_000,
    dailyMaxUgx: 120_000,
    monthlyAvgUgx: 1_100_000,
    scopeChips: ["Bring spanners & OBD scanner", "Japanese / European vehicles", "Roadside or workshop"],
    defaultPerks: ["Transport refund included"],
  },
  "security-and-protection": {
    categoryId: "security-and-protection",
    dailyMinUgx: 25_000,
    dailyAvgUgx: 35_000,
    dailyMaxUgx: 60_000,
    monthlyAvgUgx: 450_000,
    scopeChips: ["LC1 & police clearance", "Night / day gate shift", "Alert & disciplined"],
    defaultPerks: ["Accommodation / live-in"],
  },
  "cleaning-and-facilities": {
    categoryId: "cleaning-and-facilities",
    dailyMinUgx: 25_000,
    dailyAvgUgx: 35_000,
    dailyMaxUgx: 60_000,
    monthlyAvgUgx: 450_000,
    scopeChips: ["Deep scrub & washrooms", "Fumigation PPE", "Compound & drainage tidy"],
    defaultPerks: ["Tools & materials on site"],
  },
  "tailoring-and-textiles": {
    categoryId: "tailoring-and-textiles",
    dailyMinUgx: 25_000,
    dailyAvgUgx: 40_000,
    dailyMaxUgx: 75_000,
    monthlyAvgUgx: 600_000,
    scopeChips: ["Neat stitching & fitting", "Gomesi / Kanzu / Suits / Uniforms", "On-time delivery"],
    defaultPerks: [],
  },
  "energy-water-and-utilities": {
    categoryId: "energy-water-and-utilities",
    dailyMinUgx: 50_000,
    dailyAvgUgx: 75_000,
    dailyMaxUgx: 140_000,
    monthlyAvgUgx: 1_300_000,
    scopeChips: ["ERA / solar certified", "Bring multimeter & safety harness", "Clean conduit work"],
    defaultPerks: ["Transport refund included"],
  },
  "sports-and-fitness": {
    categoryId: "sports-and-fitness",
    dailyMinUgx: 35_000,
    dailyAvgUgx: 55_000,
    dailyMaxUgx: 100_000,
    monthlyAvgUgx: 800_000,
    scopeChips: ["1-on-1 or group session", "Morning / evening slot", "Certified coach / referee"],
    defaultPerks: [],
  },
};

export function parseHireRoleGuides(raw: unknown): Record<string, HireCategoryGuide> {
  if (!raw) return DEFAULT_HIRE_CATEGORY_GUIDES;
  let obj: Record<string, unknown> | null = null;
  if (typeof raw === "string") {
    try { obj = JSON.parse(raw) as Record<string, unknown>; } catch { return DEFAULT_HIRE_CATEGORY_GUIDES; }
  } else if (typeof raw === "object" && !Array.isArray(raw)) {
    obj = raw as Record<string, unknown>;
  }
  if (!obj) return DEFAULT_HIRE_CATEGORY_GUIDES;
  const out: Record<string, HireCategoryGuide> = { ...DEFAULT_HIRE_CATEGORY_GUIDES };
  for (const [key, val] of Object.entries(obj)) {
    if (!val || typeof val !== "object" || !(key in out)) continue;
    const r = val as Record<string, unknown>;
    const base = out[key]!;
    const min = Number(r.dailyMinUgx);
    const avg = Number(r.dailyAvgUgx);
    const max = Number(r.dailyMaxUgx);
    const monthly = Number(r.monthlyAvgUgx);
    const dailyMinUgx = Number.isInteger(min) && min >= 1000 ? min : base.dailyMinUgx;
    const dailyMaxUgx = Number.isInteger(max) && max >= dailyMinUgx ? max : Math.max(dailyMinUgx, base.dailyMaxUgx);
    const dailyAvgUgx = Number.isInteger(avg) && avg >= dailyMinUgx && avg <= dailyMaxUgx ? avg : Math.min(dailyMaxUgx, Math.max(dailyMinUgx, base.dailyAvgUgx));
    const monthlyAvgUgx = Number.isInteger(monthly) && monthly >= dailyMinUgx ? monthly : base.monthlyAvgUgx;
    const scopeChips = Array.isArray(r.scopeChips)
      ? r.scopeChips.map((s) => String(s ?? "").trim().slice(0, 60)).filter(Boolean).slice(0, 8)
      : base.scopeChips;
    out[key] = { ...base, dailyMinUgx, dailyAvgUgx, dailyMaxUgx, monthlyAvgUgx, scopeChips: scopeChips.length ? scopeChips : base.scopeChips };
  }
  return out;
}

/** Resolve a `talent_categories` id (e.g. `thc_building-trades`, `thr_building-trades__plumber`, `tcat_repairs`) to a guide. */
export function guideForTalentCategory(categoryId: string, guides: Record<string, HireCategoryGuide> = DEFAULT_HIRE_CATEGORY_GUIDES): HireCategoryGuide | null {
  if (!categoryId) return null;
  if (guides[categoryId]) return guides[categoryId]!;
  if (categoryId.startsWith("thc_")) {
    const slug = categoryId.slice(4);
    if (guides[slug]) return guides[slug]!;
  }
  if (categoryId.startsWith("thr_")) {
    const slug = categoryId.slice(4).split("__")[0] ?? "";
    if (guides[slug]) return guides[slug]!;
  }
  const legacyMap: Record<string, string> = {
    tcat_cleaning: "home-and-domestic",
    tcat_repairs: "building-trades",
    tcat_driving: "driving-and-transport",
    tcat_events: "events-and-entertainment",
    tcat_care: "childcare-and-elder-care",
    tcat_tech: "tech-and-creative",
    tcat_admin: "office-and-admin",
    tcat_labour: "construction-and-site",
  };
  const mapped = legacyMap[categoryId];
  return mapped ? (guides[mapped] ?? null) : null;
}

/** Job Readiness Score (0–100) for inline customer coaching before posting. */
export function computeFixReadinessScore(input: {
  hasSubservice: boolean;
  answersCount: number;
  hasVehicle?: boolean;
  needsVehicle?: boolean;
  hasPhoto: boolean;
  hasVoice: boolean;
  noteLength: number;
  hasPin: boolean;
}): { score: number; tier: "Basic" | "Clear" | "Quote-Ready"; tips: string[] } {
  let score = 20;
  const tips: string[] = [];
  if (input.hasSubservice || input.answersCount >= 2) score += 25;
  if (input.needsVehicle) {
    if (input.hasVehicle) score += 20;
    else tips.push("Select your vehicle make & model so mechanics price exact parts");
  } else {
    score += 15;
  }
  if (input.hasPhoto || input.hasVoice) score += 20;
  else tips.push("Add a photo or voice note — jobs with media get quotes 2× faster");
  if (input.noteLength >= 12) score += 10;
  else tips.push("Add a short note (parking spot, brand, or when it started)");
  if (input.hasPin) score += 10;
  score = Math.min(100, score);
  const tier = score >= 80 ? "Quote-Ready" : score >= 55 ? "Clear" : "Basic";
  return { score, tier, tips: tips.slice(0, 2) };
}
