import assert from "node:assert/strict";
import { test } from "node:test";
import { HIRE_CATEGORIES, hireCategoryKeywords, searchHireRoles, type TalentWorker } from "@peebee/shared";
import { applyFilters, dayKey, defaultPlan, durationLabel, mediaSrc, periodLabel, rateDetail, matchesText, hireProgress, matchesKind, NO_FILTERS, parsePlan, planEnd, planPill, planQuery, planSentence, rateParts, startDays, workerHref } from "./hire-home";

const worker = (over: Partial<TalentWorker> = {}): TalentWorker => ({
  id: "w1", name: "Grace N.", headline: "Housekeeper and cook", bio: "", skills: ["cleaning"], languages: [], categories: ["Home help"], area: null, remote: false, radiusKm: 10,
  rateType: "day", rateUgx: 40000, experienceYears: 3, portfolio: [], availability: "available", verified: true, featured: false, rating: 4.8, ratingCount: 10, jobsCompleted: 4,
  distanceKm: 2.4, phone: null, isRider: false, ...over,
});

test("the shared list has the categories and roles Sharon asked for", () => {
  assert.equal(HIRE_CATEGORIES.length, 21);
  assert.ok(HIRE_CATEGORIES.reduce((n, c) => n + c.roles.length, 0) >= 100);
  assert.ok(new Set(HIRE_CATEGORIES.map((c) => c.id)).size === HIRE_CATEGORIES.length);
});

test("role search matches names, alternatives and starts-with first", () => {
  assert.equal(searchHireRoles("maid")[0].role, "Housekeeper / maid");
  assert.equal(searchHireRoles("nann")[0].role, "Nanny / babysitter");
  assert.ok(searchHireRoles("dhobi").some((r) => r.role.includes("Laundry")));
  assert.deepEqual(searchHireRoles("x"), []);
  assert.ok(searchHireRoles("plumb").length >= 1);
});

test("dates: the start day counts as day one and the pill is short", () => {
  const plan = { start: "2026-12-08", days: 14 };
  assert.equal(planEnd(plan).getDate(), 21);
  assert.equal(planPill(plan).endsWith("2 wks"), true);
  assert.equal(planSentence(plan).endsWith("for 2 weeks."), true);
  assert.deepEqual(parsePlan(`?${planQuery(plan)}`), plan);
  assert.equal(parsePlan("?start=nope&days=3"), null);
  assert.equal(parsePlan("?start=2026-12-08&days=0"), null);
  assert.equal(startDays(new Date("2026-12-04T10:00:00"), 14).length, 14);
  assert.equal(defaultPlan(new Date("2026-12-04T10:00:00")).start, "2026-12-05");
  assert.equal(workerHref("a b", plan), "/services/hire/workers/a%20b?start=2026-12-08&days=14");
  assert.equal(workerHref("a"), "/services/hire/workers/a");
});

test("kind filter matches profile text; availability and other filters narrow the list", () => {
  const maid = worker();
  const driver = worker({ id: "w2", headline: "Driver with own car", skills: ["driving"], categories: [], distanceKm: 9, rateUgx: 90000 });
  const busy = worker({ id: "w3", availability: "busy" });
  assert.equal(matchesKind(maid, { type: "role", role: "Housekeeper / maid" }), true);
  assert.equal(matchesKind(driver, { type: "role", role: "Housekeeper / maid" }), false);
  assert.equal(matchesKind(driver, { type: "category", id: "driving-and-transport" }), true);
  assert.ok(hireCategoryKeywords("driving-and-transport").includes("driver"));
  assert.deepEqual(applyFilters([maid, driver, busy], NO_FILTERS).map((w) => w.id), ["w1", "w2"]);
  assert.deepEqual(applyFilters([maid, driver], { ...NO_FILTERS, maxKm: 5 }).map((w) => w.id), ["w1"]);
  assert.deepEqual(applyFilters([maid, driver], { ...NO_FILTERS, maxRateUgx: 50000 }).map((w) => w.id), ["w1"]);
  assert.deepEqual(applyFilters([maid, worker({ id: "w4", verified: false })], { ...NO_FILTERS, verifiedOnly: true }).map((w) => w.id), ["w1"]);
});

test("typed text matches the start of words in the name or profile", () => {
  const maid = worker();
  assert.equal(matchesText(maid, "house"), true);
  assert.equal(matchesText(maid, "grace cook"), true);
  assert.equal(matchesText(maid, "driver"), false);
  assert.equal(matchesText(maid, "  "), true);
  assert.deepEqual(applyFilters([maid], NO_FILTERS, "driver"), []);
});

test("rate shows two short lines", () => {
  assert.deepEqual(rateParts(worker()), { value: "40k", unit: "per day" });
  assert.deepEqual(rateParts(worker({ rateType: "negotiable", rateUgx: 0 })), { value: "Ask", unit: "for rate" });
});

test("progress runs to the end date, else shows how much is paid", () => {
  const c = { priceUgx: 1_000_000, paidToWorkerUgx: 250_000 };
  const p = hireProgress(c, { startsAt: new Date("2026-12-01T00:00:00Z"), plannedEnd: new Date("2026-12-31T00:00:00Z") }, new Date("2026-12-13T12:00:00Z"));
  assert.equal(p.label, "Week 2 of 5");
  assert.equal(p.pct, 42);
  assert.equal(p.ends, "Ends 31 Dec");
  assert.deepEqual(hireProgress(c, null, new Date()), { pct: 25, label: "25% paid", ends: null });
  const short = hireProgress(c, { startsAt: new Date("2026-12-01T00:00:00Z"), plannedEnd: new Date("2026-12-15T00:00:00Z") }, new Date("2026-12-04T06:00:00Z"));
  assert.equal(short.label, "Day 4 of 14");
});

test("profile helpers: the rate on the Hire button, media addresses and dates", () => {
  assert.equal(rateDetail(worker({ rateType: "day", rateUgx: 90000 })), "UGX 90,000 per day");
  assert.equal(rateDetail(worker({ rateType: "week", rateUgx: 200000 })), "UGX 200,000 per week");
  assert.equal(rateDetail(worker({ rateType: "month", rateUgx: 600000 })), "UGX 600,000 per month");
  assert.equal(rateDetail(worker({ rateType: "negotiable", rateUgx: 0 })), "Rate on request");
  assert.equal(rateParts(worker({ rateType: "week", rateUgx: 200000 })).unit, "per week");
  assert.equal(mediaSrc(null), null);
  assert.equal(mediaSrc("https://cdn.example.com/a.jpg"), "https://cdn.example.com/a.jpg");
  assert.match(mediaSrc("/v1/public/media/talent-media/u/a.jpg") ?? "", /\/v1\/public\/media\/talent-media\/u\/a\.jpg$/);
  assert.equal(durationLabel(24), "0:24");
  assert.equal(durationLabel(null), "");
  assert.equal(periodLabel("2022-01", null, true), "Jan 2022 – now");
});

test("Kampala hire dates stay literal and an unknown distance cannot meet a maximum", () => {
  assert.equal(parsePlan("start=2031-02-31&days=1"), null);
  assert.equal(dayKey(planEnd({ start: "2030-12-31", days: 90 })), "2031-03-30");
  assert.equal(dayKey(planEnd({ start: "2030-12-31", days: 1 })), "2030-12-31");
  assert.equal(dayKey(new Date("2030-12-30T21:01:00Z")), "2030-12-31");
  assert.deepEqual(applyFilters([worker({ distanceKm: null })], { ...NO_FILTERS, maxKm: 5 }), []);
});

import { hirePaymentStatus, hireMilestoneAction, hireMilestoneDue } from "../components/jobs/hire-payment-status";

test("Hire labels distinguish recorded progress, direct approval and escrow release", () => {
  assert.match(hirePaymentStatus("direct", "settled", "UGX 0"), /not proof/);
  assert.match(hirePaymentStatus("escrow", "cancelled", "UGX 0"), /does not confirm payment/);
  assert.match(hirePaymentStatus("escrow", "active", "UGX 100"), /UGX 100 recorded in escrow/);
  assert.equal(hireMilestoneAction("direct", "submitted", "UGX 100"), "Approve submitted step");
  assert.equal(hireMilestoneAction("direct", "pending", "UGX 100"), "Record step approval");
  assert.equal(hireMilestoneAction("escrow", "submitted", "UGX 100"), "Approve and release UGX 100");
  assert.equal(hireMilestoneDue("direct"), "scheduled automatic approval");
  assert.equal(hireMilestoneDue("escrow"), "scheduled automatic release");
});
