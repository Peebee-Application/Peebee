import type { HomeCity } from "@peebee/shared";
export type Area = { label: string; city?: string; lat: number; lng: number };
function distance(a: Area, c: HomeCity) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((a.lat - c.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) *
      Math.cos(c.lat * rad) *
      Math.sin(((a.lng - c.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
}
function nearestCoveredCity(a: Area, registry: readonly HomeCity[]) {
  return registry
    .map((c) => ({ ...c, d: distance(a, c) }))
    .filter((c) => c.d <= c.radius)
    .sort((a, b) => a.d - b.d || (a.name < b.name ? -1 : 1))[0];
}

// Resolve the parent city without changing the precise map label or coordinates.
function configuredCity(a: Area, registry: readonly HomeCity[]) {
  const key = (name: string) => name.trim().normalize().toLowerCase();
  const city = typeof a.city === "string" ? key(a.city) : "";
  const place = key(a.label.split(",")[0]);
  return (
    registry.find(c => key(c.name) === city) ??
    registry.find(c => key(c.name) === place) ??
    nearestCoveredCity(a, registry)
  );
}
export function weatherCity(a: Area | undefined, registry: readonly HomeCity[]) {
  if (!a) return undefined;
  const city = typeof a.city === "string" ? a.city.trim() : "";
  return configuredCity(a, registry)?.name ?? (city || undefined);
}
export function artwork(a: Area | undefined, registry: readonly HomeCity[]) {
  if (!a) return "urban";
  return configuredCity(a, registry)?.art ?? "urban";
}
export function skyMode(min: number, rise = 360, set = 1080) {
  if (min < rise - 35 || min >= set + 45) return "night";
  if (min >= set - 85) return "evening";
  return min < Math.min(rise + 255, (rise + set) / 2) ? "morning" : "noon";
}
export type Report = {
  validUntil: number;
  temperature: number;
  symbol: string;
};
export type Weather = "clear" | "hot" | "few" | "cloud" | "drizzle" | "rain" | "storm";

export function condition(w?: Report, now = Date.now()): Weather | undefined {
  if (!w || !Number.isFinite(w.temperature) || !Number.isFinite(w.validUntil) ||
      !(w.validUntil - 3_600_000 <= now && now < w.validUntil) ||
      typeof w.symbol !== "string") return;
  const symbol = w.symbol.replace(/_(day|night|polartwilight)$/, "");
  if (/^(?:light|heavy)?(?:rain|rainshowers|sleet|sleetshowers|snow|snowshowers)andthunder$/.test(symbol)) return "storm";
  if (symbol === "lightrain" || symbol === "lightrainshowers") return "drizzle";
  if (/^(?:heavy)?rain(?:showers)?$/.test(symbol)) return "rain";
  if (symbol === "partlycloudy" || symbol === "fair") return "few";
  if (symbol === "cloudy" || symbol === "fog") return "cloud";
  if (symbol === "clearsky") return w.temperature >= 30 ? "hot" : "clear";
}

export function weatherCell(area: Area) {
  const lat = Number(area.lat.toFixed(1)), lon = Number(area.lng.toFixed(1));
  if (!(lat >= -1.6 && lat <= 4.4 && lon >= 29 && lon <= 35.2)) return;
  return `${lat.toFixed(1)}/${lon.toFixed(1)}`;
}

const cache = new Map<string, { until: number; request: Promise<Report | undefined> }>();
const API = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:10000").replace(/\/$/, "");
export async function forecast(area: Area) {
  // No exact position, address, city name or account identifier is sent.
  const cell = weatherCell(area);
  if (!cell) return;
  const cached = cache.get(cell);
  if (cached && cached.until > Date.now()) return cached.request;

  const entry = { until: Date.now() + 60_000, request: fetch(`${API}/v1/home/weather/${cell}`, {
    signal: AbortSignal.timeout(6_000),
    referrerPolicy: "no-referrer",
    credentials: "omit",
  }).then(async (r) => {
    if (!r.ok) return;
    const data = await r.json() as Report;
    const now = Date.now();
    if (!data || !Number.isFinite(data.temperature) || !Number.isFinite(data.validUntil) ||
        !(data.validUntil - 3_600_000 <= now && now < data.validUntil) ||
        typeof data.symbol !== "string") return;
    entry.until = Math.min(now + 10 * 60_000, data.validUntil);
    return data;
  }).catch(() => undefined) };
  cache.set(cell, entry);
  return entry.request;
}
