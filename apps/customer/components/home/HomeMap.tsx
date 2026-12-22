"use client";

import "leaflet/dist/leaflet.css";
import { LocateFixed } from "lucide-react";
import { useEffect, useState } from "react";
import { MapContainer, Marker, TileLayer, useMap } from "react-leaflet";
import { OSM_TILES, loadMapTiles, type Tiles } from "../../lib/map-tiles";
import { jawgTileUrl, useJawgStyle } from "../../lib/mapStyle";
import { fetchDrivingRoute } from "../../lib/navTiles";
import { GoogleMapCanvas, type GoogleCanvasFitBounds, type GoogleCanvasMarker, type GoogleCanvasPolyline } from "../maps/GoogleMapCanvas";
import { destinationIcon, meIcon, pickupIcon, tradePinIcon, type TradePin } from "../maps/map-icons";
import { MultiStopRoute, type MapStop } from "../maps/MultiStopRoute";
import { SelectedRoadRoute, type SelectedRouteLocations } from "../maps/SelectedRoadRoute";

const KAMPALA: [number, number] = [0.3476, 32.5825];

function FlyTo({ target, nonce }: { target: [number, number] | null; nonce: number }) {
  const map = useMap();
  useEffect(() => {
    if (target) map.flyTo(target, 16, { duration: 0.8 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce, target?.[0], target?.[1]]);
  return null;
}

/** Frame the customer and the nearby pins once, the first time pins arrive, keeping them above the sheet. */
function FitPins({ pins, position, bottomInset }: { pins?: TradePin[]; position: [number, number] | null; bottomInset: number }) {
  const map = useMap();
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (done || !pins?.length || !position) return;
    const pts: [number, number][] = [position, ...pins.map((p) => [p.lat, p.lng] as [number, number])];
    map.fitBounds(pts, { paddingTopLeft: [28, 72], paddingBottomRight: [28, bottomInset + 28], maxZoom: 16, animate: false });
    setDone(true);
  }, [done, pins, position, bottomInset, map]);
  return null;
}

/** Leaving the page mid fly/zoom used to fire Leaflet's zoom-end timer on a
 * removed map ("_leaflet_pos" of undefined). Stop animations on unmount. */
function StopAnimationsOnUnmount() {
  const map = useMap();
  useEffect(() => () => {
    // Leaflet's pending zoom-end timer returns early when no zoom is animating.
    (map as unknown as { _animatingZoom: boolean })._animatingZoom = false;
    try {
      map.stop();
    } catch {
      /* already removed — nothing left to stop */
    }
  }, [map]);
  return null;
}

/** Read-only street map behind the home screen: shows where the customer
 * is, follows the admin's maps provider, no pickers or pins. */
export type HomeMapProps = SelectedRouteLocations & {
  stops?: MapStop[];
  bottomInset?: number;
  /** Coarse, anonymous markers (Hive providers by trade). Never exact positions. */
  pins?: TradePin[];
  /** Told where the customer is once the browser shares it. */
  onPosition?: (lat: number, lng: number) => void;
};

export default function HomeMap({ pickup, destination, stops, bottomInset = 0, pins, onPosition }: HomeMapProps) {
  const [tiles, setTiles] = useState<Tiles>(OSM_TILES);
  const [ready, setReady] = useState(false);
  const [googleFailed, setGoogleFailed] = useState(false);
  const [position, setPosition] = useState<[number, number] | null>(null);
  const [nonce, setNonce] = useState(0);
  const [locating, setLocating] = useState(false);
  const [googleRoute, setGoogleRoute] = useState<{ key: string; coords: [number, number][]; loaded: boolean } | null>(null);
  const jawgStyle = useJawgStyle(tiles.jawg?.adminLightStyle ?? "normal");
  const tileUrl = tiles.jawg ? jawgTileUrl(jawgStyle, tiles.jawg.accessToken) : tiles.url;
  const pickupPoint: [number, number] | null = pickup?.lat != null && pickup.lng != null ? [pickup.lat, pickup.lng] : null;
  const destinationPoint: [number, number] | null = destination?.lat != null && destination.lng != null ? [destination.lat, destination.lng] : null;
  const hasSelection = !!pickupPoint || !!destinationPoint;
  const useGoogle = !!tiles.google && !googleFailed;

  useEffect(() => {
    let cancelled = false;
    loadMapTiles()
      .then((t) => !cancelled && setTiles(t))
      .finally(() => !cancelled && setReady(true));
    return () => {
      cancelled = true;
    };
  }, []);

  // Compute driving route legs when rendering Google Maps
  const routeKey =
    useGoogle && pickupPoint && destinationPoint
      ? [
          `${pickupPoint[0].toFixed(5)},${pickupPoint[1].toFixed(5)}`,
          ...(stops ?? []).map((s) => `${s.lat.toFixed(5)},${s.lng.toFixed(5)}`),
          `${destinationPoint[0].toFixed(5)},${destinationPoint[1].toFixed(5)}`,
        ].join(">")
      : null;

  useEffect(() => {
    if (!routeKey || !pickupPoint || !destinationPoint) return;
    const pts = [
      { lat: pickupPoint[0], lng: pickupPoint[1] },
      ...(stops ?? []).map((s) => ({ lat: s.lat, lng: s.lng })),
      { lat: destinationPoint[0], lng: destinationPoint[1] },
    ];
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15_000);
    let live = true;
    const legs = pts.slice(1).map((to, i) =>
      fetchDrivingRoute(pts[i], to, controller.signal)
        .then((r) => (r?.coordinates?.length ? r.coordinates : null))
        .catch(() => null)
        .then((coords) => coords ?? ([[pts[i].lat, pts[i].lng], [to.lat, to.lng]] as [number, number][])),
    );
    void Promise.all(legs)
      .then((all) => live && setGoogleRoute({ key: routeKey, coords: all.flat() as [number, number][], loaded: true }))
      .finally(() => window.clearTimeout(timeout));
    return () => {
      live = false;
      controller.abort();
      window.clearTimeout(timeout);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey]);

  function locate(recenter = true) {
    if (!navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPosition([pos.coords.latitude, pos.coords.longitude]);
        onPosition?.(pos.coords.latitude, pos.coords.longitude);
        if (recenter) setNonce((n) => n + 1);
        setLocating(false);
      },
      () => setLocating(false),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  }

  useEffect(() => { locate(false); }, []);

  if (!ready) return <div className="h-full w-full bg-[rgb(var(--surface-muted))]" aria-hidden />;

  const locateButton = (
    <button
      type="button"
      onClick={() => locate()}
      disabled={locating}
      aria-label="Centre on my location"
      className="absolute right-3 top-3 z-[500] flex h-11 w-11 items-center justify-center rounded-full glass-panel text-ink shadow-[var(--shadow-float-capsule)] active:scale-95 disabled:opacity-60"
    >
      <LocateFixed className={`h-5 w-5 ${locating ? "animate-pulse text-gold" : ""}`} strokeWidth={2} aria-hidden />
    </button>
  );

  if (useGoogle && tiles.google) {
    const markers: GoogleCanvasMarker[] = [];
    pins?.forEach((p, i) => markers.push({ key: `pin-${p.type}-${i}-${p.lat}-${p.lng}`, lat: p.lat, lng: p.lng, kind: "trade", tradeType: p.type }));
    if (position) markers.push({ key: "me", lat: position[0], lng: position[1], kind: "me" });
    if (pickupPoint) markers.push({ key: "pickup", lat: pickupPoint[0], lng: pickupPoint[1], kind: "pickup" });
    if (destinationPoint) markers.push({ key: "destination", lat: destinationPoint[0], lng: destinationPoint[1], kind: "destination" });
    stops?.forEach((s, i) => markers.push({ key: `stop-${i}-${s.lat}-${s.lng}`, lat: s.lat, lng: s.lng, kind: "stop", stopNumber: i + 1, stopDone: s.done }));

    const activeRoute = googleRoute?.key === routeKey ? googleRoute : null;
    const fallbackLine: [number, number][] | null =
      pickupPoint && destinationPoint
        ? [pickupPoint, ...(stops ?? []).map((s): [number, number] => [s.lat, s.lng]), destinationPoint]
        : null;
    const lineCoords = activeRoute?.coords ?? fallbackLine;
    const polylines: GoogleCanvasPolyline[] = lineCoords && lineCoords.length >= 2
      ? [
          { key: "route-bg", points: lineCoords, color: "#FDFBF7", weight: 9, opacity: 0.95 },
          { key: "route-fg", points: lineCoords, color: "#C9A227", weight: 5, opacity: 1, dashed: !activeRoute?.loaded && !!stops?.length },
        ]
      : [];

    let fitBounds: GoogleCanvasFitBounds | null = null;
    if (hasSelection) {
      const pts: { lat: number; lng: number }[] = [];
      if (pickupPoint) pts.push({ lat: pickupPoint[0], lng: pickupPoint[1] });
      if (destinationPoint) pts.push({ lat: destinationPoint[0], lng: destinationPoint[1] });
      if (activeRoute?.coords) activeRoute.coords.forEach(([lat, lng]) => pts.push({ lat, lng }));
      fitBounds = {
        points: pts,
        padding: { top: 40, right: 40, bottom: bottomInset + 30, left: 40 },
        maxZoom: 16,
        fitKey: `sel:${routeKey ?? `${pickupPoint?.join(",")}|${destinationPoint?.join(",")}`}:${activeRoute ? "r" : "p"}:${bottomInset}`,
      };
    } else if (pins?.length && position) {
      fitBounds = {
        points: [{ lat: position[0], lng: position[1] }, ...pins.map((p) => ({ lat: p.lat, lng: p.lng }))],
        padding: { top: 72, right: 28, bottom: bottomInset + 28, left: 28 },
        maxZoom: 16,
        fitKey: `pins:${pins.length}:${bottomInset}`,
      };
    }

    return (
      <div className="relative h-full w-full">
        <GoogleMapCanvas
          apiKey={tiles.google.apiKey}
          center={position ? { lat: position[0], lng: position[1] } : { lat: KAMPALA[0], lng: KAMPALA[1] }}
          zoom={position ? 16 : 13}
          markers={markers}
          polylines={polylines}
          fitBounds={fitBounds}
          panTarget={position && !hasSelection && (!pins?.length || nonce > 0) ? { lat: position[0], lng: position[1], nonce, zoom: 16 } : null}
          onFallback={() => setGoogleFailed(true)}
        />
        {locateButton}
      </div>
    );
  }

  return (
    <div className="relative h-full w-full">
      <MapContainer
        center={position ?? KAMPALA}
        zoom={position ? 16 : 13}
        zoomControl={false}
        scrollWheelZoom={false}
        className={`peebee-map h-full w-full${tiles.jawg ? " peebee-map-native" : ""}`}
      >
        <TileLayer key={tileUrl} url={tileUrl} attribution={tiles.attribution} />
        <StopAnimationsOnUnmount />
        <FlyTo target={hasSelection || (pins?.length && nonce === 0) ? null : position} nonce={nonce} />
        <FitPins pins={pins} position={position} bottomInset={bottomInset} />
        {stops?.length && pickupPoint && destinationPoint ? (
          <MultiStopRoute
            pickup={{ lat: pickupPoint[0], lng: pickupPoint[1] }}
            destination={{ lat: destinationPoint[0], lng: destinationPoint[1] }}
            stops={stops}
            bottomInset={bottomInset}
          />
        ) : (
          <SelectedRoadRoute pickup={pickup} destination={destination} bottomInset={bottomInset} />
        )}
        {pins?.map((p, i) => <Marker key={`${p.type}-${i}-${p.lat}-${p.lng}`} position={[p.lat, p.lng]} icon={tradePinIcon(p.type)} interactive={false} />)}
        {position && <Marker position={position} icon={meIcon} interactive={false} />}
        {pickupPoint && <Marker position={pickupPoint} icon={pickupIcon} interactive={false} />}
        {destinationPoint && <Marker position={destinationPoint} icon={destinationIcon} interactive={false} />}
        <div className="peebee-map-tint" aria-hidden />
      </MapContainer>
      {locateButton}
    </div>
  );
}
