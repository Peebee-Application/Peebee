"use client";

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useRef, useState } from "react";
import { Circle, MapContainer, Marker, TileLayer, useMap } from "react-leaflet";
import { OSM_TILES, loadMapTiles, type Tiles } from "../../lib/map-tiles";
import { jawgTileUrl, useJawgStyle } from "../../lib/mapStyle";
import { GoogleMapCanvas } from "../maps/GoogleMapCanvas";

const GOLD = "#C9A227";
/** Room around the circle so it keeps a similar size on screen at every distance. */
const PAD: [number, number] = [52, 52];

const youIcon = L.divIcon({ html: '<span class="fd-you"></span>', className: "fd-you-wrap", iconSize: [22, 22], iconAnchor: [11, 11] });

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Zooms so the whole circle fits: a wider distance zooms the map out instead of growing the circle off-screen. */
function FitCircle({ lat, lng, km }: { lat: number; lng: number; km: number }) {
  const map = useMap();
  const first = useRef(true);
  useEffect(() => {
    const bounds = L.latLng(lat, lng).toBounds(km * 2000);
    if (first.current || reducedMotion()) {
      first.current = false;
      map.fitBounds(bounds, { padding: PAD, animate: false });
    } else {
      map.flyToBounds(bounds, { padding: PAD, duration: 0.5, easeLinearity: 0.35 });
    }
  }, [map, lat, lng, km]);
  return null;
}

/** A still map for the Eat distance sheet: the admin's map provider, the customer as a blue dot, the radius as a gold circle. No gestures. */
export default function DeliveryRadiusMap({ lat, lng, km }: { lat: number; lng: number; km: number }) {
  const [tiles, setTiles] = useState<Tiles>(OSM_TILES);
  const [ready, setReady] = useState(false);
  const [googleFailed, setGoogleFailed] = useState(false);
  const jawgStyle = useJawgStyle(tiles.jawg?.adminLightStyle ?? "normal");
  const tileUrl = tiles.jawg ? jawgTileUrl(jawgStyle, tiles.jawg.accessToken) : tiles.url;

  useEffect(() => {
    let cancelled = false;
    loadMapTiles().then((t) => !cancelled && setTiles(t)).finally(() => !cancelled && setReady(true));
    return () => { cancelled = true; };
  }, []);

  if (!ready) return <div className="fd-map-wait" aria-hidden />;
  if (tiles.google && !googleFailed) {
    return (
      <GoogleMapCanvas
        apiKey={tiles.google.apiKey}
        center={{ lat, lng }}
        zoom={13}
        interactive={false}
        markers={[{ key: "you", lat, lng, kind: "you-blue" }]}
        circle={{ lat, lng, radiusMeters: km * 1000, color: GOLD, fillOpacity: 0.2, fit: true, padding: 52 }}
        onFallback={() => setGoogleFailed(true)}
      />
    );
  }
  return (
    <MapContainer
      center={[lat, lng]}
      zoom={13}
      zoomSnap={0.1}
      zoomControl={false}
      dragging={false}
      touchZoom={false}
      doubleClickZoom={false}
      scrollWheelZoom={false}
      boxZoom={false}
      keyboard={false}
      className={`peebee-map h-full w-full${tiles.jawg ? " peebee-map-native" : ""}`}
    >
      <TileLayer key={tileUrl} url={tileUrl} attribution={tiles.attribution} />
      <Circle center={[lat, lng]} radius={km * 1000} interactive={false} pathOptions={{ color: GOLD, weight: 2.5, opacity: 1, fillColor: GOLD, fillOpacity: 0.2 }} />
      <Marker position={[lat, lng]} icon={youIcon} interactive={false} keyboard={false} />
      <FitCircle lat={lat} lng={lng} km={km} />
      <div className="peebee-map-tint" aria-hidden />
    </MapContainer>
  );
}
