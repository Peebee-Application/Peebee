import { z } from "zod";
import { key } from "./cards.js";
import {
  check,
  hosts,
  isHost,
  notify,
  type Pledge,
  type Card,
} from "./model.js";
import { eatInstant } from "../lib/validation.js";
import { newId } from "../lib/ids.js";
import type { DbStatement } from "../db/client.js";

export const weddingActions = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("propose"),
      payee: key,
      closes: z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/),
      target: z.number().int().positive().safe().optional(),
    })
    .strict(),
  z.object({ action: z.literal("approve"), proposal: key }).strict(),
  z.object({ action: z.literal("disable") }).strict(),
  z
    .object({
      action: z.literal("pledge"),
      expected: key,
      amount: z.number().int().positive().safe(),
      remind: z.boolean(),
    })
    .strict(),
  z
    .object({
      action: z.literal("reduce"),
      pledge: key,
      balance: z.number().int().nonnegative().safe(),
    })
    .strict(),
  z.object({ action: z.literal("stop"), pledge: key }).strict(),
]);
export type Choice = { id: string; label: string };
export function openBalance(c: Card, p: Pledge) {
  if (p.cancelled) return 0;
  return Math.max(
    0,
    p.amount -
      c.gifts
        .filter((g) => g.pledge === p.id && g.status === "confirmed")
        .reduce((sum, g) => sum + g.amount, 0),
  );
}
export function weddingView(c: Card, user: string, choices: Choice[]) {
  const proposal = c.proposal;
  const ended = !!proposal && Date.now() >= proposal.end;
  const p = c.pledges.find((p) => p.donor === user);
  const mine = isHost(c, user);
  return {
    end: proposal?.end,
    ended,
    target: proposal?.target,
    expected: c.destination ? proposal?.id : undefined,
    locked: !!(c.pledges.length || c.gifts.length),
    ...(mine
      ? {
          choices,
          proposal: proposal && {
            id: proposal.id,
            label: proposal.label,
            approved: proposal.approved.includes(user),
          },
          outstanding: ended
            ? 0
            : c.pledges.reduce((n, p) => n + openBalance(c, p), 0),
        }
      : {}),
    pledge: p && {
      id: p.id,
      balance: openBalance(c, p),
      remind: p.remind && !ended,
      cancelled: p.cancelled,
    },
  };
}
export function wedding(
  c: Card,
  user: string,
  b: z.infer<typeof weddingActions>,
  writes: DbStatement[],
  choices: Choice[],
) {
  check(user && c.template === "wedding" && c.claimed && !c.archived);
  const q = c.proposal;
  if (b.action === "reduce" || b.action === "stop") {
    const p = c.pledges.find((p) => p.donor === user && p.id === b.pledge);
    check(p);
    if (b.action === "stop") {
      p.remind = false;
      return;
    }
    check(q && Date.now() < q.end && !p.cancelled);
    const remaining = openBalance(c, p);
    check(b.balance <= remaining, "You can only reduce the open balance.");
    p.amount -= remaining - b.balance;
    if (!b.balance) {
      p.cancelled = true;
      p.remind = false;
    }
    return;
  }
  if (b.action === "pledge") {
    check(
      !isHost(c, user) &&
        c.published &&
        c.destination &&
        q &&
        q.id === b.expected &&
        q.end > Date.now() &&
        choices.some((o) => o.id === q.payee && o.label === q.label),
    );
    check(
      !c.pledges.some((p) => p.donor === user) &&
        !c.gifts.some((g) => g.donor === user && g.status === "pending"),
      "Check your existing pledge or payment.",
    );
    c.pledges.push({
      id: newId("promise"),
      donor: user,
      amount: b.amount,
      remind: b.remind,
    });
    return;
  }
  check(
    isHost(c, user) &&
      !c.pledges.length &&
      !c.gifts.length &&
      (!q || q.end > Date.now()),
    "Fundraiser is locked.",
  );
  if (b.action === "disable") {
    delete c.proposal;
    delete c.destination;
    return;
  }
  if (b.action === "propose") {
    const end = eatInstant(b.closes.slice(0, 10), b.closes.slice(11));
    const choice = choices.find((o) => o.id === b.payee);
    check(
      end && end > Date.now() && choice,
      "Choose a verified host and a future Kampala closing time.",
    );
    c.proposal = {
      id: newId("proposal"),
      payee: b.payee,
      label: choice.label,
      end,
      target: b.target,
      approved: [],
    };
    delete c.destination;
    for (const h of hosts(c))
      if (h !== user)
        writes.push(
          notify(c, h, "Review the proposed wedding recipient and deadline."),
        );
    return;
  }
  check(
    q &&
      q.id === b.proposal &&
      choices.some((o) => o.id === q.payee && o.label === q.label),
    "Review the current verified recipient.",
  );
  if (!q.approved.includes(user)) q.approved.push(user);
  if (hosts(c).every((h) => q.approved.includes(h))) c.destination = "personal";
}
