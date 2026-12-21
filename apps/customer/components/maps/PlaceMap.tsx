"use client";

import "leaflet/dist/leaflet.css";
import { LocateFixed } from "lucide-react";
import { useEffect, useState } from "react";
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from "react-leaflet";
import { OSM_TILES, loadMapTiles, type Tiles } from "../../lib/map-tiles";
import { jawgTileUrl, useJawgStyle } from "../../lib/mapStyle";
import { fetchDrivingRoute, type OsrmRoute } from "../../lib/navTiles";
import { cachedPosition } from "../../lib/places";
import { GoogleMapCanvas, type GoogleCanvasMarker, type GoogleCanvasPolyline } from "./GoogleMapCanvas";
import { destinationIcon, meIcon, pickupIcon } from "./map-icons";
import { SelectedRoadRoute } from "./SelectedRoadRoute";

type LatLng = { lat: number; lng: number } | null;

const KAMPALA: [number, number] = [0.3476, 32.5825];

function Tap({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}

function FlyToMe({ target, nonce }: { target: [number, number] | null; nonce: number }) {
  const map = useMap();
  useEffect(() => {
    if (target && nonce > 0) map.flyTo(target, 16, { duration: 0.8 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce]);
  return null;
}

/** The map behind the place picker: tap anywhere to choose a spot, shows the
 * customer, the pickup (dot) and the destination (gold pin). Follows the
 * admin's maps provider. */
export default function PlaceMap({
  pickup,
  destination,
  onPick,
  bottomInset,
}: {
  pickup: LatLng;
  destination: LatLng;
  onPick: (lat: number, lng: number) => void;
  bottomInset: number;
}) {
  const [tiles, setTiles] = useState<Tiles>(OSM_TILES);
  const [ready, setReady] = useState(false);
  const [googleFailed, setGoogleFailed] = useState(false);
  const [googleRoute, setGoogleRoute] = useState<{ key: string; route: OsrmRoute | null } | null>(null);
  const [me, setMe] = useState<[number, number] | null>(() => {
    const c = typeof window === "undefined" ? null : cachedPosition();
    return c ? [c.lat, c.lng] : null;
  });
  const [nonce, setNonce] = useState(0);
  const [locating, setLocating] = useState(false);
  const jawgStyle = useJawgStyle(tiles.jawg?.adminLightStyle ?? "normal");
  const tileUrl = tiles.jawg ? jawgTileUrl(jawgStyle, tiles.jawg.accessToken) : tiles.url;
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

  const routeKey = useGoogle && pickup && destination ? `${pickup.lat},${pickup.lng}->${destination.lat},${destination.lng}` : null;
  useEffect(() => {
    if (!routeKey || !pickup || !destination) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15_000);
    let active = true;
    void fetchDrivingRoute(pickup, destination, controller.signal)
      .then((route) => {
        if (active) setGoogleRoute({ key: routeKey, route });
      })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      active = false;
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
        setMe([pos.coords.latitude, pos.coords.longitude]);
        if (recenter) setNonce((n) => n + 1);
        setLocating(false);
      },
      () => setLocating(false),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  }

  // First paint uses the cached position if there is one; otherwise ask once.
  useEffect(() => {
    if (!me) locate(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!ready) return <div className="h-full w-full bg-[rgb(var(--surface-muted))]" aria-hidden />;

  const start = pickup ?? destination;
  const locateButton = (
    <button
      type="button"
      onClick={() => locate()}
      disabled={locating}
      aria-label="Centre on my location"
      className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[500] flex h-11 w-11 items-center justify-center rounded-full glass-panel text-ink shadow-[var(--shadow-float-capsule)] active:scale-95 disabled:opacity-60"
    >
      <LocateFixed className={`h-5 w-5 ${locating ? "animate-pulse text-gold" : ""}`} strokeWidth={2} aria-hidden />
    </button>
  );

  if (useGoogle && tiles.google) {
    const markers: GoogleCanvasMarker[] = [];
    if (me) markers.push({ key: "me", lat: me[0], lng: me[1], kind: "me" });
    if (pickup) markers.push({ key: "pickup", lat: pickup.lat, lng: pickup.lng, kind: "pickup" });
    if (destination) markers.push({ key: "destination", lat: destination.lat, lng: destination.lng, kind: "destination" });

    const activeRoute = googleRoute?.key === routeKey ? googleRoute.route : null;
    const polylines: GoogleCanvasPolyline[] =
      activeRoute && activeRoute.coordinates.length >= 2
        ? [
            { key: "route-bg", points: activeRoute.coordinates, color: "#FDFBF7", weight: 9, opacity: 0.95 },
            { key: "route-fg", points: activeRoute.coordinates, color: "#C9A227", weight: 5, opacity: 1 },
          ]
        : [];

    const fitPoints: { lat: number; lng: number }[] = [];
    if (pickup) fitPoints.push(pickup);
    if (destination) fitPoints.push(destination);
    if (activeRoute?.coordinates) activeRoute.coordinates.forEach(([lat, lng]) => fitPoints.push({ lat, lng }));

    return (
      <div className="relative h-full w-full">
        <GoogleMapCanvas
          apiKey={tiles.google.apiKey}
          center={start ?? (me ? { lat: me[0], lng: me[1] } : { lat: KAMPALA[0], lng: KAMPALA[1] })}
          zoom={start || me ? 15 : 12}
          markers={markers}
          polylines={polylines}
          onClick={onPick}
          fitBounds={
            fitPoints.length > 0
              ? {
                  points: fitPoints,
                  padding: { top: 110, right: 40, bottom: bottomInset + 30, left: 40 },
                  maxZoom: 16,
                  fitKey: `${routeKey ?? `${pickup?.lat},${pickup?.lng}|${destination?.lat},${destination?.lng}`}:${activeRoute ? "r" : "p"}:${bottomInset}`,
                }
              : null
          }
          panTarget={me && nonce > 0 ? { lat: me[0], lng: me[1], nonce, zoom: 16 } : null}
          onFallback={() => setGoogleFailed(true)}
        />
        {locateButton}
      </div>
    );
  }

  return (
    <div className="relative h-full w-full">
      <MapContainer
        center={start ? [start.lat, start.lng] : (me ?? KAMPALA)}
        zoom={start || me ? 15 : 12}
        zoomControl={false}
        zoomAnimation={false}
        className={`peebee-map h-full w-full${tiles.jawg ? " peebee-map-native" : ""}`}
      >
        <TileLayer key={tileUrl} url={tileUrl} attribution={tiles.attribution} />
        <Tap onPick={onPick} />
        <SelectedRoadRoute pickup={pickup} destination={destination} bottomInset={bottomInset} topInset={110} />
        <FlyToMe target={me} nonce={nonce} />
        {me && <Marker position={me} icon={meIcon} interactive={false} />}
        {pickup && <Marker position={[pickup.lat, pickup.lng]} icon={pickupIcon} interactive={false} />}
        {destination && <Marker position={[destination.lat, destination.lng]} icon={destinationIcon} interactive={false} />}
        <div className="peebee-map-tint" aria-hidden />
      </MapContainer>
      {locateButton}
    </div>
  );
}
