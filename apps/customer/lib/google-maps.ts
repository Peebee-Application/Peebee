"use client";

import { loadScript } from "./load-script";

export type GoogleLatLng = { lat: () => number; lng: () => number };
export type GoogleLatLngLiteral = { lat: number; lng: number };

export type GoogleGeocoderComponent = { types: string[]; long_name: string };
export type GoogleGeocoderResult = {
  address_components: GoogleGeocoderComponent[];
  formatted_address: string;
  geometry?: { location?: GoogleLatLng };
};

export type GoogleMapInstance = {
  setCenter: (pos: GoogleLatLngLiteral) => void;
  panTo: (pos: GoogleLatLngLiteral) => void;
  setZoom: (zoom: number) => void;
  getZoom: () => number | undefined;
  getBounds: () => { contains: (pos: GoogleLatLngLiteral) => boolean } | null | undefined;
  fitBounds: (bounds: GoogleLatLngBoundsInstance, padding?: number | { top?: number; right?: number; bottom?: number; left?: number }) => void;
  addListener: (event: string, handler: (e: { latLng?: GoogleLatLng }) => void) => { remove: () => void };
};

export type GoogleMarkerInstance = {
  setPosition: (pos: GoogleLatLngLiteral) => void;
  getPosition: () => GoogleLatLng | null | undefined;
  setIcon: (icon: unknown) => void;
  setMap: (map: GoogleMapInstance | null) => void;
};

export type GooglePolylineInstance = {
  setPath: (path: GoogleLatLngLiteral[]) => void;
  setOptions: (opts: Record<string, unknown>) => void;
  setMap: (map: GoogleMapInstance | null) => void;
};

export type GoogleCircleInstance = {
  setCenter: (pos: GoogleLatLngLiteral) => void;
  setRadius: (meters: number) => void;
  getBounds: () => GoogleLatLngBoundsInstance | null | undefined;
  setMap: (map: GoogleMapInstance | null) => void;
};

export type GoogleLatLngBoundsInstance = {
  extend: (pos: GoogleLatLngLiteral) => void;
};

export type GoogleDirectionsResult = {
  routes?: Array<{
    overview_path?: GoogleLatLng[];
    legs?: Array<{
      distance?: { value?: number };
      duration?: { value?: number };
    }>;
  }>;
};

export type GoogleAutocompletePrediction = {
  place_id: string;
  description: string;
  structured_formatting?: { main_text?: string; secondary_text?: string };
};

export type GoogleMapsApi = {
  Map: new (el: HTMLElement, opts: Record<string, unknown>) => GoogleMapInstance;
  Marker: new (opts: Record<string, unknown>) => GoogleMarkerInstance;
  Polyline: new (opts: Record<string, unknown>) => GooglePolylineInstance;
  Circle: new (opts: Record<string, unknown>) => GoogleCircleInstance;
  LatLngBounds: new () => GoogleLatLngBoundsInstance;
  Size: new (w: number, h: number) => unknown;
  Point: new (x: number, y: number) => unknown;
  DirectionsService: new () => {
    route: (
      req: Record<string, unknown>,
      cb: (result: GoogleDirectionsResult | null, status: string) => void,
    ) => void;
  };
  Geocoder: new () => {
    geocode: (
      req: Record<string, unknown>,
      cb: (results: GoogleGeocoderResult[] | null, status: string) => void,
    ) => void;
  };
  places?: {
    Autocomplete: new (input: HTMLInputElement, opts: Record<string, unknown>) => {
      addListener: (event: string, handler: () => void) => void;
      getPlace: () => { geometry?: { location?: GoogleLatLng }; formatted_address?: string };
    };
    AutocompleteService: new () => {
      getPlacePredictions: (
        req: Record<string, unknown>,
        cb: (predictions: GoogleAutocompletePrediction[] | null, status: string) => void,
      ) => void;
    };
  };
  event?: { clearInstanceListeners: (instance: unknown) => void };
};

type GoogleWindow = Window & {
  google?: { maps?: GoogleMapsApi };
  gm_authFailure?: () => void;
};

let authFailed = false;
const authFailureListeners = new Set<() => void>();

export function hasGoogleMapsAuthFailed(): boolean {
  return authFailed;
}

export function onGoogleMapsAuthFailure(cb: () => void): () => void {
  if (authFailed) {
    cb();
    return () => {};
  }
  authFailureListeners.add(cb);
  return () => {
    authFailureListeners.delete(cb);
  };
}

function installAuthFailureHook() {
  if (typeof window === "undefined") return;
  const w = window as GoogleWindow;
  const prev = w.gm_authFailure;
  if ((prev as { __peebee?: boolean } | undefined)?.__peebee) return;
  const handler = () => {
    authFailed = true;
    authFailureListeners.forEach((cb) => {
      try {
        cb();
      } catch {}
    });
    prev?.();
  };
  (handler as { __peebee?: boolean }).__peebee = true;
  w.gm_authFailure = handler;
}

export function getGoogleMapsApi(): GoogleMapsApi | null {
  if (typeof window === "undefined" || authFailed) return null;
  const maps = (window as GoogleWindow).google?.maps;
  return maps && typeof maps.Map === "function" ? maps : null;
}

/** Loads the Google Maps JavaScript SDK once and resolves once `google.maps.Map` is ready.
 * Returns null if loading fails or Google signals an auth/billing failure so callers can
 * cleanly fall back to the default OpenStreetMap/Leaflet stack. */
export async function loadGoogleMaps(apiKey: string): Promise<GoogleMapsApi | null> {
  if (typeof window === "undefined" || !apiKey || authFailed) return null;
  installAuthFailureHook();
  const ready = getGoogleMapsApi();
  if (ready) return ready;

  try {
    await loadScript(
      `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&libraries=places`,
      "peebee-google-maps",
    );
  } catch {
    return null;
  }

  // Handle cases where another component loaded the script with `loading=async`.
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    if (authFailed) return null;
    const api = getGoogleMapsApi();
    if (api) return api;
    await new Promise((r) => setTimeout(r, 50));
  }
  return getGoogleMapsApi();
}

export type DrivingRoute = {
  coordinates: [number, number][];
  distanceMeters: number;
  durationSeconds: number;
};

/** Computes a driving route via Google Maps DirectionsService (browser-safe with HTTP referrer keys).
 * Returns null if Google Maps isn't available or DirectionsService fails, so callers fall back to OSRM. */
export async function fetchGoogleDrivingRoute(
  apiKey: string,
  from: GoogleLatLngLiteral,
  to: GoogleLatLngLiteral,
  signal?: AbortSignal,
): Promise<DrivingRoute | null> {
  if (signal?.aborted) return null;
  const maps = await loadGoogleMaps(apiKey);
  if (!maps || signal?.aborted) return null;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: DrivingRoute | null) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const onAbort = () => finish(null);
    signal?.addEventListener("abort", onAbort, { once: true });

    try {
      const service = new maps.DirectionsService();
      service.route(
        {
          origin: from,
          destination: to,
          travelMode: "DRIVING",
        },
        (result, status) => {
          signal?.removeEventListener("abort", onAbort);
          if (status !== "OK" || !result?.routes?.[0]) {
            finish(null);
            return;
          }
          const route = result.routes[0];
          const path = route.overview_path ?? [];
          if (path.length < 2) {
            finish(null);
            return;
          }
          const coordinates: [number, number][] = path.map((pt) => [pt.lat(), pt.lng()]);
          const legs = route.legs ?? [];
          const distanceMeters = legs.reduce((sum, leg) => sum + (leg.distance?.value ?? 0), 0);
          const durationSeconds = legs.reduce((sum, leg) => sum + (leg.duration?.value ?? 0), 0);
          finish({ coordinates, distanceMeters, durationSeconds });
        },
      );
    } catch {
      signal?.removeEventListener("abort", onAbort);
      finish(null);
    }
  });
}

function pickGoogleArea(components: GoogleGeocoderComponent[]): string | null {
  const byType = (type: string) => components.find((c) => c.types.includes(type))?.long_name;
  return byType("sublocality") || byType("neighborhood") || byType("locality") || byType("administrative_area_level_2") || null;
}

function pickGoogleCity(components: GoogleGeocoderComponent[]): string | null {
  const byType = (type: string) => components.find((c) => c.types.includes(type))?.long_name;
  return byType("locality") || byType("administrative_area_level_2") || byType("administrative_area_level_1") || null;
}

export type GooglePlaceResult = {
  label: string;
  area: string | null;
  city: string | null;
  address: string;
  lat: number;
  lng: number;
};

/** Reverse-geocodes coordinates using Google Maps Geocoder. Returns null on error so callers fall back to Nominatim. */
export async function googleReverseGeocode(apiKey: string, lat: number, lng: number): Promise<GooglePlaceResult | null> {
  const maps = await loadGoogleMaps(apiKey);
  if (!maps) return null;

  return new Promise((resolve) => {
    try {
      const geocoder = new maps.Geocoder();
      geocoder.geocode({ location: { lat, lng } }, (results, status) => {
        if (status !== "OK" || !results?.[0]) {
          resolve(null);
          return;
        }
        const top = results[0];
        const parts = top.formatted_address.split(",").map((p) => p.trim());
        resolve({
          label: parts[0] || top.formatted_address,
          area: pickGoogleArea(top.address_components),
          city: pickGoogleCity(top.address_components),
          address: top.formatted_address,
          lat,
          lng,
        });
      });
    } catch {
      resolve(null);
    }
  });
}

/** Searches places in Uganda via Google Places AutocompleteService + Geocoder.
 * Returns null if Google isn't available or fails, so callers fall back to Nominatim. */
export async function googleSearchPlaces(
  apiKey: string,
  query: string,
  near?: GoogleLatLngLiteral | null,
): Promise<GooglePlaceResult[] | null> {
  const maps = await loadGoogleMaps(apiKey);
  if (!maps?.places?.AutocompleteService) return null;

  const predictions = await new Promise<GoogleAutocompletePrediction[] | null>((resolve) => {
    try {
      const service = new maps.places!.AutocompleteService();
      const req: Record<string, unknown> = {
        input: query,
        componentRestrictions: { country: "ug" },
      };
      if (near) {
        req.locationBias = {
          north: near.lat + 0.4,
          south: near.lat - 0.4,
          east: near.lng + 0.4,
          west: near.lng - 0.4,
        };
      }
      service.getPlacePredictions(req, (preds, status) => {
        if (status === "ZERO_RESULTS") {
          resolve([]);
          return;
        }
        if (status !== "OK" || !preds) {
          resolve(null);
          return;
        }
        resolve(preds.slice(0, 6));
      });
    } catch {
      resolve(null);
    }
  });

  if (predictions === null) return null;
  if (predictions.length === 0) return [];

  const geocoder = new maps.Geocoder();
  const resolved = await Promise.all(
    predictions.map(
      (p) =>
        new Promise<GooglePlaceResult | null>((resolve) => {
          try {
            geocoder.geocode({ placeId: p.place_id }, (results, status) => {
              const top = status === "OK" ? results?.[0] : undefined;
              const loc = top?.geometry?.location;
              if (!top || !loc) {
                resolve(null);
                return;
              }
              resolve({
                label: p.structured_formatting?.main_text?.trim() || top.formatted_address.split(",")[0]?.trim() || p.description,
                area: pickGoogleArea(top.address_components),
                city: pickGoogleCity(top.address_components),
                address: top.formatted_address || p.description,
                lat: loc.lat(),
                lng: loc.lng(),
              });
            });
          } catch {
            resolve(null);
          }
        }),
    ),
  );

  return resolved.filter((r): r is GooglePlaceResult => r !== null);
}

// ---- Peebee-branded SVG marker icons for Google Maps -----------------------

function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

export function makeGoogleIcon(maps: GoogleMapsApi, svg: string, width: number, height: number, anchorX: number, anchorY: number) {
  return {
    url: svgDataUrl(svg),
    scaledSize: new maps.Size(width, height),
    anchor: new maps.Point(anchorX, anchorY),
  };
}

export function googleMeIcon(maps: GoogleMapsApi) {
  return makeGoogleIcon(
    maps,
    `<svg width="30" height="30" viewBox="0 0 30 30" xmlns="http://www.w3.org/2000/svg"><circle cx="15" cy="15" r="14" fill="#C9A227" fill-opacity="0.25"/><circle cx="15" cy="15" r="7.5" fill="#C9A227" stroke="#FDFBF7" stroke-width="3"/></svg>`,
    30,
    30,
    15,
    15,
  );
}

export function googleYouBlueIcon(maps: GoogleMapsApi) {
  return makeGoogleIcon(
    maps,
    `<svg width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><circle cx="12" cy="12" r="10" fill="#2563EB" fill-opacity="0.2"/><circle cx="12" cy="12" r="6.5" fill="#2563EB" stroke="#FDFBF7" stroke-width="2.5"/></svg>`,
    24,
    24,
    12,
    12,
  );
}

export function googlePickupIcon(maps: GoogleMapsApi) {
  return makeGoogleIcon(
    maps,
    `<svg width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><circle cx="12" cy="12" r="8" fill="#0A0A0A" stroke="#FDFBF7" stroke-width="3.5"/></svg>`,
    24,
    24,
    12,
    12,
  );
}

export function googleDestinationIcon(maps: GoogleMapsApi, fill = "#C9A227", stroke = "#0A0A0A") {
  return makeGoogleIcon(
    maps,
    `<svg width="38" height="38" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12 22s7-7.94 7-12.75A7 7 0 0 0 5 9.25C5 14.06 12 22 12 22Z" fill="${fill}" stroke="${stroke}" stroke-width="1.1"/><circle cx="12" cy="9.4" r="2.6" fill="#FDFBF7"/></svg>`,
    38,
    38,
    19,
    36,
  );
}

export function googleRiderIcon(maps: GoogleMapsApi) {
  return makeGoogleIcon(
    maps,
    `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="12" cy="12" r="9" fill="#0A0A0A" fill-opacity="0.15"/><circle cx="12" cy="12" r="7" fill="#C9A227" stroke="#FDFBF7" stroke-width="2.5"/></svg>`,
    26,
    26,
    13,
    13,
  );
}

export function googleLabelledRiderIcon(maps: GoogleMapsApi, label: string) {
  const safe = label.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return makeGoogleIcon(
    maps,
    `<svg width="100" height="46" viewBox="0 0 100 46" xmlns="http://www.w3.org/2000/svg"><rect x="10" y="1" width="80" height="18" rx="9" fill="#0A0A0A"/><text x="50" y="13" text-anchor="middle" fill="#FDFBF7" font-family="system-ui,sans-serif" font-size="10" font-weight="700">${safe}</text><circle cx="50" cy="33" r="9" fill="#0A0A0A" fill-opacity="0.15"/><circle cx="50" cy="33" r="7" fill="#C9A227" stroke="#FDFBF7" stroke-width="2.5"/></svg>`,
    100,
    46,
    50,
    33,
  );
}

export function googleStopIcon(maps: GoogleMapsApi, n: number, done = false) {
  const bg = done ? "#2FA86A" : "#0A0A0A";
  const fg = done ? "#FFFFFF" : "#E8C55A";
  const text = done ? "✓" : String(n);
  return makeGoogleIcon(
    maps,
    `<svg width="28" height="28" viewBox="0 0 28 28" xmlns="http://www.w3.org/2000/svg"><circle cx="14" cy="14" r="12" fill="${bg}" stroke="#FDFBF7" stroke-width="2"/><text x="14" y="18.5" text-anchor="middle" fill="${fg}" font-family="system-ui,sans-serif" font-size="13" font-weight="700">${text}</text></svg>`,
    28,
    28,
    14,
    14,
  );
}

const TRADE_GLYPH: Record<"clean" | "laundry" | "fix", string> = {
  clean: '<path d="M12 4l1.6 4.4L18 10l-4.4 1.6L12 16l-1.6-4.4L6 10l4.4-1.6z" fill="currentColor"/>',
  laundry: '<rect x="6" y="5" width="12" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="13" r="3" fill="none" stroke="currentColor" stroke-width="2"/>',
  fix: '<path d="M14.5 5.5a3.5 3.5 0 0 0-4.3 4.3L5.5 14.5l2 2 4.7-4.7a3.5 3.5 0 0 0 4.3-4.3l-2 2-2-2z" fill="currentColor"/>',
};
const TRADE_STYLE: Record<"clean" | "laundry" | "fix", [bg: string, fg: string, border: string]> = {
  clean: ["#C9A227", "#0A0A0A", "#FDFBF7"],
  laundry: ["#FDFBF7", "#9A7A12", "#C9A227"],
  fix: ["#0A0A0A", "#E8C55A", "#FDFBF7"],
};

export function googleTradePinIcon(maps: GoogleMapsApi, type: "clean" | "laundry" | "fix") {
  const [bg, fg, border] = TRADE_STYLE[type];
  return makeGoogleIcon(
    maps,
    `<svg width="32" height="32" viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg"><circle cx="16" cy="16" r="14" fill="${bg}" stroke="${border}" stroke-width="2"/><g transform="translate(8,8) scale(0.666)" color="${fg}">${TRADE_GLYPH[type]}</g></svg>`,
    32,
    32,
    16,
    16,
  );
}
