import test from "node:test";
import assert from "node:assert/strict";
import { applyAction, ME, newGroup } from "./dsla-practice";
import { DEMO_LISTINGS, withPracticeListingResponses } from "../components/clarion/clarion-practice-data";

test("two Practice circle rollovers retain independent whole-shilling payout and ledger histories", () => {
  let group: ReturnType<typeof newGroup> = { ...newGroup("sample", "Fictional Circle", { sharePrice: 5_000, months: 9, loanMultiple: 2, interest: 10 }),
    members: [ME, "Nina"], holdings: { [ME]: 2, Nina: 1 }, balance: 15_001, ledger: ["Opening savings: UGX 15,001."] };
  group = applyAction(group, "admin", { type: "end-cycle" });
  assert.strictEqual(applyAction(group, "member", { type: "share-out" }), group);
  group = applyAction(group, "admin", { type: "share-out" });
  assert.equal(group.history[0]!.payouts.reduce((sum, payout) => sum + payout.amount, 0), 15_001);
  assert.deepEqual(group.history[0]!.payouts.map(payout => payout.amount), [10_001, 5_000]);
  assert.deepEqual(group.history[0]!.ledger, ["Opening savings: UGX 15,001.", "Cycle 1 share-out confirmed: UGX 15,001."]);
  assert.strictEqual(applyAction(group, "admin", { type: "share-out" }), group);
  group = applyAction(group, "admin", { type: "start-cycle" });
  assert.deepEqual(group.ledger, []);
  group = applyAction(group, "member", { type: "buy-shares", shares: 2 });
  group = applyAction(group, "admin", { type: "confirm-shares" });
  group = applyAction(group, "member", { type: "request-loan", amount: 5_000 });
  group = applyAction(group, "admin", { type: "approve-loan" });
  group = applyAction(group, "admin", { type: "issue-loan" });
  group = applyAction(group, "admin", { type: "end-cycle" });
  assert.strictEqual(applyAction(group, "admin", { type: "share-out" }), group);
  group = applyAction(group, "member", { type: "record-repayment" });
  group = applyAction(group, "admin", { type: "confirm-repayment" });
  group = applyAction(group, "admin", { type: "share-out" });
  group = applyAction(group, "admin", { type: "start-cycle" });
  assert.equal(group.cycle, 3);
  assert.deepEqual(group.ledger, []);
  assert.deepEqual(group.history.map(cycle => [cycle.cycle, cycle.total, cycle.ledger.length]), [[1, 15_001, 2], [2, 10_500, 4]]);
  assert.deepEqual(group.history[1]!.ledger, ["Share purchase confirmed: UGX 10,000.", "Loan release confirmed: UGX 5,000.", "Repayment confirmed: UGX 5,500.", "Cycle 2 share-out confirmed: UGX 10,500."]);
});

test("a Practice member can propose, but only the admin can approve an invitation", () => {
  const group = newGroup("private", "Invite only", { sharePrice: 5_000, months: 9, loanMultiple: 2, interest: 0 });
  const pending = applyAction(group, "member", { type: "invite", name: "Nina" });
  assert.deepEqual(pending.invites, ["Nina"]);
  assert.strictEqual(applyAction(pending, "member", { type: "approve-invite", name: "Nina" }), pending);
  const accepted = applyAction(pending, "admin", { type: "approve-invite", name: "Nina" });
  assert.deepEqual(accepted.members, [ME, "Nina"]);
  assert.deepEqual(accepted.invites, []);
});

test("Practice cards and their details share one total and signatures do not affect money", () => {
  const project = DEMO_LISTINGS.find(listing => listing.section === "projects")!;
  const signed = DEMO_LISTINGS.find(listing => listing.section === "petitions")!;
  const memberGroup = DEMO_LISTINGS.find(listing => listing.section === "groups")!;
  assert.equal(withPracticeListingResponses(project, { give: 10_000, volunteer: 1 }).raised, project.raised! + 10_000);
  assert.equal(withPracticeListingResponses(project, { volunteer: 1 }).supporters, project.supporters);
  assert.equal(withPracticeListingResponses(signed, { sign: 1 }).supporters, signed.supporters + 1);
  assert.equal(withPracticeListingResponses(signed, { sign: 1 }).raised, undefined);
  assert.equal(withPracticeListingResponses(memberGroup, { join: 1, paid: 1 }).supporters, memberGroup.supporters + 1);
});

test("a custom whole share count stays pending until admin confirmation", () => {
  const group = newGroup("custom", "Fictional Custom Shares", { sharePrice: 5_000, months: 9, loanMultiple: 2, interest: 10 });
  for (const shares of [0, -1, 2.5, 1001]) {
    assert.strictEqual(applyAction(group, "member", { type: "buy-shares", shares }), group);
  }
  const pending = applyAction(group, "member", { type: "buy-shares", shares: 7 });
  assert.equal(pending.pendingShares, 7);
  assert.equal(pending.balance, 0);
  assert.strictEqual(applyAction(pending, "member", { type: "confirm-shares" }), pending);
  const confirmed = applyAction(pending, "admin", { type: "confirm-shares" });
  assert.equal(confirmed.holdings[ME], 7);
  assert.equal(confirmed.balance, 35_000);
});
