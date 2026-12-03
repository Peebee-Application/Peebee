"use client";

import { useEffect } from "react";
import { installNotificationSound } from "@peebee/shared";

export function ServiceWorkerRegister() {
  useEffect(() => {
    const stopSound = installNotificationSound();
    // Development chunks reuse URLs; caching them can mix incompatible builds.
    if (process.env.NODE_ENV !== "development" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" })
        .then((reg) => { void reg.update(); })
        .catch(() => {});
      // A new worker takes over immediately (skipWaiting + claim). Reload this
      // tab if it was already controlled, so JS and CSS stay from the same build.
      // First install has no controller yet, so it does not loop-reload.
      if (navigator.serviceWorker.controller) {
        navigator.serviceWorker.addEventListener("controllerchange", () => {
          window.location.reload();
        });
      }
    }
    // The service worker shows saved data instantly and checks the server in
    // the background; when the server copy differs it says so here, and live
    // screens (see useLivePolling) reload that one piece of data.
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === "peebee-data-updated") window.dispatchEvent(new CustomEvent("peebee:data-updated"));
    };
    navigator.serviceWorker?.addEventListener("message", onMessage);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void navigator.serviceWorker.getRegistration().then((reg) => reg?.update());
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopSound();
      document.removeEventListener("visibilitychange", onVisible);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
    };
  }, []);
  return null;
}
