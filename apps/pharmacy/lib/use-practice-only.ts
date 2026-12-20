import { isServerPractice } from "@peebee/shared";
import { useSyncExternalStore } from "react";

function listen(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener("pageshow", callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener("pageshow", callback);
  };
}

export function usePracticeOnly() {
  return useSyncExternalStore(listen, isServerPractice, () => false);
}
