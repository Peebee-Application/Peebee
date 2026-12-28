import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_ROUNDING_RULE, setRoundingRule } from "@peebee/shared";
import { arrivalLabel, bodaFare, carPickupTimeBlock, matchingRideQuote, offerTone, rideBoardArrivalMinutes, rideBoardDistanceLabel, rideBoardWhenChoices, predictUsual, rideProgress, toLocalInput, whenChoices, whenLabel, withinSchedule } from "./ride-home";

const at = (y: number, m: number, d: number, h: number, min = 0) => new Date(y, m - 1, d, h, min);

test("when chips respect the scheduling window", () => {
  const now = at(2026, 10, 16, 14, 2);
  const chips = whenChoices({ minLeadMinutes: 30, maxAdvanceHours: 72 }, true, now);
  assert.deepEqual(chips.map((c) => c.id), ["now", "in-30", "in-60", "tonight", "tomorrow"]);
  for (const c of chips.slice(1)) assert.ok(withinSchedule(c.at!, { minLeadMinutes: 30, maxAdvanceHours: 72 }, now));
  // A 12-hour window drops "tomorrow 07:00"; no scheduling → only Now.
  assert.ok(!whenChoices({ minLeadMinutes: 30, maxAdvanceHours: 12 }, true, now).some((c) => c.id === "tomorrow"));
  assert.deepEqual(whenChoices(null, true, now).map((c) => c.id), ["now"]);
  // Long lead time renames the first chip and skips "in 1 hour".
  const long = whenChoices({ minLeadMinutes: 90, maxAdvanceHours: null }, false, now);
  assert.equal(long[0].label, "In 90 min");
  assert.ok(!long.some((c) => c.id === "in-60" || c.id === "now"));
});

test("late evening drops tonight", () => {
  const chips = whenChoices({ minLeadMinutes: 30, maxAdvanceHours: 72 }, true, at(2026, 10, 16, 21, 0));
  assert.ok(!chips.some((c) => c.id === "tonight"));
});

test("when labels", () => {
  const now = at(2026, 10, 16, 14, 0);
  assert.equal(whenLabel(null, now), "Now");
  assert.equal(whenLabel(toLocalInput(at(2026, 10, 16, 19, 0)), now), "Today 19:00");
  assert.equal(whenLabel(toLocalInput(at(2026, 10, 17, 7, 0)), now), "Tomorrow 07:00");
});

test("usual destination by time of day", () => {
  const saved = [{ label: "Home" }, { label: "Work · Nakasero" }];
  assert.equal(predictUsual(saved, at(2026, 10, 16, 8))?.label, "Work · Nakasero"); // Friday morning
  assert.equal(predictUsual(saved, at(2026, 10, 16, 18))?.label, "Home");
  assert.equal(predictUsual(saved, at(2026, 10, 17, 8)), null); // Saturday morning
  assert.equal(predictUsual([], at(2026, 10, 16, 8)), null);
});

test("fares, arrival and progress", () => {
  assert.equal(bodaFare(4.2, 1000, 3000), 4500);
  assert.equal(bodaFare(1, 1000, 3000), 3000);
  assert.equal(bodaFare(null, 1000, 3000), null);
  assert.equal(arrivalLabel(12, null, at(2026, 10, 16, 18, 40)), "18:52");
  assert.equal(arrivalLabel(null, null), null);
  assert.ok(rideProgress("Deliver") > rideProgress("Match"));
});

test("Boda respects the admin threshold, minimum and rounding-off rule", () => {
  try {
    assert.equal(bodaFare(4.1, 1000, 3000), 4000);
    assert.equal(bodaFare(4.101, 1000, 3000), 4500);
    assert.equal(bodaFare(1, 1000, 3100), 3500);
    setRoundingRule({ enabled: false });
    assert.equal(bodaFare(4.2, 1000, 3000), 4200);
    assert.equal(bodaFare(1, 1000, 3100), 3100);
  } finally { setRoundingRule(DEFAULT_ROUNDING_RULE); }
});

test("scheduled-only Car leaves Boda available now without enabling immediate Car options", () => {
  const now = new Date(2026, 9, 16, 10);
  const rules = { minLeadMinutes: 30, maxAdvanceHours: 72 };
  const mixed = rideBoardWhenChoices(rules, true, false, now);
  assert.equal(mixed[0]?.id, "now");
  const later = mixed.find((choice) => choice.at != null);
  assert.ok(later?.at);
  assert.equal(carPickupTimeBlock(null, false, true), "Choose a pickup time");
  assert.equal(carPickupTimeBlock(later.at, false, true), undefined);
  assert.equal(carPickupTimeBlock(null, false, false), "Unavailable now");
  assert.equal(carPickupTimeBlock(null, true, true), undefined);
  assert.ok(rideBoardWhenChoices(rules, false, false, now).every((choice) => choice.at != null));
});

test("route distance labels distinguish road estimate, straight-line and direct itinerary", () => {
  assert.equal(rideBoardDistanceLabel(4.2, true, false), "4.2 km road estimate");
  assert.equal(rideBoardDistanceLabel(4.2, false, false), "4.2 km straight-line");
  assert.equal(rideBoardDistanceLabel(4.2, true, true), "4.2 km road estimate (direct)");
  assert.equal(rideBoardArrivalMinutes(12, 0), 12);
  assert.equal(rideBoardArrivalMinutes(12, 1), null);
  assert.equal(rideBoardArrivalMinutes(null, 0), null);
});
test("offer labels describe fare comparison without promising rider acceptance", () => {
  assert.equal(offerTone(8000, 10000).label, "Low offer");
  assert.equal(offerTone(9500, 10000).label, "Near app fare");
  assert.equal(offerTone(10000, 10000).label, "App fare");
  assert.equal(offerTone(11000, 10000).label, "Above app fare");
  assert.match(offerTone(11000, 10000).hint, /not guaranteed/);
});

test("only the quote for the current ordered itinerary is displayed", () => {
  const old = { key: "pickup:destination:stop1;stop2", quote: 10000 };
  assert.equal(matchingRideQuote(old, old.key), old);
  assert.equal(matchingRideQuote(old, "pickup:destination:stop2;stop1"), null);
  assert.equal(matchingRideQuote(old, "otherPickup:destination:stop1;stop2"), null);
  assert.equal(matchingRideQuote(old, null), null);
});
