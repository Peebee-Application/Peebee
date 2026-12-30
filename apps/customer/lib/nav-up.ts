/**
 * Bottom-nav Back goes UP the module hierarchy instead of retracing history.
 *
 *  - Inside a module (a screen below its home): Back → that module's home.
 *  - On a module's home: Back → the home of the module the user came from
 *    before entering this one, or the main Home screen.
 *  - Multi-step flows (cart, checkout, booking steps) keep their own
 *    registered one-step Back and never call this.
 *
 * The "module trail" is the sequence of distinct modules entered, kept in
 * sessionStorage so it survives reloads and works in the static export.
 */

export interface NavModule {
  id: string;
  home: string;
}

const HOME = "/";

/** Longest prefixes win, so /services/laundry beats /services. */
const MODULE_PREFIXES: Array<[prefix: string, id: string, home: string]> = [
  // Eat
  ["/food", "eat", "/food"],
  ["/restaurants", "eat", "/food"],
  ["/kitchens", "eat", "/food"],
  ["/streetfood", "eat", "/food"],
  ["/juices", "eat", "/food"],
  ["/bakeries", "eat", "/food"],
  ["/cafes", "eat", "/food"],
  // Buy (shopping list, groceries, stores, products, shopping cart)
  ["/shopping", "buy", "/shopping"],
  ["/shoplist", "buy", "/shopping"],
  ["/groceries", "buy", "/shopping"],
  ["/stores", "buy", "/shopping"],
  ["/store", "buy", "/shopping"],
  ["/product", "buy", "/shopping"],
  ["/cart", "buy", "/shopping"],
  ["/hardware", "buy", "/shopping"],
  ["/orders", "buy", "/shopping"],
  // Pharmacy (its own module, reached from Buy or Home)
  ["/pharmacy", "pharmacy", "/pharmacy"],
  // Rides (incl. boda, car, VIP, ambulance, move, TaxiPress, carpool, rent)
  ["/ride", "ride", "/ride"],
  ["/rent", "ride", "/ride"],
  ["/carpool", "ride", "/ride"],
  ["/move", "ride", "/ride"],
  // Send (parcel)
  ["/deliver", "send", "/deliver/parcel"],
  // Work cluster and its sections
  ["/services/laundry", "laundry", "/services/laundry"],
  ["/services/clean", "clean", "/services/clean"],
  ["/services/fix", "fix", "/services/fix"],
  ["/services/hire", "hire", "/services/hire"],
  ["/services/work", "hire", "/services/hire"],
  ["/services/learn", "learn", "/learn"],
  ["/services", "work", "/services"],
  ["/service", "work", "/services"],
  // Learn, Clarion, Spaces, Spotlight, Wallet, Studio
  ["/learn", "learn", "/learn"],
  ["/clarion", "clarion", "/clarion"],
  ["/give", "clarion", "/clarion"],
  ["/care", "care", "/care"],
  ["/spaces", "spaces", "/spaces"],
  ["/spotlight", "spotlight", "/spotlight"],
  ["/wallet", "wallet", "/wallet"],
  ["/studio", "studio", "/studio"],
  // Going live is part of the Studio: Back from the live host returns to Studio home.
  ["/live", "studio", "/studio"],
];

const MODULE_HOME: Record<string, string> = Object.fromEntries(MODULE_PREFIXES.map(([, id, home]) => [id, home]));

/** Screens that belong to no module: account-level pages reached from the drawer. */
export const NEUTRAL = "neutral";
export const MAIN_HOME = "home";

/** Strip query, hash and trailing slashes (the Android static export uses trailingSlash). */
export function normalizePath(pathname: string): string {
  let path = pathname.split(/[?#]/)[0] ?? "/";
  if (!path.startsWith("/")) path = "/" + path;
  path = path.replace(/\/index\.html$/, "/").replace(/\/+$/, "");
  return path || "/";
}

function matches(path: string, prefix: string) {
  return path === prefix || path.startsWith(prefix + "/");
}

/**
 * The module a path belongs to: a module id, "home" for the main Home, or
 * "neutral" for account-level screens. `orderGroup` resolves /orders/:id,
 * which the bottom nav already classifies as ride or shopping per order.
 */
export function moduleForPath(pathname: string, orderGroup?: "ride" | "shopping" | null): string {
  const path = normalizePath(pathname);
  if (path === HOME) return MAIN_HOME;
  if (orderGroup && /^\/orders\/[^/]+/.test(path) && !matches(path, "/orders/history") && !matches(path, "/orders/lists") && path !== "/orders/new") {
    return orderGroup === "ride" ? "ride" : "buy";
  }
  let best: [string, string] | null = null;
  for (const [prefix, id] of MODULE_PREFIXES) {
    if (matches(path, prefix) && (!best || prefix.length > best[0].length)) best = [prefix, id];
  }
  return best ? best[1] : NEUTRAL;
}

export function moduleHome(id: string): string | null {
  return MODULE_HOME[id] ?? null;
}

export function isModuleHome(pathname: string, id: string): boolean {
  const home = moduleHome(id);
  if (!home) return false;
  const path = normalizePath(pathname);
  // Clarion's layout renders its home at /clarion itself.
  return path === home;
}

const TRAIL_KEY = "peebee.nav.moduleTrail.v1";
const MAX_TRAIL = 12;
let memoryTrail: string[] | null = null;

function storage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

export function readModuleTrail(): string[] {
  const store = storage();
  if (store) {
    try {
      const raw = store.getItem(TRAIL_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === "string" && x in MODULE_HOME);
      }
      return [];
    } catch {
      /* fall through to memory */
    }
  }
  return memoryTrail ?? [];
}

export function writeModuleTrail(trail: string[]) {
  const next = trail.slice(-MAX_TRAIL);
  memoryTrail = next;
  try {
    storage()?.setItem(TRAIL_KEY, JSON.stringify(next));
  } catch {
    /* memory only */
  }
}

/**
 * Record a visit. Entering Home clears the trail (the next module starts
 * fresh from Home). Entering a different module appends it; consecutive visits
 * to the same module collapse into one entry. Neutral screens leave the trail alone.
 */
export function advanceModuleTrail(trail: string[], module: string): string[] {
  if (module === MAIN_HOME) return [];
  if (module === NEUTRAL || !(module in MODULE_HOME)) return trail;
  const last = trail[trail.length - 1];
  if (last === module) return trail;
  return [...trail, module].slice(-MAX_TRAIL);
}

let lastVisit: { path: string; before: string[] } | null = null;

/**
 * Record a visit to `pathname`. If the same path is reported again with a
 * better classification (an order page learns whether it is a ride), the
 * earlier entry is replaced rather than appended.
 */
export function noteModuleVisit(pathname: string, orderGroup?: "ride" | "shopping" | null) {
  const path = normalizePath(pathname);
  const trail = readModuleTrail();
  const base = lastVisit && lastVisit.path === path ? lastVisit.before : trail;
  const next = advanceModuleTrail(base, moduleForPath(path, orderGroup));
  lastVisit = { path, before: base };
  if (next !== trail) writeModuleTrail(next);
}

/**
 * Where the bottom-nav Back goes from `pathname`. Pure: returns the
 * destination and the trail to keep afterwards.
 */
export function resolveNavUp(pathname: string, trail: string[], orderGroup?: "ride" | "shopping" | null): { href: string; trail: string[] } {
  const mod = moduleForPath(pathname, orderGroup);
  if (mod === MAIN_HOME) return { href: HOME, trail: [] };
  if (mod === NEUTRAL) {
    // Account-level screen: back to the module the user was last in, else Home.
    const last = trail[trail.length - 1];
    return last ? { href: moduleHome(last)!, trail } : { href: HOME, trail: [] };
  }
  // Keep the trail consistent with where we are, in case a visit was missed.
  const here = advanceModuleTrail(trail, mod);
  if (!isModuleHome(pathname, mod)) return { href: moduleHome(mod)!, trail: here };
  // On the module home: leave this module for the one before it.
  const stack = here[here.length - 1] === mod ? here.slice(0, -1) : here;
  const previous = stack[stack.length - 1];
  return previous ? { href: moduleHome(previous)!, trail: stack } : { href: HOME, trail: [] };
}

/** Run the hierarchical Back with the router (replace keeps history from growing). */
export function goUpFromModule(
  router: { replace: (href: string) => void },
  pathname: string,
  orderGroup?: "ride" | "shopping" | null,
) {
  const result = resolveNavUp(pathname, readModuleTrail(), orderGroup);
  writeModuleTrail(result.trail);
  if (normalizePath(pathname) !== result.href) router.replace(result.href);
}

/** Destination only (for screens with their own back chevron, e.g. the product page). */
export function navUpHref(pathname: string, orderGroup?: "ride" | "shopping" | null): string {
  return resolveNavUp(pathname, readModuleTrail(), orderGroup).href;
}
