// node --experimental-strip-types --test scripts/home-discovery.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { weatherCity, artwork as resolveArt, skyMode, condition, weatherCell } from "../lib/home-sky.ts";
import { searchHome } from "../lib/home-search.ts";
import { repeatRide } from "../lib/home-routines.ts";

const cities = [
  { name: "Kampala", lat: 0.3476, lng: 32.5825, radius: 18, art: "towers" },
  { name: "Entebbe", lat: 0.051, lng: 32.464, radius: 13, art: "shore" },
];
const artwork = (a) => resolveArt(a, cities);
test("custom coverage respects nearest centre, radius, exact match and empty configuration", () => {
  const a = { lat: 0, lng: 0, label: "Locality" };
  const far = { name: "Far", lat: 0, lng: 0.05, radius: 8, art: "shore" };
  const near = { name: "Near", lat: 0, lng: 0.02, radius: 4, art: "towers" };
  assert.equal(resolveArt(a, [far, near]), "towers");
  assert.equal(resolveArt(a, [near, far]), "towers");
  assert.equal(resolveArt(a, [far, { ...near, radius: 1 }]), "shore");
  assert.equal(resolveArt({ ...a, label: "Far" }, [near, far]), "shore");
  assert.equal(resolveArt(a, []), "urban");
});
test("art never relabels the place", () => {
  const area = { lat: 0.06, lng: 32.49, label: "Katabi" };
  assert.equal(artwork(area), "shore");
  assert.equal(area.label, "Katabi");
  assert.equal(artwork({ ...area, label: "Kampala" }), "towers");
  assert.equal(artwork({ ...area, label: "Entebbe" }), "shore");
  assert.equal(artwork({ ...area, city: "Other" }), "shore");
  assert.equal(artwork({ ...area, lat: 10 }), "urban");
  assert.equal(artwork(), "urban");
});
test("local daylight boundaries, heat, rain and freshness", () => {
  assert.deepEqual(
    [7, 13, 18, 22].map((h) => skyMode(h * 60)),
    ["morning", "noon", "evening", "night"],
  );
  assert.equal(skyMode(420, 510, 1200), "night");
  const w = { validUntil: 3_600_000, temperature: 32 };
  const cases = {
    clearsky_day: "hot", fair_night: "hot", cloudy: "cloud",
    partlycloudy_day: "cloud", lightrain: "drizzle", lightrainshowers_day: "drizzle",
    rain: "rain", heavyrainshowers_night: "rain", lightrainandthunder: "storm",
    heavyrainshowersandthunder_day: "storm", snow: undefined, strange: undefined,
  };
  for (const [symbol, expected] of Object.entries(cases)) {
    assert.equal(condition({ ...w, symbol }, 101000), expected, symbol);
  }
  const clear = { ...w, symbol: "clearsky_day", temperature: 23 };
  assert.equal(condition(clear, 0), "clear");
  assert.equal(condition(clear, 3_600_000), undefined);
  assert.equal(condition(clear, -1), undefined);
  assert.equal(condition({ ...clear, temperature: null }, 0), undefined);
  assert.equal(weatherCell({ lat: 0.0517, lng: 32.464, label: "Private address" }), "0.1/32.5");
  assert.equal(weatherCell({ lat: -0.039, lng: 32.464, label: "Test" }), "0.0/32.5");
  assert.equal(weatherCell({ lat: 27, lng: 32.464, label: "Test" }), undefined);
});
const services = [
  "boda",
  "car",
  "selfdrive",
  "parcel",
  "groceries",
  "restaurants",
  "stay",
  "ambulance",
].map((id) => ({ id, label: id, description: "", href: "/" + id }));
test("only eligible actions, explicit choices and supported handoffs", () => {
  const ids = (q) => searchHome(q, services).map((s) => s.id);
  assert.deepEqual(ids("send a package"), ["parcel"]);
  assert.deepEqual(ids("go to town on a boda"), ["boda"]);
  assert.deepEqual(ids("bdoa"), ["boda"]);
  assert.deepEqual(ids("car without a driver"), ["selfdrive"]);
  assert.deepEqual(ids("hire a car"), ["car", "selfdrive"]);
  assert.equal(
    searchHome("room for three hours", services)[0].href,
    "/spaces/stay?homeHours=3",
  );
  assert.deepEqual(ids("chicken"), ["groceries", "restaurants"]);
  assert.deepEqual(ids("ambulance"), []);
  assert.deepEqual(ids("xxxxxxxx"), []);
  assert.deepEqual(searchHome("boda", []), []);
});
test("Sunday ride needs distinct recent weeks and permits explicit routines without inference", () => {
  const now = new Date(2026, 11, 20, 9);
  const history = [1, 2, 3].map((i) => ({
    id: String(i),
    kind: "ride",
    destination: "Stop",
    createdAt: new Date(2026, 11, 20 - i * 7, 9).toISOString(),
  }));
  const match = (date = now, list = history, choices = {}) =>
    repeatRide(date, list, choices, 2, 45);
  assert.equal(match()?.destination, "Stop");
  assert.equal(match(new Date(2026, 11, 21, 9)), undefined);
  assert.equal(match(new Date(2026, 11, 20, 12)), undefined);
  assert.equal(match(now, history.slice(1)), undefined);
  assert.equal(
    match(
      now,
      history.map(() => history[0]),
    ),
    undefined,
  );
  assert.equal(match(new Date(2027, 2, 7, 9)), undefined);
  assert.equal(match(now, history, { blocked: ["stop"] }), undefined);
  assert.equal(match(now, history, { skip: now.toDateString() }), undefined);
  const saved = { day: 0, minutes: 540, destination: "Saved stop" };
  assert.equal(match(now, [], { saved }), saved);
});

test("weather and artwork use the covered city, preserving the original location", () => {
  const area = Object.freeze({ label: "Kitaasa", lat: 0.06, lng: 32.49 });
  assert.equal(weatherCity(area, cities), "Entebbe");
  assert.equal(weatherCity({ ...area, city: "Kitaasa" }, cities), "Entebbe");
  assert.equal(weatherCity({ ...area, label: "Kitaasa, Entebbe", city: "Entebbe" }, cities), "Entebbe");
  assert.equal(artwork({ ...area, city: "Kitaasa" }), "shore");
  assert.equal(artwork({ ...area, city: "Kitaasa", lat: 10 }), "urban");
  assert.equal(artwork({ ...area, city: "Entebbe", lat: 10 }), "shore");
  const custom = [{ ...cities[1], name: "Test Municipality", art: "towers" }];
  assert.equal(weatherCity(area, custom), "Test Municipality");
  assert.equal(resolveArt(area, custom), "towers");
  assert.equal(area.label, "Kitaasa");
  assert.equal(weatherCity({ ...area, label: "Kololo", lat: 0.34, lng: 32.59 }, cities), "Kampala");
  assert.equal(weatherCity({ ...area, lat: 0.44, lng: 33.2, city: "Jinja" }, cities), "Jinja");
  assert.equal(weatherCity({ ...area, lat: 10 }, cities), undefined);
  assert.equal(weatherCity(undefined, cities), undefined);
});
