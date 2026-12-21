import assert from "node:assert/strict";
import test from "node:test";
import { homeWeatherRoutes, parseWeather } from "./weather.js";

const hour = (time: string, symbol = "lightrain") => ({
  time, data: {
    instant: { details: { air_temperature: 20.4 } },
    next_1_hours: { summary: { symbol_code: symbol } },
  },
});
const time = "2026-12-21T05:00:00Z";
const end = Date.parse("2026-12-21T06:00:00Z");
const fixture = { properties: { meta: { updated_at: "2026-12-21T02:00:00Z" }, timeseries: [hour(time), hour(new Date(end).toISOString(), "cloudy")] } };
test("a location forecast only uses the current hour, not a future or expired entry", () => {
  assert.deepEqual(parseWeather(fixture, end - 1), { temperature: 20.4, symbol: "lightrain", validUntil: end });
  assert.equal(parseWeather(fixture, end)?.symbol, "cloudy");
  assert.equal(parseWeather(fixture, Date.parse(time) - 1), undefined);
  assert.equal(parseWeather(fixture, end + 3_600_000), undefined);
  assert.equal(parseWeather({ properties: { ...fixture.properties, timeseries: [{ time }] } }, end - 1), undefined);
  assert.equal(parseWeather({ properties: { ...fixture.properties, meta: { updated_at: "2026-12-19T02:00:00Z" } } }, end - 1), undefined);
});

test("requires opt-in, requests a fixed provider with coarse coordinates only, and honors expiry and revalidation", async t => {
  const env = process.env.PEEBEE_MET_WEATHER_ENABLED;
  t.after(() => { if (env === undefined) delete process.env.PEEBEE_MET_WEATHER_ENABLED; else process.env.PEEBEE_MET_WEATHER_ENABLED = env; });
  let now = end - 3_500_000;
  let calls = 0;
  t.mock.method(Date, "now", () => now);
  t.mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    calls++;
    assert.equal(String(input), "https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=0.1&lon=32.5");
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("authorization"), null);
    assert.equal(headers.get("cookie"), null);
    assert.match(headers.get("user-agent") ?? "", /PeebeeWeather/);
    const expires = new Date(now + 30 * 60_000).toUTCString();
    if (calls > 1) {
      assert.equal(headers.get("If-Modified-Since"), new Date(end - 5_000_000).toUTCString());
      return new Response(null, { status: 304, headers: { Expires: expires } });
    }
    return Response.json(fixture, { headers: { Expires: expires, "Last-Modified": new Date(end - 5_000_000).toUTCString() } });
  });
  const path = "/v1/home/weather/0.1/32.5";
  delete process.env.PEEBEE_MET_WEATHER_ENABLED;
  assert.equal((await homeWeatherRoutes.request(path)).status, 503);
  process.env.PEEBEE_MET_WEATHER_ENABLED = "true";
  assert.equal((await homeWeatherRoutes.request("/v1/home/weather/0.051/32.5")).status, 400);
  assert.equal((await homeWeatherRoutes.request("/v1/home/weather/6.0/32.5")).status, 400);
  assert.equal(calls, 0);
  const response = await homeWeatherRoutes.request(path, { headers: { Authorization: "Bearer test", Cookie: "dummy=test" } });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { validUntil: end, temperature: 20.4, symbol: "lightrain" });
  now += 29 * 60_000;
  assert.equal((await homeWeatherRoutes.request(path)).status, 200);
  assert.equal(calls, 1);
  now += 60_000;
  assert.equal((await homeWeatherRoutes.request(path)).status, 200);
  assert.equal(calls, 2);
  now = end;
  assert.equal((await (await homeWeatherRoutes.request(path)).json()).symbol, "cloudy");
  assert.equal(calls, 2);
});
