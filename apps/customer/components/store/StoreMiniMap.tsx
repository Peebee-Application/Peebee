"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useState } from "react";
import { MapContainer, Marker, TileLayer } from "react-leaflet";
import { OSM_TILES, loadMapTiles, type Tiles } from "../../lib/map-tiles";
import { jawgTileUrl, useJawgStyle } from "../../lib/mapStyle";
import { GoogleMapCanvas } from "../maps/GoogleMapCanvas";
import { destinationIcon } from "../maps/map-icons";

/** A still map of where the store is: the admin's map provider, one gold pin, no gestures (the sheet owns dragging). */
export default function StoreMiniMap({ lat, lng }: { lat: number; lng: number }) {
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

  if (!ready) return <div className="h-full w-full bg-[rgb(var(--surface-muted))]" aria-hidden />;
  if (tiles.google && !googleFailed) {
    return (
      <GoogleMapCanvas
        apiKey={tiles.google.apiKey}
        center={{ lat, lng }}
        zoom={16}
        interactive={false}
        markers={[{ key: "store", lat, lng, kind: "destination" }]}
        onFallback={() => setGoogleFailed(true)}
      />
    );
  }
  return (
    <MapContainer
      center={[lat, lng]}
      zoom={16}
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
      <Marker position={[lat, lng]} icon={destinationIcon} interactive={false} />
      <div className="peebee-map-tint" aria-hidden />
    </MapContainer>
  );
}
