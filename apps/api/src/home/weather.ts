import { Hono } from "hono";
import { getR2Bucket, r2IsReady } from "../storage/r2.js";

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
type RecordValue = { data: MetForecast; refreshAt: number; modified: string | null };
type Version<T> = { value: T; etag: string };
type Store = {
  read<T>(key: string): Promise<Version<T> | null>;
  write<T>(key: string, value: T, previous: Version<T> | null): Promise<Version<T> | null>;
};
const PREFIX = "public-cache/home-weather/v2/";
const THROTTLE = PREFIX + "provider-gate";
const MINUTE = 60_000;
const GLOBAL_INTERVAL = 3 * 60 * MINUTE;
const FAILSAFE_GATE = MINUTE;

function storage(): Store | undefined {
  if (!r2IsReady()) return;
  const bucket = getR2Bucket();
  return {
    async read<T>(key: string) {
      const obj = await bucket.get(key);
      if (!obj) return null;
      if (!obj.etag) throw new Error("Weather cache version unavailable");
      return { value: await new Response(obj.body).json() as T, etag: obj.etag };
    },
    async write<T>(key: string, value: T, previous: Version<T> | null) {
      const onlyIf = previous
        ? new Headers({ "If-Match": `"${previous.etag}"` }) : new Headers({ "If-None-Match": "*" });
      const obj = await bucket.put(key, JSON.stringify(value), {
        onlyIf, httpMetadata: { contentType: "application/json" },
      }) as { etag?: string } | null;
      return obj?.etag ? { value, etag: obj.etag } : null;
    },
  };
}
function headerTime(v: string | null): number {
  const time = v ? Date.parse(v) : NaN;
  return Number.isFinite(time) ? time : 0;
}

export function createHomeWeatherRoutes(getStore = storage, getEdgeCache = edgeCache) {
  const route = new Hono();
  // These caches serve public data only. Neither one grants the right to fetch
  // upstream: only the strongly consistent R2 conditional write does.
  const records = new Map<string, RecordValue>();

  route.get("/v1/home/weather/:lat/:lon", async c => {
    c.header("Cache-Control", "no-store");
    if (process.env.PEEBEE_MET_WEATHER_ENABLED !== "true") return c.body(null, 503);
    const coords = cell(c.req.param("lat"), c.req.param("lon"));
    if (!coords) return c.body(null, 400);

    const [lat, lon] = coords;
    const key = PREFIX + "cell/" + coords.join("/");
    const edgeKey = new Request("https://api.peebee.online/_internal/" + key);
    const edge = getEdgeCache();
    let record = records.get(key);
    if (!record && edge) {
      try {
        const cached = await edge.match(edgeKey);
        if (cached) record = await cached.json() as RecordValue;
      } catch {}
    }
    const cacheHit = !!record && Date.now() < record.refreshAt;
    if (!cacheHit) {
      const durable = getStore();
      try {
        if (durable) record = await refreshCell(durable, key, lat, lon) ?? record;
      } catch { /* Fail closed: a storage error must never trigger an uncoordinated fetch. */ }
    }
    if (record && (record.refreshAt > Date.now() || !records.has(key))) {
      records.set(key, record);
      if (edge && !cacheHit && record.refreshAt > Date.now()) {
        const ttl = Math.ceil((record.refreshAt - Date.now()) / 1000);
        const work = edge.put(edgeKey, Response.json(record, { headers: { "Cache-Control": `public, max-age=${ttl}` } })).catch(() => undefined);
        try { c.executionCtx.waitUntil(work); } catch { await work; }
      }
    }
    const weather = record && parseWeather(record.data, Date.now());
    return weather ? c.json(weather) : c.body(null, 503);
  });
  return route;
}

async function refreshCell(store: Store, key: string, lat: string, lon: string) {
  const previous = await store.read<RecordValue>(key);
  const recorded = previous?.value;
  if (recorded && Date.now() < recorded.refreshAt) return recorded;

  const gate = await store.read<number>(THROTTLE);
  if (gate && Date.now() < gate.value) return recorded;
  // Serialize cold cells globally across Worker locations. An interrupted
  // request leaves a brief gate instead of an unlimited retry burst.
  const lease = await store.write(THROTTLE, Date.now() + FAILSAFE_GATE, gate);
  if (!lease) return recorded;
  let releaseAt = Date.now() + 1_000;
  try {
    const now = Date.now();
    const floor = now + GLOBAL_INTERVAL;
    const reserved = { data: recorded?.data ?? {}, refreshAt: floor, modified: recorded?.modified ?? null };
    // Persist the provider's minimum interval BEFORE network I/O, including
    // timeouts or crashes. Only a confirmed lease holder may send a request.
    const slot = await store.write(key, reserved, previous);
    if (!slot) return (await store.read<RecordValue>(key))?.value ?? recorded;
    let result = reserved;
    try {
      const upstream = new URL("https://api.met.no/weatherapi/locationforecast/2.0/compact");
      upstream.search = new URLSearchParams({ lat, lon }).toString();
      const headers = new Headers({ "User-Agent": "PeebeeWeather/1.0 https://peebee.online", Accept: "application/json" });
      if (recorded?.modified) headers.set("If-Modified-Since", recorded.modified);
      const res = await fetch(upstream, { headers, redirect: "error", signal: AbortSignal.timeout(4_000) });
      const retry = res.headers.get("Retry-After");
      const seconds = retry && /^\d+$/.test(retry) ? Number(retry) : NaN;
      const retryAt = Number.isFinite(seconds) ? Date.now() + seconds * 1_000 : headerTime(retry);
      result = { ...reserved, refreshAt: Math.max(floor, headerTime(res.headers.get("Expires")), retryAt) };
      if (res.status === 429 || res.status === 503) releaseAt = Math.max(releaseAt, Date.now() + 5 * MINUTE, retryAt);
      if (res.ok && res.status !== 304) {
        const data = await res.json() as MetForecast | null;
        const properties = data?.properties;
        if (Array.isArray(properties?.timeseries)) {
          result = {
            ...result,
            data: { properties: { meta: properties.meta, timeseries: properties.timeseries.slice(0, 24) } },
            modified: res.headers.get("Last-Modified"),
          };
        }
      }
    } catch { /* Reuse valid hours from the previous model; otherwise show neutral. */ }
    return (await store.write(key, result, slot))?.value ?? result;
  } finally {
    await store.write(THROTTLE, releaseAt, lease);
  }
}

export const homeWeatherRoutes = createHomeWeatherRoutes();
