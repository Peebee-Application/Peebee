"use client";

import { loadScript } from "./load-script";

export type GoogleLatLng = { lat: () => number; lng: () => number };
export type GoogleLatLngLiteral = { lat: number; lng: number };

export type GoogleMapInstance = {
  setCenter: (pos: GoogleLatLngLiteral) => void;
  panTo: (pos: GoogleLatLngLiteral) => void;
  setZoom: (zoom: number) => void;
  getZoom: () => number | undefined;
};

export type GoogleMarkerInstance = {
  setPosition: (pos: GoogleLatLngLiteral) => void;
  setMap: (map: GoogleMapInstance | null) => void;
};

export type GooglePolylineInstance = {
  setPath: (path: GoogleLatLngLiteral[]) => void;
  setMap: (map: GoogleMapInstance | null) => void;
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

export type GoogleMapsApi = {
  Map: new (el: HTMLElement, opts: Record<string, unknown>) => GoogleMapInstance;
  Marker: new (opts: Record<string, unknown>) => GoogleMarkerInstance;
  Polyline: new (opts: Record<string, unknown>) => GooglePolylineInstance;
  Size: new (w: number, h: number) => unknown;
  Point: new (x: number, y: number) => unknown;
  DirectionsService: new () => {
    route: (
      req: Record<string, unknown>,
      cb: (result: GoogleDirectionsResult | null, status: string) => void,
    ) => void;
  };
};

type GoogleWindow = Window & {
  google?: { maps?: GoogleMapsApi };
  gm_authFailure?: () => void;
};

let authFailed = false;
const authFailureListeners = new Set<() => void>();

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

export async function fetchGoogleDrivingRoute(
  apiKey: string,
  from: GoogleLatLngLiteral,
  to: GoogleLatLngLiteral,
): Promise<DrivingRoute | null> {
  const maps = await loadGoogleMaps(apiKey);
  if (!maps) return null;

  return new Promise((resolve) => {
    try {
      const service = new maps.DirectionsService();
      service.route({ origin: from, destination: to, travelMode: "DRIVING" }, (result, status) => {
        if (status !== "OK" || !result?.routes?.[0]) {
          resolve(null);
          return;
        }
        const route = result.routes[0];
        const path = route.overview_path ?? [];
        if (path.length < 2) {
          resolve(null);
          return;
        }
        const legs = route.legs ?? [];
        resolve({
          coordinates: path.map((pt) => [pt.lat(), pt.lng()]),
          distanceMeters: legs.reduce((sum, leg) => sum + (leg.distance?.value ?? 0), 0),
          durationSeconds: legs.reduce((sum, leg) => sum + (leg.duration?.value ?? 0), 0),
        });
      });
    } catch {
      resolve(null);
    }
  });
}

function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

export function googleRiderIcon(maps: GoogleMapsApi) {
  return {
    url: svgDataUrl(
      `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="12" cy="12" r="9" fill="#0A0A0A" fill-opacity="0.15"/><circle cx="12" cy="12" r="7" fill="#C9A227" stroke="#FDFBF7" stroke-width="2.5"/></svg>`,
    ),
    scaledSize: new maps.Size(26, 26),
    anchor: new maps.Point(13, 13),
  };
}

export function googleDestinationIcon(maps: GoogleMapsApi) {
  return {
    url: svgDataUrl(
      `<svg width="30" height="30" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12 22s7-7.94 7-12.75A7 7 0 0 0 5 9.25C5 14.06 12 22 12 22Z" fill="#0A0A0A" stroke="#FDFBF7" stroke-width="1.1"/><circle cx="12" cy="9.4" r="2.6" fill="#FDFBF7"/></svg>`,
    ),
    scaledSize: new maps.Size(30, 30),
    anchor: new maps.Point(15, 28),
  };
}
