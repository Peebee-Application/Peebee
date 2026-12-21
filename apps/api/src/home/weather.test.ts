import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { createHomeWeatherRoutes, parseWeather } from "./weather.js";
import { setR2Binding, type R2Bucket } from "../storage/r2.js";

const hour = (time: string, symbol = "lightrain") => ({
  time, data: {
    instant: { details: { air_temperature: 20.4 } },
    next_1_hours: { summary: { symbol_code: symbol } },
  },
});
const HOUR = 3_600_000;
const start = Date.parse("2026-12-21T05:00:00Z");
const fixture = { properties: {
  meta: { updated_at: "2026-12-21T02:00:00Z" },
  timeseries: Array.from({ length: 8 }, (_, n) => hour(new Date(start + n*HOUR).toISOString(), n ? "cloudy" : "lightrain")),
} };
test("a forecast only uses its current hour and a fresh global model", () => {
  assert.deepEqual(parseWeather(fixture, start + HOUR - 1), { temperature: 20.4, symbol: "lightrain", validUntil: start + HOUR });
  assert.equal(parseWeather(fixture, start + HOUR)?.symbol, "cloudy");
  assert.equal(parseWeather(fixture, start - 1), undefined);
  assert.equal(parseWeather(fixture, start + 8*HOUR), undefined);
  assert.equal(parseWeather({ properties: { ...fixture.properties, timeseries: [{ time: new Date(start).toISOString() }] } }, start), undefined);
  assert.equal(parseWeather({ properties: { ...fixture.properties, meta: { updated_at: "2026-12-19T02:00:00Z" } } }, start), undefined);
});

function fakeBucket(): R2Bucket {
  const objects = new Map<string, { contents: string; etag: string }>();
  let version = 0;
  return {
    async get(key) {
      assert.match(key, /^public-cache\/home-weather\/v2\//);
      const object = objects.get(key);
      return object ? { etag: object.etag, body: new Response(object.contents).body! } : null;
    },
    async put(key, contents, options) {
      assert.match(key, /^public-cache\/home-weather\/v2\//);
      assert.equal(typeof contents, "string");
      const existing = objects.get(key);
      const condition = options?.onlyIf;
      assert.ok(condition);
      if (existing ? condition.get("If-Match") !== `"${existing.etag}"` : condition.get("If-None-Match") !== "*") return null;
      const etag = String(++version);
      objects.set(key, { contents: contents as string, etag });
      return { etag };
    },
    async delete() { throw new Error("weather never deletes objects"); },
  };
}

function enable(t: TestContext) {
  const env = process.env.PEEBEE_MET_WEATHER_ENABLED;
  process.env.PEEBEE_MET_WEATHER_ENABLED = "true";
  setR2Binding(fakeBucket());
  t.after(() => {
    setR2Binding(undefined);
    if (env === undefined) delete process.env.PEEBEE_MET_WEATHER_ENABLED;
    else process.env.PEEBEE_MET_WEATHER_ENABLED = env;
  });
}

test("different worker locations share privacy-safe conditional refresh and roll cached hours without traffic", async t => {
  enable(t);
  const first = createHomeWeatherRoutes();
  const second = createHomeWeatherRoutes();
  let now = start + 1_000;
  let calls = 0;
  t.mock.method(Date, "now", () => now);
  const modified = new Date(start - 5_000_000).toUTCString();
  t.mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    calls++;
    assert.equal(String(input), "https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=0.1&lon=32.5");
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("authorization"), null);
    assert.equal(headers.get("cookie"), null);
    assert.match(headers.get("user-agent") ?? "", /PeebeeWeather/);
    if (calls > 1) {
      assert.equal(headers.get("If-Modified-Since"), modified);
      return new Response(null, { status: 304, headers: { Expires: new Date(now + HOUR).toUTCString() } });
    }
    return Response.json(fixture, { headers: { Expires: new Date(now + 4*HOUR).toUTCString(), "Last-Modified": modified } });
  });
  const path = "/v1/home/weather/0.1/32.5";
  delete process.env.PEEBEE_MET_WEATHER_ENABLED;
  assert.equal((await first.request(path)).status, 503);
  process.env.PEEBEE_MET_WEATHER_ENABLED = "true";
  assert.equal((await first.request("/v1/home/weather/0.051/32.5")).status, 400);
  assert.equal((await first.request("/v1/home/weather/6.0/32.5")).status, 400);
  assert.equal(calls, 0);
  const responses = await Promise.all([first.request(path, { headers: { Authorization: "Bearer test", Cookie: "dummy=test" } }), second.request(path)]);
  assert.ok(responses.some(r => r.status === 200));
  assert.equal(calls, 1);
  assert.deepEqual(await (await second.request(path)).json(), { validUntil: start + HOUR, temperature: 20.4, symbol: "lightrain" });
  now += HOUR;
  assert.equal((await (await second.request(path)).json()).symbol, "cloudy");
  now += 2*HOUR;
  assert.equal((await first.request(path)).status, 200);
  assert.equal(calls, 1, "Expires wins over the three-hour floor");
  now += HOUR;
  const results = await Promise.all([first.request(path), second.request(path)]);
  assert.ok(results.every(r => r.status === 200));
  assert.equal(calls, 2, "only one request on revalidation");
  now += 2*HOUR;
  await second.request(path);
  assert.equal(calls, 2, "the three-hour floor wins over a short Expires");
});

test("overload Retry-After gates all cells; missing coordination never calls the provider", async t => {
  enable(t);
  const first = createHomeWeatherRoutes();
  const second = createHomeWeatherRoutes();
  let now = start;
  let calls = 0;
  t.mock.method(Date, "now", () => now);
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return new Response(null, { status: 429, headers: { "Retry-After": String(4 * 3600) } });
  });
  const path = "/v1/home/weather/0.1/32.5";
  const other = "/v1/home/weather/0.1/32.6";
  assert.equal((await first.request(path)).status, 503);
  now += 3*HOUR;
  await second.request(path);
  await second.request(other);
  assert.equal(calls, 1);
  now += HOUR;
  await second.request(other);
  assert.equal(calls, 2);
  setR2Binding(undefined);
  now += 5*HOUR;
  assert.equal((await createHomeWeatherRoutes().request(path)).status, 503);
  assert.equal(calls, 2);
});
