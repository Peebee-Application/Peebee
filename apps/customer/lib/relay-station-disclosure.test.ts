import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LastMileChoice } from "../components/LastMileChoice";
import { relayStationDisclosure } from "./relay-station-disclosure";

test("station collection separates amount due now from a later uncommitted rider estimate", () => {
  assert.deepEqual(relayStationDisclosure(8000, 11500), {
    amount: "UGX 8,000 to the station now.",
    rider: "Optional rider later: currently estimated at UGX 3,500 extra. A fresh quote is needed before booking.",
  });
});

test("equal, unavailable or lower door quotes do not imply a free later rider", () => {
  for (const door of [8000, null, undefined, 6000]) {
    assert.deepEqual(relayStationDisclosure(8000, door), {
      amount: "UGX 8,000 to the station now.",
      rider: "Optional rider later: price to be confirmed with a fresh quote before booking.",
    });
  }
});

test("unavailable station quote is not displayed as zero", () => {
  assert.equal(relayStationDisclosure(null, 9000).amount, "Station price to be confirmed.");
  assert.equal(relayStationDisclosure(undefined, 9000).rider, "Optional rider later: price to be confirmed with a fresh quote before booking.");
});

test("pending station choice visibly includes the later-rider disclosure", () => {
  const markup = renderToStaticMarkup(createElement(LastMileChoice, {
    value: "door", onChange: () => {}, stationName: "Central Station",
    doorTotal: 11500, collectTotal: 8000, choiceAtOrder: false,
  }));
  assert.match(markup, /Send to Central Station; decide on arrival/);
  assert.match(markup, /UGX 3,500 extra/);
  assert.match(markup, /fresh quote is needed before booking/);
});

test("an immediate door choice remains the quoted total, not a later option", () => {
  const markup = renderToStaticMarkup(createElement(LastMileChoice, {
    value: "door", onChange: () => {}, stationName: "Central Station",
    doorTotal: 11500, collectTotal: 8000, choiceAtOrder: true,
  }));
  assert.match(markup, /Deliver to my door/);
  assert.match(markup, /UGX 11,500/);
  assert.doesNotMatch(markup, /Optional rider later/);
});
