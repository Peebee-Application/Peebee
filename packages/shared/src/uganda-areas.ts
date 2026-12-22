/**
 * Authoritative structured Ugandan administrative areas for Clarion Petitions
 * geographic eligibility and informal local addresses (no numbered street or
 * GPS coordinates required).
 *
 * Hierarchy: District -> Municipality / Division / Sub-county -> Ward / Parish -> Village / Cell.
 * Area codes follow stable hierarchical prefixes so an eligibility rule on
 * `UG-WKS-ENT` (Entebbe Municipality) automatically matches Division A,
 * Division B, and all wards/villages within Entebbe while excluding out-of-area
 * districts such as Kampala or Mukono.
 */

import { UGANDA_DISTRICTS } from "./uganda-locations.js";

export interface UgandaMunicipality {
  code: string;
  name: string;
  wards: readonly string[];
}

export interface UgandaAreaDistrict {
  code: string;
  name: string;
  municipalities: readonly UgandaMunicipality[];
}

export interface StructuredUgandaAddress {
  districtCode: string;
  districtName: string;
  municipalityCode?: string | null;
  municipalityName?: string | null;
  ward?: string | null;
  village?: string | null;
  landmark?: string | null;
  streetAddress?: string | null;
}

export const FEATURED_UGANDA_AREAS: readonly UgandaAreaDistrict[] = [
  {
    code: "UG-WKS",
    name: "Wakiso",
    municipalities: [
      {
        code: "UG-WKS-ENT",
        name: "Entebbe Municipality",
        wards: [
          "Division A — Central",
          "Division A — Bugonga",
          "Division A — Katabi-Busambaga",
          "Division A — Kitoro",
          "Division A — Manyago",
          "Division B — Nakiwogo",
          "Division B — Kigungu",
          "Division B — Kiwafu",
          "Division B — Lugonjo-Nakiwogo",
          "Division B — Nkumba-Entebbe",
        ],
      },
      {
        code: "UG-WKS-ENT-DIVA",
        name: "Entebbe Division A",
        wards: ["Central", "Bugonga", "Katabi-Busambaga", "Kitoro", "Manyago"],
      },
      {
        code: "UG-WKS-ENT-DIVB",
        name: "Entebbe Division B",
        wards: ["Nakiwogo", "Kigungu", "Kiwafu", "Lugonjo-Nakiwogo"],
      },
      {
        code: "UG-WKS-KAT",
        name: "Katabi Town Council",
        wards: ["Abaita Ababiri", "Kisubi", "Kitala", "Nkumba", "Naleeba"],
      },
      {
        code: "UG-WKS-KIRA",
        name: "Kira Municipality",
        wards: ["Bweyogerere", "Kira", "Kireka", "Kirinya", "Kimwanyi", "Namugongo"],
      },
      {
        code: "UG-WKS-MAK",
        name: "Makindye-Ssabagabo Municipality",
        wards: ["Bunamwaya", "Busabala", "Masajja", "Mutundwe", "Ndejje", "Seguku"],
      },
      {
        code: "UG-WKS-NAN",
        name: "Nansana Municipality",
        wards: ["Busukuma", "Gombe", "Nabweru", "Nansana"],
      },
      {
        code: "UG-WKS-KAJ",
        name: "Kajjansi Town Council",
        wards: ["Bweya", "Kajjansi", "Kitende", "Nakigalala", "Sisa"],
      },
    ],
  },
  {
    code: "UG-KLA",
    name: "Kampala",
    municipalities: [
      {
        code: "UG-KLA-CEN",
        name: "Kampala Central Division",
        wards: ["Bukesa", "Civic Centre", "Kamwokya", "Kololo", "Nakasero", "Old Kampala"],
      },
      {
        code: "UG-KLA-KAW",
        name: "Kawempe Division",
        wards: ["Bwaise", "Kanyanya", "Kawempe", "Kazo", "Kyebando", "Makerere", "Wandegeya"],
      },
      {
        code: "UG-KLA-MAK",
        name: "Makindye Division",
        wards: ["Bukasa", "Ggaba", "Kabalagala", "Kansanga", "Kibuli", "Muyenga", "Nsambya"],
      },
      {
        code: "UG-KLA-NAK",
        name: "Nakawa Division",
        wards: ["Bugolobi", "Bukoto", "Butabika", "Kiswa", "Kyanja", "Luzira", "Ntinda"],
      },
      {
        code: "UG-KLA-RUB",
        name: "Rubaga Division",
        wards: ["Busega", "Kabowa", "Kasubi", "Lungujja", "Mengo", "Nateete", "Rubaga"],
      },
    ],
  },
  {
    code: "UG-MKN",
    name: "Mukono",
    municipalities: [
      {
        code: "UG-MKN-MUN",
        name: "Mukono Municipality",
        wards: ["Goma Division", "Mukono Central Division", "Ntawo", "Seeta"],
      },
    ],
  },
  {
    code: "UG-JNJ",
    name: "Jinja",
    municipalities: [
      {
        code: "UG-JNJ-CTY",
        name: "Jinja City",
        wards: ["Jinja North Division", "Jinja South Division", "Mpumudde", "Walukuba"],
      },
    ],
  },
  {
    code: "UG-MBR",
    name: "Mbarara",
    municipalities: [
      {
        code: "UG-MBR-CTY",
        name: "Mbarara City",
        wards: ["Mbarara City North", "Mbarara City South", "Kakoba", "Kamukuzi", "Nyamitanga"],
      },
    ],
  },
  {
    code: "UG-GUL",
    name: "Gulu",
    municipalities: [
      {
        code: "UG-GUL-CTY",
        name: "Gulu City",
        wards: ["Bardege-Layibi Division", "Pece-Laroo Division"],
      },
    ],
  },
  {
    code: "UG-MBL",
    name: "Mbale",
    municipalities: [
      {
        code: "UG-MBL-CTY",
        name: "Mbale City",
        wards: ["Industrial City Division", "Northern City Division"],
      },
    ],
  },
];

function slugifyCode(name: string): string {
  return name.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 12);
}

const FEATURED_BY_NAME = new Map<string, UgandaAreaDistrict>(
  FEATURED_UGANDA_AREAS.map((d) => [d.name.toLowerCase(), d]),
);

/** All Ugandan districts with stable area codes (featured districts include municipalities & wards). */
export const ALL_UGANDA_AREA_DISTRICTS: readonly UgandaAreaDistrict[] = UGANDA_DISTRICTS.map((name) => {
  const featured = FEATURED_BY_NAME.get(name.toLowerCase());
  if (featured) return featured;
  return {
    code: `UG-DIST-${slugifyCode(name)}`,
    name,
    municipalities: [],
  };
});

export interface AreaOption {
  code: string;
  label: string;
  level: "district" | "municipality";
  districtCode: string;
  districtName: string;
}

/** Selectable administrative areas for petition eligibility & affected locality. */
export const UGANDA_ELIGIBILITY_AREAS: readonly AreaOption[] = [
  ...FEATURED_UGANDA_AREAS.flatMap((d) => [
    {
      code: d.code,
      label: `${d.name} District`,
      level: "district" as const,
      districtCode: d.code,
      districtName: d.name,
    },
    ...d.municipalities.map((m) => ({
      code: m.code,
      label: `${m.name}, ${d.name}`,
      level: "municipality" as const,
      districtCode: d.code,
      districtName: d.name,
    })),
  ]),
  ...ALL_UGANDA_AREA_DISTRICTS.filter((d) => !FEATURED_BY_NAME.has(d.name.toLowerCase())).map((d) => ({
    code: d.code,
    label: `${d.name} District`,
    level: "district" as const,
    districtCode: d.code,
    districtName: d.name,
  })),
];

export function findUgandaDistrict(codeOrName: string): UgandaAreaDistrict | null {
  const q = codeOrName.trim().toLowerCase();
  if (!q) return null;
  return (
    ALL_UGANDA_AREA_DISTRICTS.find((d) => d.code.toLowerCase() === q || d.name.toLowerCase() === q) ?? null
  );
}

export function findUgandaAreaOption(code: string): AreaOption | null {
  const q = code.trim().toLowerCase();
  if (!q) return null;
  return UGANDA_ELIGIBILITY_AREAS.find((a) => a.code.toLowerCase() === q) ?? null;
}

/**
 * Evaluates whether a signer's structured Ugandan address matches an area-restricted
 * petition's required administrative area code.
 *
 * Rules:
 * - Never uses GPS or IP.
 * - Matches by hierarchical prefix: e.g. `UG-WKS-ENT-DIVB` is inside `UG-WKS-ENT`
 *   and `UG-WKS`.
 * - District-level restriction (`UG-WKS`) matches any municipality in that district.
 * - Municipality-level restriction (`UG-WKS-ENT`) matches exact municipality code
 *   or child division codes (`UG-WKS-ENT-DIVA`, `UG-WKS-ENT-DIVB`), or normalized
 *   municipality name fallback when district matches.
 */
export function matchesGeographicEligibility(
  requiredAreaCode: string | null | undefined,
  address: StructuredUgandaAddress,
): { eligible: boolean; reason: string } {
  const req = (requiredAreaCode ?? "").trim().toUpperCase();
  if (!req) {
    return { eligible: true, reason: "Open to all eligible Uganda residents." };
  }

  const dCode = (address.districtCode ?? "").trim().toUpperCase();
  const mCode = (address.municipalityCode ?? "").trim().toUpperCase();
  if (!dCode) {
    return { eligible: false, reason: "District is required to check geographic eligibility." };
  }

  // Exact match on district or municipality
  if (dCode === req || mCode === req) {
    return { eligible: true, reason: "Address matches the required administrative area." };
  }

  // Hierarchical prefix match: e.g. signer is UG-WKS-ENT-DIVB and petition requires UG-WKS-ENT or UG-WKS
  if (mCode && mCode.startsWith(`${req}-`)) {
    return { eligible: true, reason: "Address division falls within the required administrative area." };
  }

  // District-level requirement matches any address in that district
  const reqOption = findUgandaAreaOption(req);
  if (reqOption?.level === "district" && dCode === reqOption.districtCode.toUpperCase()) {
    return { eligible: true, reason: `Address is within ${reqOption.label}.` };
  }

  // Municipality-level requirement with Entebbe name match inside Wakiso
  if (reqOption?.level === "municipality" && dCode === reqOption.districtCode.toUpperCase()) {
    const reqNorm = reqOption.label.split(",")[0]!.trim().toLowerCase();
    const signerMun = (address.municipalityName ?? "").trim().toLowerCase();
    if (signerMun && (signerMun === reqNorm || signerMun.includes("entebbe") && reqNorm.includes("entebbe"))) {
      return { eligible: true, reason: `Address is within ${reqOption.label}.` };
    }
  }

  return {
    eligible: false,
    reason: reqOption
      ? `This petition is restricted to residents of ${reqOption.label}. Your address is outside this area.`
      : "Your address is outside the required geographic area for this petition.",
  };
}

/** Formats a structured Ugandan address cleanly for receipts and restricted registers. */
export function formatUgandaAddress(address: StructuredUgandaAddress): string {
  const parts = [
    address.streetAddress?.trim(),
    address.village?.trim() ? `Village/Cell: ${address.village.trim()}` : null,
    address.ward?.trim() ? `Ward/Parish: ${address.ward.trim()}` : null,
    address.municipalityName?.trim(),
    address.districtName?.trim() ? `${address.districtName.trim()} District` : null,
    address.landmark?.trim() ? `Near: ${address.landmark.trim()}` : null,
  ].filter(Boolean);
  return parts.join(", ");
}
