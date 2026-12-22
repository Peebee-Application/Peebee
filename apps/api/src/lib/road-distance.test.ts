import assert from "node:assert/strict";
import test from "node:test";
import { createClient, type InArgs } from "@libsql/client/node";
import { setD1Binding, type D1Database } from "../db/client.js";
import { setActiveMapsProvider } from "./settings.js";
import { roadLegsKm } from "./road-distance.js";

test("roadLegsKm uses Google Directions when Google Maps is active and falls back on error", async (t) => {
  const client = createClient({ url: "file::memory:" });
  await client.execute("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT)");
  await client.execute("CREATE TABLE maps_credentials (provider TEXT, field TEXT, value TEXT)");
  setD1Binding({
    prepare(sql: string) {
      return {
        args: [] as unknown[],
        bind(...args: unknown[]) {
          this.args = args;
          return this;
        },
        async all() {
          const result = await client.execute({ sql, args: this.args as InArgs });
          return { results: result.rows, success: true, meta: { changes: result.rowsAffected } };
        },
      };
    },
  } as unknown as D1Database);
  t.after(() => {
    setD1Binding(undefined);
    client.close();
  });

  const originalKey = process.env.GOOGLE_MAPS_API_KEY;
  const originalFetch = globalThis.fetch;
  t.after(() => {
    if (originalKey === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
    else process.env.GOOGLE_MAPS_API_KEY = originalKey;
    globalThis.fetch = originalFetch;
  });

  process.env.GOOGLE_MAPS_API_KEY = "test-google-key";
  await setActiveMapsProvider("google");

  const calls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push(url);
    return new Response(
      JSON.stringify({
        status: "OK",
        routes: [{ legs: [{ distance: { value: 4200 } }, { distance: { value: 3100 } }] }],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;

  const pts = [
    { lat: 0.3476, lng: 32.5825 },
    { lat: 0.3136, lng: 32.5811 },
    { lat: 0.3012, lng: 32.6001 },
  ];
  const legs = await roadLegsKm(pts);
  assert.deepEqual(legs, [4.2, 3.1]);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /maps\.googleapis\.com\/maps\/api\/directions\/json/);
  assert.match(calls[0], /waypoints=/);

  // Simulate Google API failure -> falls back to haversine * factor
  globalThis.fetch = (async () => new Response(JSON.stringify({ status: "REQUEST_DENIED" }), { status: 200 })) as typeof fetch;
  const fallback = await roadLegsKm(pts);
  assert.equal(fallback.length, 2);
  assert.ok(fallback[0] > 0 && fallback[0] !== 4.2);

  // Switch back to streetmaps -> does not call Google Directions
  calls.length = 0;
  await setActiveMapsProvider("streetmaps");
  globalThis.fetch = (async (input: string | URL | Request) => {
    calls.push(String(input));
    return new Response("{}", { status: 500 });
  }) as typeof fetch;
  const streetLegs = await roadLegsKm(pts);
  assert.equal(streetLegs.length, 2);
  assert.equal(calls.length, 0);
});
