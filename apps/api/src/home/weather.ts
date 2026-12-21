import { Hono } from "hono";

type Hour = { time?: string; data?: {
  instant?: { details?: { air_temperature?: number } };
  next_1_hours?: { summary?: { symbol_code?: string } };
} };
type MetForecast = { properties?: { meta?: { updated_at?: string }; timeseries?: Hour[] } };

export function parseWeather(data: MetForecast, now: number) {
  const updated = Date.parse(data?.properties?.meta?.updated_at ?? "");
  // A valid hour in a days-old model is not a fresh weather reading.
  if (!(now - 18 * 3_600_000 <= updated && updated <= now + 300_000)
      || !Array.isArray(data?.properties?.timeseries)) return;
  // MET's symbol describes the hour starting at this entry. Don't pick the
  // nearest future entry or treat a six-hour summary as the present weather.
  for (const hour of data.properties.timeseries) {
    const time = Date.parse(hour?.time ?? "");
    const validUntil = time + 3_600_000;
    if (!(time <= now && now < validUntil)) continue;
    const temperature = hour.data?.instant?.details?.air_temperature;
    const symbol = hour.data?.next_1_hours?.summary?.symbol_code;
    if (typeof temperature !== "number" || !Number.isFinite(temperature) ||
        typeof symbol !== "string" || !/^[a-z]+(?:_(?:day|night|polartwilight))?$/.test(symbol)) return;
    return { validUntil, temperature, symbol };
  }
}

type Cache = {
  match(key: Request): Promise<Response | undefined>;
  put(key: Request, response: Response): Promise<void>;
};
function edgeCache(): Cache | undefined {
  return (globalThis as { caches?: { default?: Cache } }).caches?.default;
}

// Coarse cells in and immediately around Uganda. The public route does not
// accept URLs, exact locations, free text or arbitrary worldwide cache keys.
function cell(lat: string, lon: string) {
  if (!/^-?(?:0|[1-9]\d?)\.\d$/.test(lat) || !/^(?:0|[1-9]\d?)\.\d$/.test(lon)) return;
  const a = Number(lat), b = Number(lon);
  if (a < -1.6 || a > 4.4 || b < 29 || b > 35.2) return;
  return [a.toFixed(1), b.toFixed(1)] as const;
}
type UpstreamRecord = { data: MetForecast; refreshAt: number; modified: string | null };
const records = new Map<string, UpstreamRecord>();
const active = new Set<string>();
let nextStart = 0;
const HOUR = 3_600_000;
const MINUTE = 60_000;

export const homeWeatherRoutes = new Hono();
homeWeatherRoutes.get("/v1/home/weather/:lat/:lon", async c => {
  c.header("Cache-Control", "no-store");
  if (process.env.PEEBEE_MET_WEATHER_ENABLED !== "true") return c.body(null, 503);
  const coords = cell(c.req.param("lat"), c.req.param("lon"));
  if (!coords) return c.body(null, 400);

  const [lat, lon] = coords;
  const id = coords.join(",");
  const key = new Request(`https://api.peebee.online/_internal/weather-cache/v1/${lat}/${lon}`);
  const cache = edgeCache();
  let record = records.get(id);
  if (!record && cache) {
    try {
      const stored = await cache.match(key);
      if (stored) record = await stored.json() as UpstreamRecord;
    } catch { /* A cache fault does not make weather essential to Home. */ }
  }
  const now = Date.now();
  if ((!record || now >= record.refreshAt) && now >= nextStart && !active.has(id)) {
    nextStart = now + 1_000;
    active.add(id);
    const upstream = new URL("https://api.met.no/weatherapi/locationforecast/2.0/compact");
    upstream.search = new URLSearchParams({ lat, lon }).toString();
    const headers = new Headers({ "User-Agent": "PeebeeWeather/1.0 https://peebee.online", Accept: "application/json" });
    if (record?.modified) headers.set("If-Modified-Since", record.modified);
    try {
      const res = await fetch(upstream, { headers, redirect: "error", signal: AbortSignal.timeout(4_000) });
      const expires = Date.parse(res.headers.get("Expires") ?? "");
      const refreshAt = Math.max(now + 10 * MINUTE, Number.isFinite(expires) ? expires : now + 30 * MINUTE);
      if (res.status === 304 && record) {
        record = { ...record, refreshAt };
      } else if (res.ok) {
        const data = await res.json() as MetForecast;
        const properties = data.properties;
        record = {
          data: { properties: { meta: properties?.meta, timeseries: properties?.timeseries?.slice(0, 24) } },
          refreshAt,
          modified: res.headers.get("Last-Modified"),
        };
      } else {
        if (res.status === 429 || res.status === 503) {
          const retry = res.headers.get("Retry-After") ?? "";
          const retryAt = /^\d+$/.test(retry) ? now + Number(retry) * 1000 : Date.parse(retry);
          nextStart = Math.max(now + 5 * MINUTE, Number.isFinite(retryAt) ? retryAt : 0);
        }
        throw new Error("weather unavailable");
      }
    } catch {
      const refreshAt = Math.max(now + MINUTE, nextStart);
      record = record ? { ...record, refreshAt } : { data: {}, refreshAt, modified: null };
    } finally {
      active.delete(id);
    }
    records.set(id, record);
    if (cache) {
      const ttl = Math.ceil((Math.max(record.refreshAt, now + 24 * HOUR) - now) / 1000);
      try { await cache.put(key, Response.json(record, { headers: { "Cache-Control": `public, max-age=${ttl}` } })); } catch {}
    }
  }
  const weather = record && parseWeather(record.data, Date.now());
  return weather ? c.json(weather) : c.body(null, 503);
});
