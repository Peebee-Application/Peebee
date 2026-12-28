import assert from "node:assert/strict";
import { test } from "node:test";
import { documentProgress, documentStatusMessage, validOptionalLicenceDate } from "./onboarding.ts";

const all = { ownerIdRequired: true, driverIdRequired: true, driverLicenceRequired: true };
const none = { ownerIdRequired: false, driverIdRequired: false, driverLicenceRequired: false };

test("configured identity requirements are role-specific and only actual uploaded-file flags count", () => {
  const files = { national_id: true, licence: false };
  assert.deepEqual(documentProgress("owner", all, files), { required: ["national_id"], onFile: ["national_id"], missing: [] });
  assert.deepEqual(documentProgress("driver", all, files), { required: ["national_id", "licence"], onFile: ["national_id"], missing: ["licence"] });
  assert.deepEqual(documentProgress("driver", { ...all, driverIdRequired: false }, files), { required: ["licence"], onFile: [], missing: ["licence"] });
  assert.deepEqual(documentProgress("owner", none, files), { required: [], onFile: [], missing: [] });
});

test("unknown config or file-status data is not presented as completed", () => {
  assert.equal(documentProgress("driver", null, { national_id: true, licence: true }), null);
  assert.equal(documentProgress("driver", { ...all, driverLicenceRequired: undefined }, { national_id: true, licence: true }), null);
  assert.equal(documentProgress("driver", all, null), null);
  assert.equal(documentProgress("driver", all, { national_id: true }), null);
});

test("recorded uploads, pending approval, rejection, and suspension are kept distinct", () => {
  const complete = documentProgress("driver", all, { national_id: true, licence: true });
  const incomplete = documentProgress("driver", all, { national_id: true, licence: false });
  const notRequired = documentProgress("driver", none, { national_id: false, licence: false });
  assert.match(documentStatusMessage("none", incomplete), /after submitting/);
  assert.match(documentStatusMessage("none", notRequired), /no required identity uploads/);
  assert.match(documentStatusMessage("pending", incomplete), /remaining required documents; approval is still pending/);
  assert.match(documentStatusMessage("pending", complete), /role remains pending/);
  assert.match(documentStatusMessage("pending", notRequired), /still waiting for a decision/);
  assert.match(documentStatusMessage("rejected", complete), /not approved/);
  assert.match(documentStatusMessage("suspended", complete), /does not restore approval/);
  assert.match(documentStatusMessage("approved", incomplete), /role has been approved/);
});

test("optional expiry input checks real dates without inventing an eligibility rule", () => {
  for (const date of ["", "2028-02-29", "2025-01-01", "2040-12-31"]) assert.equal(validOptionalLicenceDate(date), true, date);
  for (const date of ["2027-02-29", "2026-13-01", "2026-04-31", "tomorrow", "26-09-01", "2026-9-1"]) assert.equal(validOptionalLicenceDate(date), false, date);
});
