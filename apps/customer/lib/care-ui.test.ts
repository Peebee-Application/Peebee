import test from "node:test";
import assert from "node:assert/strict";
import { activeFilterCount, ageLabel, ago, medsFromPrescriptions, relationLabel, splitReminderTitle, availablePresets, dayPartOf, dayStrip, fundMonth, grantDestinations, initial, presetDestinations, presetForMode, quickAmounts, remainingGrant, shortName, slotsByPart, timeLabel, ugx, visitTag } from "./care-ui";
import { careNavItemForPath, CARE_NAV_ITEMS } from "./care-nav";

test("Care nav keeps the approved seven links and lights only its own", () => {
  assert.deepEqual(CARE_NAV_ITEMS.map((i) => i.label), ["Doctors", "Visits", "Tests", "Records", "Refills", "Nurse", "Fund"]);
  assert.equal(careNavItemForPath("/care"), null);
  assert.equal(careNavItemForPath("/care/fund"), "fund");
  assert.equal(careNavItemForPath("/care/reminders"), null);
  assert.equal(careNavItemForPath("/care/records"), "records");
});

test("formatting helpers", () => {
  assert.equal(ugx(60000), "60,000");
  assert.equal(initial("Dr. Aisha Namukasa"), "A");
  assert.equal(shortName("Dr. Aisha Namukasa"), "Dr. Aisha");
  assert.equal(shortName("Grace Atim"), "Grace");
  assert.equal(timeLabel("14:00"), "2:00 pm");
  assert.equal(timeLabel("09:30", false), "9:30");
  assert.equal(dayPartOf("11:59"), "morning");
  assert.equal(dayPartOf("12:00"), "afternoon");
  assert.equal(dayPartOf("17:00"), "evening");
});

test("presets map to the server withdrawal modes", () => {
  assert.equal(presetForMode("medical_only"), "care_only");
  assert.equal(presetForMode("approval_required"), "approval");
  assert.equal(presetForMode("free_withdraw"), "allowance");
  assert.equal(presetForMode(undefined), "approval");
  assert.deepEqual(availablePresets(undefined), ["approval"]);
  assert.deepEqual(availablePresets(["medical_only", "approval_required", "free_withdraw", "purpose_account_only"]), ["care_only", "approval", "allowance"]);
  assert.deepEqual(availablePresets(["approval_required"]), ["approval"]);
});

test("fund month bar never goes negative or past 100%", () => {
  assert.deepEqual(fundMonth({ monthly_limit_ugx: 300000, spent_this_month_ugx: 115000, remaining_monthly_ugx: 185000 }), { limit: 300000, spent: 115000, left: 185000, pct: 38 });
  assert.equal(fundMonth({ monthly_limit_ugx: 100000, spent_this_month_ugx: 250000 }).pct, 100);
  assert.equal(fundMonth({ monthly_limit_ugx: 100000, spent_this_month_ugx: 250000 }).left, 0);
});

test("withdrawal destinations follow the grant and the preset", () => {
  assert.deepEqual(grantDestinations({ allow_wallet_transfer: 1, allow_momo_withdraw: 1, allow_purpose_account: 1 }, true), ["wallet", "mtn_momo", "airtel_money", "purpose_account"]);
  assert.deepEqual(grantDestinations({ allow_wallet_transfer: 0, allow_momo_withdraw: 1, allow_purpose_account: 1 }, false), ["mtn_momo", "airtel_money"]);
  assert.deepEqual(presetDestinations("care_only", true), []);
  assert.deepEqual(presetDestinations("purpose", true), ["purpose_account"]);
  assert.equal(remainingGrant({ max_amount_ugx: 50000, used_amount_ugx: 20000 }), 30000);
  assert.deepEqual(quickAmounts(35000), [10000, 20000, 30000]);
  assert.deepEqual(quickAmounts(5000), [5000]);
});

test("day strip, slots and stamps", () => {
  const strip = dayStrip(new Date(2026, 11, 29), 5);
  assert.deepEqual(strip.map((d) => d.day), [29, 30, 31, 1, 2]);
  assert.equal(strip[0].dow, "Tue");
  const parts = slotsByPart([{ slot_start: "08:30" }, { slot_start: "14:00" }, { slot_start: "18:00" }]);
  assert.equal(parts.morning.length + parts.afternoon.length + parts.evening.length, 3);
  const now = Date.parse("2026-12-29T12:00:00Z");
  assert.equal(ago("2026-12-29T11:55:00Z", now), "5m");
  assert.equal(ago("2026-12-29 10:00:00", now), "2h");
  assert.equal(visitTag("requested").label, "Requested");
  assert.equal(activeFilterCount({ radius: 5, city: "", language: "", maxFee: null, sort: "nearest", facilityType: "" }), 0);
  assert.equal(activeFilterCount({ radius: 10, city: "Entebbe", language: "", maxFee: null, sort: "nearest", facilityType: "" }), 2);
});

test("reminder titles split into who, when and what", () => {
  assert.deepEqual(splitReminderTitle("Joseph · 9 months: Measles-Rubella 1"), { who: "Joseph", when: "9 months", what: "Measles-Rubella 1" });
  assert.deepEqual(splitReminderTitle("Grace · Blood pressure review"), { who: "Grace", when: "", what: "Blood pressure review" });
  assert.deepEqual(splitReminderTitle("Antenatal visit"), { who: "", when: "", what: "Antenatal visit" });
});

test("family labels read naturally", () => {
  assert.equal(relationLabel({ relationship: "child", gender: "male" }), "Son");
  assert.equal(relationLabel({ relationship: "parent", gender: "female" }), "Mother");
  assert.equal(relationLabel({ relationship: "partner", gender: null }), "Partner");
  assert.equal(ageLabel("2026-04-02", new Date("2026-12-29T12:00:00")), "8 months");
  assert.equal(ageLabel("1962-04-02", new Date("2026-12-29T12:00:00")), "64");
  assert.equal(ageLabel(null), "");
});

test("refills come from prescription medicine lines and skip ended prescriptions", () => {
  const meds = medsFromPrescriptions([
    { id: "rx-1", rx_ref: "RX-1", status: "active", valid_until: "2027-03-01", created_at: "2026-12-01", dependant_id: "dep-grace", medications_json: JSON.stringify([{ name: "Amlodipine 5 mg", dose: "1 daily", days: 30, price_ugx: 36000, refills_left: 2, refills_total: 3 }]) },
    { id: "rx-2", rx_ref: "RX-2", status: "cancelled", valid_until: "2027-03-01", created_at: "2026-12-01", medications_json: JSON.stringify([{ name: "Old" }]) },
    { id: "rx-3", rx_ref: "RX-3", status: "active", valid_until: "2027-03-01", created_at: "2026-12-01", medications_json: "not json" },
  ]);
  assert.equal(meds.length, 1);
  assert.equal(meds[0].name, "Amlodipine 5 mg");
  assert.equal(meds[0].dose, "1 daily · 30 days");
  assert.equal(meds[0].price, 36000);
  assert.equal(meds[0].left, 2);
  assert.equal(meds[0].who, "dep-grace");
});
