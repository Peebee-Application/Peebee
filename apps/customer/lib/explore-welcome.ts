const PENDING_KEY = "peebee_customer_explore_welcome_pending";

export function queueExploreWelcome(userId: string) {
  try { window.localStorage.setItem(PENDING_KEY, userId); } catch { /* storage may be disabled */ }
}

export function hasPendingExploreWelcome(userId: string): boolean {
  try { return window.localStorage.getItem(PENDING_KEY) === userId; } catch { return false; }
}

export function clearExploreWelcome(userId: string) {
  try {
    if (window.localStorage.getItem(PENDING_KEY) === userId) window.localStorage.removeItem(PENDING_KEY);
  } catch { /* storage may be disabled */ }
}
