"use client";

import { useCallback, useEffect, useState } from "react";
import { getStoredCustomerCoordinates, setCachedCustomerCoordinates } from "./location";

/** Real coordinates only (geolocation now, or the last place the phone reported); never a default city. */
export function useEatLocation(locateOnMount = true) {
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [state, setState] = useState<"locating" | "ready" | "none">("locating");
  const locate = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => { const next = { lat: pos.coords.latitude, lng: pos.coords.longitude }; setCachedCustomerCoordinates(next); setCoords(next); setState("ready"); },
      () => {},
      { timeout: 8000, maximumAge: 300000 },
    );
  }, []);
  useEffect(() => {
    queueMicrotask(() => {
      const stored = getStoredCustomerCoordinates();
      // Without a stored place, show what's open now and refine once the phone answers.
      if (stored) setCoords(stored);
      setState(stored ? "ready" : "none");
      if (locateOnMount) locate();
    });
  }, [locate, locateOnMount]);
  return { coords, state, locate };
}
