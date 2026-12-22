"use client";

import { useEffect, useRef, useState } from "react";
import {
  googleDestinationIcon,
  googleLabelledRiderIcon,
  googleMeIcon,
  googlePickupIcon,
  googleRiderIcon,
  googleStopIcon,
  googleTradePinIcon,
  googleYouBlueIcon,
  loadGoogleMaps,
  onGoogleMapsAuthFailure,
  type GoogleCircleInstance,
  type GoogleMapInstance,
  type GoogleMapsApi,
  type GoogleMarkerInstance,
  type GooglePolylineInstance,
} from "../../lib/google-maps";

export type GoogleCanvasMarker = {
  key: string;
  lat: number;
  lng: number;
  kind: "me" | "you-blue" | "pickup" | "destination" | "destination-dark" | "rider" | "stop" | "trade";
  label?: string;
  stopNumber?: number;
  stopDone?: boolean;
  tradeType?: "clean" | "laundry" | "fix";
  animate?: boolean;
};

export type GoogleCanvasPolyline = {
  key: string;
  points: [number, number][];
  color: string;
  weight: number;
  opacity?: number;
  dashed?: boolean;
};

export type GoogleCanvasCircle = {
  lat: number;
  lng: number;
  radiusMeters: number;
  color: string;
  fillOpacity?: number;
  fit?: boolean;
  padding?: number;
};

export type GoogleCanvasFitBounds = {
  points: { lat: number; lng: number }[];
  padding?: number | { top?: number; right?: number; bottom?: number; left?: number };
  maxZoom?: number;
  /** Change this key only when you want the map to refit. */
  fitKey: string;
};

export type GoogleMapCanvasProps = {
  apiKey: string;
  center: { lat: number; lng: number };
  zoom: number;
  interactive?: boolean;
  panTarget?: { lat: number; lng: number; nonce: number; zoom?: number } | null;
  fitBounds?: GoogleCanvasFitBounds | null;
  markers?: GoogleCanvasMarker[];
  polylines?: GoogleCanvasPolyline[];
  circle?: GoogleCanvasCircle | null;
  onClick?: (lat: number, lng: number) => void;
  onFallback: () => void;
  className?: string;
};

function resolveIcon(maps: GoogleMapsApi, m: GoogleCanvasMarker) {
  switch (m.kind) {
    case "me":
      return googleMeIcon(maps);
    case "you-blue":
      return googleYouBlueIcon(maps);
    case "pickup":
      return googlePickupIcon(maps);
    case "destination":
      return googleDestinationIcon(maps, "#C9A227", "#0A0A0A");
    case "destination-dark":
      return googleDestinationIcon(maps, "#0A0A0A", "#FDFBF7");
    case "rider":
      return m.label ? googleLabelledRiderIcon(maps, m.label) : googleRiderIcon(maps);
    case "stop":
      return googleStopIcon(maps, m.stopNumber ?? 1, m.stopDone);
    case "trade":
      return googleTradePinIcon(maps, m.tradeType ?? "clean");
  }
}

/** Shared Google Maps canvas for customer ride, tracking, route, and display
 * maps. Automatically calls `onFallback()` if the Google Maps JS SDK fails to
 * load or reports an auth/billing failure so callers can immediately swap to
 * the Leaflet/OpenStreetMap map. */
export function GoogleMapCanvas({
  apiKey,
  center,
  zoom,
  interactive = true,
  panTarget,
  fitBounds,
  markers = [],
  polylines = [],
  circle = null,
  onClick,
  onFallback,
  className = "h-full w-full",
}: GoogleMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapsRef = useRef<GoogleMapsApi | null>(null);
  const mapRef = useRef<GoogleMapInstance | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const markerMapRef = useRef<Map<string, { instance: GoogleMarkerInstance; iconSig: string; animFrame?: number }>>(new Map());
  const polylineMapRef = useRef<Map<string, GooglePolylineInstance>>(new Map());
  const circleRef = useRef<GoogleCircleInstance | null>(null);
  const lastFitKeyRef = useRef<string>("");
  const lastPanNonceRef = useRef<number>(0);
  const onClickRef = useRef(onClick);
  onClickRef.current = onClick;
  const onFallbackRef = useRef(onFallback);
  onFallbackRef.current = onFallback;

  // Mount Google Map once
  useEffect(() => {
    let cancelled = false;
    setMapReady(false);
    const unsubAuth = onGoogleMapsAuthFailure(() => {
      if (!cancelled) onFallbackRef.current();
    });

    let clickListener: { remove: () => void } | null = null;

    loadGoogleMaps(apiKey).then((maps) => {
      if (cancelled) return;
      if (!maps || !containerRef.current) {
        onFallbackRef.current();
        return;
      }
      mapsRef.current = maps;
      const map = new maps.Map(containerRef.current, {
        center,
        zoom,
        disableDefaultUI: true,
        clickableIcons: false,
        gestureHandling: interactive ? "greedy" : "none",
        draggable: interactive,
        scrollwheel: interactive,
        disableDoubleClickZoom: !interactive,
        keyboardShortcuts: interactive,
      });
      mapRef.current = map;

      clickListener = map.addListener("click", (e) => {
        if (!e.latLng) return;
        onClickRef.current?.(e.latLng.lat(), e.latLng.lng());
      });
      setMapReady(true);
    });

    return () => {
      cancelled = true;
      unsubAuth();
      clickListener?.remove();
      markerMapRef.current.forEach((entry) => {
        if (entry.animFrame) cancelAnimationFrame(entry.animFrame);
        entry.instance.setMap(null);
      });
      markerMapRef.current.clear();
      polylineMapRef.current.forEach((p) => p.setMap(null));
      polylineMapRef.current.clear();
      circleRef.current?.setMap(null);
      circleRef.current = null;
      mapRef.current = null;
      mapsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey, interactive]);

  // Sync markers
  useEffect(() => {
    const maps = mapsRef.current;
    const map = mapRef.current;
    if (!maps || !map) return;

    const activeKeys = new Set<string>();
    const reducedMotion = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    for (const m of markers) {
      activeKeys.add(m.key);
      const iconSig = `${m.kind}|${m.label ?? ""}|${m.stopNumber ?? ""}|${m.stopDone ?? ""}|${m.tradeType ?? ""}`;
      const existing = markerMapRef.current.get(m.key);
      if (existing) {
        if (existing.iconSig !== iconSig) {
          existing.instance.setIcon(resolveIcon(maps, m));
          existing.iconSig = iconSig;
        }
        const curPos = existing.instance.getPosition();
        if (m.animate && curPos && !reducedMotion) {
          if (existing.animFrame) cancelAnimationFrame(existing.animFrame);
          const fromLat = curPos.lat();
          const fromLng = curPos.lng();
          const started = performance.now();
          const step = (time: number) => {
            const p = Math.min(1, (time - started) / 1000);
            existing.instance.setPosition({
              lat: fromLat + (m.lat - fromLat) * p,
              lng: fromLng + (m.lng - fromLng) * p,
            });
            if (p < 1) existing.animFrame = requestAnimationFrame(step);
          };
          existing.animFrame = requestAnimationFrame(step);
        } else {
          existing.instance.setPosition({ lat: m.lat, lng: m.lng });
        }
      } else {
        const instance = new maps.Marker({
          position: { lat: m.lat, lng: m.lng },
          map,
          icon: resolveIcon(maps, m),
          clickable: false,
        });
        markerMapRef.current.set(m.key, { instance, iconSig });
      }
    }

    for (const [key, entry] of markerMapRef.current.entries()) {
      if (!activeKeys.has(key)) {
        if (entry.animFrame) cancelAnimationFrame(entry.animFrame);
        entry.instance.setMap(null);
        markerMapRef.current.delete(key);
      }
    }
  });

  // Sync polylines
  useEffect(() => {
    const maps = mapsRef.current;
    const map = mapRef.current;
    if (!maps || !map) return;

    const activeKeys = new Set<string>();
    for (const line of polylines) {
      activeKeys.add(line.key);
      const path = line.points.map(([lat, lng]) => ({ lat, lng }));
      const opts: Record<string, unknown> = {
        path,
        strokeColor: line.color,
        strokeWeight: line.weight,
        strokeOpacity: line.dashed ? 0 : (line.opacity ?? 1),
        clickable: false,
      };
      if (line.dashed) {
        opts.icons = [
          {
            icon: { path: "M 0,-1 0,1", strokeOpacity: line.opacity ?? 1, strokeColor: line.color, scale: 3 },
            offset: "0",
            repeat: "16px",
          },
        ];
      } else {
        opts.icons = null;
      }

      const existing = polylineMapRef.current.get(line.key);
      if (existing) {
        existing.setOptions(opts);
      } else {
        polylineMapRef.current.set(line.key, new maps.Polyline({ ...opts, map }));
      }
    }

    for (const [key, instance] of polylineMapRef.current.entries()) {
      if (!activeKeys.has(key)) {
        instance.setMap(null);
        polylineMapRef.current.delete(key);
      }
    }
  });

  // Sync circle
  useEffect(() => {
    const maps = mapsRef.current;
    const map = mapRef.current;
    if (!maps || !map) return;

    if (!circle) {
      circleRef.current?.setMap(null);
      circleRef.current = null;
      return;
    }

    if (!circleRef.current) {
      circleRef.current = new maps.Circle({
        map,
        center: { lat: circle.lat, lng: circle.lng },
        radius: circle.radiusMeters,
        strokeColor: circle.color,
        strokeWeight: 2.5,
        strokeOpacity: 1,
        fillColor: circle.color,
        fillOpacity: circle.fillOpacity ?? 0.2,
        clickable: false,
      });
    } else {
      circleRef.current.setCenter({ lat: circle.lat, lng: circle.lng });
      circleRef.current.setRadius(circle.radiusMeters);
    }

    if (circle.fit) {
      const bounds = circleRef.current.getBounds();
      if (bounds) map.fitBounds(bounds, circle.padding ?? 40);
    }
  });

  // Sync fitBounds
  useEffect(() => {
    const maps = mapsRef.current;
    const map = mapRef.current;
    if (!maps || !map || !fitBounds || fitBounds.points.length === 0) return;
    if (lastFitKeyRef.current === fitBounds.fitKey) return;
    lastFitKeyRef.current = fitBounds.fitKey;

    if (fitBounds.points.length === 1) {
      map.setCenter(fitBounds.points[0]);
      map.setZoom(fitBounds.maxZoom ?? 15);
      return;
    }
    const bounds = new maps.LatLngBounds();
    for (const pt of fitBounds.points) bounds.extend(pt);
    map.fitBounds(bounds, fitBounds.padding ?? 40);
    if (fitBounds.maxZoom) {
      const z = map.getZoom();
      if (typeof z === "number" && z > fitBounds.maxZoom) map.setZoom(fitBounds.maxZoom);
    }
  });

  // Sync panTarget
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !panTarget || panTarget.nonce === lastPanNonceRef.current) return;
    lastPanNonceRef.current = panTarget.nonce;
    map.panTo({ lat: panTarget.lat, lng: panTarget.lng });
    if (panTarget.zoom) map.setZoom(panTarget.zoom);
  });

  return <div ref={containerRef} data-ready={mapReady ? "true" : "false"} className={className} />;
}
