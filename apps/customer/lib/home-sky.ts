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

/** Weather alone uses a city name. The location header and booking flows keep the original label. */
export function weatherCity(a: Area | undefined, registry: readonly HomeCity[]) {
  if (!a) return undefined;
  const key = (name: string) => name.trim().normalize().toLowerCase();
  const place = a.label.split(",")[0].trim();
  const city = typeof a.city === "string" ? a.city.trim() : "";
  const exact = registry.find(c => key(c.name) === key(city))
    ?? registry.find(c => key(c.name) === key(place));
  // The reverse geocoder may put a small town in the city field.
  return exact?.name ?? nearestCoveredCity(a, registry)?.name ?? (city || undefined);
}
export function artwork(a: Area | undefined, registry: readonly HomeCity[]) {
  if (!a) return "urban";
  const key = (name: string) => name.trim().normalize().toLowerCase();
  const name = key(a.label.split(",")[0]);
  const exact = registry.find((c) => key(c.name) === name);
  if (exact) return exact.art;
  if (a.city && !registry.some((c) => key(c.name) === key(a.city!)))
    return "urban";
  return nearestCoveredCity(a, registry)?.art ?? "urban";
}
export function skyMode(min: number, rise = 360, set = 1080) {
  if (min < rise - 35 || min >= set + 45) return "night";
  if (min >= set - 85) return "evening";
  return min < Math.min(rise + 255, (rise + set) / 2) ? "morning" : "noon";
}
type Report = {
  time: number;
  temperature_2m: number;
  weather_code: number;
  rise: number;
  set: number;
  offset: number;
};
export function condition(w?: Report, now = Date.now()) {
  if (
    !w ||
    !Number.isFinite(w.temperature_2m) ||
    !Number.isFinite(w.weather_code) ||
    !(now >= w.time * 1000 && now - w.time * 1000 < 1800000)
  )
    return;
  return w.weather_code >= 51
    ? "rain"
    : w.weather_code >= 2
      ? "cloud"
      : w.temperature_2m >= 30
        ? "hot"
        : "clear";
}
const cache = new Map<
  string,
  { until: number; request: Promise<Report | undefined> }
>();
export function forecast(area: Area) {
  // Coarse grid only. No label, address or account identifier leaves Home.
  const key = new URLSearchParams({
    latitude: area.lat.toFixed(1),
    longitude: area.lng.toFixed(1),
    timezone: "auto",
    current: "temperature_2m,weather_code",
    daily: "sunrise,sunset",
    timeformat: "unixtime",
    forecast_days: "1",
  }).toString();
  const cached = cache.get(key);
  if (cached && cached.until > Date.now()) return cached.request;
  const request = fetch("https://api.open-meteo.com/v1/forecast?" + key, {
    signal: AbortSignal.timeout(6000),
    referrerPolicy: "no-referrer",
    credentials: "omit",
  })
    .then(async (r) => {
      if (!r.ok) return;
      const data = await r.json();
      if (!Number.isFinite(data.utc_offset_seconds)) return;
      return {
        ...data.current,
        offset: data.utc_offset_seconds,
        rise: data.daily?.sunrise?.[0],
        set: data.daily?.sunset?.[0],
      } as Report;
    })
    .catch(() => undefined);
  cache.set(key, { until: Date.now() + 600000, request });
  return request;
}
