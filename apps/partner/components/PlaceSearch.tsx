"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";

export type FoundPlace = { label: string; lat: number; lng: number };

type GooglePlacesGlobal = {
  maps?: {
    Geocoder?: new () => {
      geocode: (
        req: { placeId: string },
        cb: (results: Array<{ formatted_address: string; geometry?: { location?: { lat: () => number; lng: () => number } } }> | null, status: string) => void,
      ) => void;
    };
    places?: {
      AutocompleteService?: new () => {
        getPlacePredictions: (
          req: Record<string, unknown>,
          cb: (predictions: Array<{ place_id: string; description: string }> | null, status: string) => void,
        ) => void;
      };
    };
  };
};

let googleKeyPromise: Promise<string | null> | null = null;
function getPartnerGoogleKey(): Promise<string | null> {
  if (!googleKeyPromise) {
    googleKeyPromise = api
      .getSettings()
      .then((res) => (res.settings.mapsActiveProvider === "google" && res.settings.mapsGoogleApiKey ? res.settings.mapsGoogleApiKey : null))
      .catch(() => null);
  }
  return googleKeyPromise;
}

async function searchWithGoogle(apiKey: string, query: string): Promise<FoundPlace[] | null> {
  if (typeof window === "undefined") return null;
  if (!document.getElementById("peebee-google-maps")) {
    await new Promise<void>((resolve, reject) => {
      const s = document.createElement("script");
      s.id = "peebee-google-maps";
      s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&libraries=places`;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => {
        s.remove();
        reject(new Error("Google Maps load failed"));
      };
      document.head.appendChild(s);
    }).catch(() => {});
  }
  const g = (window as unknown as { google?: GooglePlacesGlobal }).google?.maps;
  if (!g?.places?.AutocompleteService || !g.Geocoder) return null;

  const preds = await new Promise<Array<{ place_id: string; description: string }> | null>((resolve) => {
    try {
      new g.places!.AutocompleteService!().getPlacePredictions(
        { input: query, componentRestrictions: { country: "ug" } },
        (list, status) => resolve(status === "OK" && list ? list.slice(0, 6) : status === "ZERO_RESULTS" ? [] : null),
      );
    } catch {
      resolve(null);
    }
  });
  if (preds === null) return null;
  if (preds.length === 0) return [];
  const geocoder = new g.Geocoder();
  const resolved = await Promise.all(
    preds.map(
      (p) =>
        new Promise<FoundPlace | null>((resolve) => {
          geocoder.geocode({ placeId: p.place_id }, (res, status) => {
            const loc = status === "OK" ? res?.[0]?.geometry?.location : undefined;
            if (!loc) return resolve(null);
            resolve({
              label: (res?.[0]?.formatted_address || p.description).split(",").slice(0, 3).join(",").trim(),
              lat: loc.lat(),
              lng: loc.lng(),
            });
          });
        }),
    ),
  );
  return resolved.filter((r): r is FoundPlace => r !== null);
}

/** A search box that finds Ugandan places (Google Places when active, OpenStreetMap fallback) and reports the chosen one. */
export function PlaceSearch({ label, value, onPick }: { label: string; value: FoundPlace | null; onPick: (p: FoundPlace | null) => void }) {
  const [query, setQuery] = useState(value?.label ?? "");
  const [results, setResults] = useState<FoundPlace[]>([]);
  const [open, setOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!open || query.trim().length < 3) {
      setResults([]);
      return;
    }
    let active = true;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      try {
        const googleKey = await getPartnerGoogleKey();
        if (googleKey) {
          const gResults = await searchWithGoogle(googleKey, query);
          if (gResults) {
            if (active) setResults(gResults);
            return;
          }
        }
        const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=ug&q=${encodeURIComponent(query)}`);
        const rows = (await res.json()) as Array<{ display_name: string; lat: string; lon: string }>;
        if (active) setResults(rows.map((r) => ({ label: r.display_name.split(",").slice(0, 3).join(",").trim(), lat: Number(r.lat), lng: Number(r.lon) })));
      } catch {
        if (active) setResults([]);
      }
    }, 400);
    return () => {
      active = false;
      window.clearTimeout(timer.current);
    };
  }, [open, query]);

  return (
    <div className="relative space-y-1">
      <label className="text-xs font-semibold text-ink-500">{label}</label>
      <input
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          if (value) onPick(null);
        }}
        placeholder="Search a town or place"
        className="min-h-12 w-full rounded-xl border border-[var(--border-faint)] px-3"
      />
      {open && results.length > 0 && (
        <ul className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface))] shadow-lg">
          {results.map((r) => (
            <li key={`${r.lat},${r.lng}`}>
              <button
                type="button"
                onClick={() => {
                  onPick(r);
                  setQuery(r.label);
                  setOpen(false);
                }}
                className="block w-full px-3 py-2.5 text-left text-sm text-ink"
              >
                {r.label}
              </button>
            </li>
          ))}
        </ul>
      )}
      {value && <p className="text-xs text-green">Selected ✓</p>}
    </div>
  );
}
