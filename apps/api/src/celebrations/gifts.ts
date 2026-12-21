import { z } from "zod";
import type { ChannelsConfig } from "@peebee/shared";
import { db, type DbStatement } from "../db/client.js";
import { kycState, ageOn } from "../channels/kyc.js";
import {
  liveCauses,
  finalizeDonation,
  getCauseById,
} from "../channels/causes.js";
import { personalWalletIsActive } from "../wallet/personal-wallet.js";
import { walletIsFrozen } from "../wallet/freeze.js";
import { primaryWalletMovementStatements } from "../wallet/service.js";
import { mockCheckStatus } from "../payments/yo/mock.js";
import { newId } from "../lib/ids.js";
import { weddingView, openBalance } from "./wedding.js";
import { account, key } from "./cards.js";
import {
  change,
  check,
  cutoff,
  pilot,
  hosts,
  isHost,
  notify,
  canRead,
  type Card,
  type Gift,
} from "./model.js";

export const payments = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("configure"),
      mode: z.enum(["wishes", "personal", "project"]),
      project: key.optional(),
      target: z.number().int().positive().safe().optional(),
      sameDay: z.boolean(),
    })
    .strict(),
  z
    .object({
      action: z.literal("give"),
      request: z.string().uuid(),
      amount: z.number().int().positive(),
      expected: key,
      pledge: key.optional(),
    })
    .strict(),
]);
async function verified(owner: string, cfg: ChannelsConfig) {
  if (!cfg.celebrations.gifts) return false;
  const k = await kycState(owner, cfg);
  const row = (
    await db.execute({
      sql: "SELECT date_of_birth FROM creator_kyc JOIN users ON users.id=creator_kyc.user_id WHERE users.status='active' AND user_id=? AND phone_verified_at IS NOT NULL",
      args: [owner],
    })
  ).rows[0];
  return (
    k.status === "approved" &&
    k.accountType === "individual" &&
    (ageOn(String(row?.date_of_birth)) ?? 0) >=
      Math.max(18, cfg.kyc.minAgeToWithdraw)
  );
}
export async function choices(c: Card, cfg: ChannelsConfig) {
  const options = [];
  for (const id of hosts(c)) {
    if (
      (await verified(id, cfg)) &&
      (await personalWalletIsActive(id)) &&
      !(await walletIsFrozen(id))
    ) {
      options.push({
        id,
        label: (await account(id)) + " · Peebee wallet · " + id,
      });
    }
  }
  return options;
}
async function recipient(c: Card, cfg: ChannelsConfig) {
  if (c.template === "wedding") {
    const q = c.proposal;
    if (
      c.destination &&
      q &&
      (await choices(c, cfg)).some(
        (o) => o.id === q.payee && o.label === q.label,
      )
    )
      return { label: q.label, slug: undefined };
    return;
  }
  if (!c.destination || !(await verified(c.owner, cfg))) return;
  if (c.destination === "personal") {
    if (
      (await personalWalletIsActive(c.owner)) &&
      !(await walletIsFrozen(c.owner))
    )
      return { label: c.name + " · Peebee wallet", slug: undefined };
  } else if (cfg.causes.enabled) {
    const p = await getCauseById(c.destination);
    if (
      p &&
      p.environment === "sandbox" &&
      p.status === "live" &&
      p.funding_mode === "keep" &&
      Date.parse(p.ends_at.replace(" ", "T") + "Z") > Date.now()
    )
      return { label: p.title, slug: p.slug };
  }
}
export async function summary(c: Card, user: string, cfg: ChannelsConfig) {
  const end = cutoff(c.day, c.sameDay);
  const to = await recipient(c, cfg);
  const mine = isHost(c, user);
  const canSet =
    c.template === "birthday" && mine && (await verified(c.owner, cfg));
  const last = c.gifts.filter((g) => g.donor === user).at(-1);
  return {
    end,
    ended: Date.now() >= end,
    recipient: to?.label,
    slug: to?.slug,
    expected: to ? c.destination : undefined,
    paused: !!c.destination && !to,
    locked: !!c.gifts.length,
    target: c.target,
    sameDay: c.sameDay,
    choice: mine ? c.destination : undefined,
    total: c.gifts.reduce(
      (n, g) => n + (g.status === "confirmed" ? g.amount : 0),
      0,
    ),
    minimum: cfg.causes.minDonationUgx,
    maximum: cfg.causes.maxDonationUgx,
    status: last?.status,
    ...(c.template === "wedding"
      ? weddingView(c, user, mine ? await choices(c, cfg) : [])
      : {}),
    canSet,
    projects:
      canSet && cfg.causes.enabled
        ? (await liveCauses())
            .filter((p) => p.funding_mode === "keep")
            .map(({ id, title }) => ({ id, title }))
        : [],
  };
}
export async function pay(
  c: Card,
  user: string,
  b: z.infer<typeof payments>,
  cfg: ChannelsConfig,
  writes: DbStatement[],
) {
  check(user && c.claimed && !c.archived);
  if (b.action === "configure") {
    check(c.template === "birthday");
    check(
      user === c.owner &&
        !c.gifts.length &&
        Date.now() < cutoff(c.day, c.sameDay),
      "Gift settings are locked.",
    );
    c.sameDay = b.sameDay;
    c.target = b.target;
    if (b.mode === "project") check(b.project && b.project !== "personal");
    c.destination =
      b.mode === "personal"
        ? "personal"
        : b.mode === "project"
          ? b.project
          : undefined;
    if (c.destination)
      check(
        await recipient(c, cfg),
        "Verify your account and choose an available recipient.",
      );
    return;
  }
  check(c.published && !isHost(c, user));
  const prior = c.gifts.find(
    (g) => g.request === b.request && g.donor === user,
  );
  if (prior) {
    check(prior.amount === b.amount);
    return;
  }
  check(
    !c.gifts.some((g) => g.donor === user && g.status === "pending"),
    "Pending. Check your gift before trying again.",
  );
  check(
    b.amount >= cfg.causes.minDonationUgx &&
      b.amount <= cfg.causes.maxDonationUgx,
    "Check the gift amount.",
  );
  check(
    c.destination &&
      b.expected === (c.proposal?.id ?? c.destination) &&
      (await recipient(c, cfg)),
    "Giving paused. Check the recipient again.",
  );
  const pledge = c.pledges.find(
    (p) => p.donor === user && !p.cancelled && openBalance(c, p) > 0,
  );
  check(
    b.pledge === pledge?.id && (!pledge || b.amount <= openBalance(c, pledge)),
    "Check your remaining pledge.",
  );
  const started = Date.now();
  check(
    started < (c.proposal?.end ?? cutoff(c.day, c.sameDay)),
    "Giving has closed.",
  );
  const g: Gift = {
    id: newId("bgift"),
    pledge: b.pledge,
    request: b.request,
    donor: user,
    amount: b.amount,
    started,
    recipient:
      c.destination === "personal"
        ? (c.proposal?.payee ?? c.owner)
        : c.destination,
    status: "pending",
  };
  c.gifts.push(g);
  // The server receipt doubles as the simulated Yo reference. No external dispatch.
  if (c.destination !== "personal")
    writes.push({
      sql: `INSERT INTO donations(id,cause_id,code,anonymous,amount_ugx,method,environment,provider,provider_ref)
 VALUES(?,?,?,1,?,'momo','sandbox','yo_mock',?)`,
      args: [
        g.id,
        c.destination,
        crypto.randomUUID().toUpperCase(),
        g.amount,
        g.id,
      ],
    });
}

// Receipt reconciliation is independent of page access, party and cutoff.
// The project ledger has its own idempotency key. A retry after a crash reads its result.
export async function reconcile(id: string) {
  check(await pilot());
  await change(id, async (c, writes) => {
    for (const g of c.gifts) {
      if (c.destination === "personal" && g.status === "confirmed") continue;
      if (g.status === "refunded" || g.status === "failed") continue;
      const result = mockCheckStatus(g.id, new Date(g.started).toISOString());
      if (c.destination !== "personal") {
        if (result === "SUCCEEDED" && g.status === "pending")
          await finalizeDonation(g.id);
        if (result === "FAILED")
          await db.execute({
            sql: "UPDATE donations SET status='failed' WHERE id=? AND status='pending'",
            args: [g.id],
          });
        const row = (
          await db.execute({
            sql: "SELECT status FROM donations WHERE id=? AND cause_id=? AND environment='sandbox'",
            args: [g.id, g.recipient],
          })
        ).rows[0];
        if (row?.status === "successful") g.status = "confirmed";
        if (row?.status === "refunded" || row?.status === "failed")
          g.status = row.status;
      } else if (g.status === "pending") {
        if (result === "FAILED") g.status = "failed";
        if (result === "SUCCEEDED") {
          const credit = await primaryWalletMovementStatements({
            userId: g.recipient,
            amount: g.amount,
            environment: "sandbox",
            type: "adjustment",
            note: "Celebration gift",
            counterpartyId: g.donor,
            idempotencyKey: g.id,
          });
          check(credit);
          writes.push(...credit);
          g.status = "confirmed";
        }
      }
    }
  });
}
// Trusted sandbox reversal only. Never exposed to card owners or scanners.
export async function reversePersonal(id: string, receipt: string) {
  check(await pilot());
  await change(id, async (c, writes) => {
    const g = c.gifts.find((g) => g.id === receipt);
    check(c.destination === "personal" && g);
    if (g.status === "refunded") return;
    check(g.status === "confirmed");
    const debit = await primaryWalletMovementStatements({
      userId: g.recipient,
      amount: g.amount,
      environment: "sandbox",
      type: "order_payment",
      note: "Celebration gift reversal",
      counterpartyId: g.donor,
      idempotencyKey: "reverse:" + g.id,
    });
    check(debit);
    writes.push(...debit);
    g.status = "refunded";
  });
}
export async function sweepCelebrations() {
  const cfg = await pilot();
  if (!cfg) return;
  const now = Date.now();
  const due = await db.execute({
    sql: `SELECT id FROM celebration_cards WHERE json_extract(state,'$.proposal.end') BETWEEN ? AND ? AND EXISTS(SELECT 1 FROM json_each(state,'$.pledges') WHERE json_extract(value,'$.remind')=1 AND json_extract(value,'$.notified') IS NOT 1) LIMIT 20`,
    args: [now, now + cfg.celebrations.reminderHours * 3600000],
  });
  for (const row of due.rows)
    await change(String(row.id), async (c, writes) => {
      for (const p of c.pledges) {
        if (
          !p.remind ||
          p.notified ||
          !c.proposal ||
          Date.now() >= c.proposal.end
        )
          continue;
        p.notified = true;
        if (
          canRead(c, p.donor) &&
          openBalance(c, p) > 0 &&
          !c.gifts.some((g) => g.donor === p.donor && g.status === "pending") &&
          (await recipient(c, cfg))
        )
          writes.push(
            notify(
              c,
              p.donor,
              "Your optional wedding pledge closes soon. You can reduce or cancel it on the card.",
            ),
          );
      }
    });
  const rows = await db.execute(`SELECT id FROM celebration_cards b WHERE EXISTS
 (SELECT 1 FROM json_each(b.state,'$.gifts') g LEFT JOIN donations d ON d.id=json_extract(g.value,'$.id')
 WHERE json_extract(g.value,'$.status')='pending' OR (json_extract(g.value,'$.status')='confirmed' AND d.status='refunded')) LIMIT 20`);
  for (const r of rows.rows) await reconcile(String(r.id));
}
