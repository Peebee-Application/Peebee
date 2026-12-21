import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";
import { type DbStatement, db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { phoneString, eatInstant } from "../lib/validation.js";
import { makeChallenge, newCode, proofIsValid } from "../lib/phone-proof.js";
import { account, key } from "./cards.js";
import { check, notify, type Card, type Invite } from "./model.js";

const guest = { phone: phoneString, name: z.string().trim().min(1).max(80) };
const auth = { phone: phoneString, proof: z.string().max(1000) };
export const partyActions = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("party"),
      venue: z.string().trim().min(1).max(200),
      time: z
        .string()
        .refine(
          (s) =>
            s.length === 16 &&
            s[10] === "T" &&
            !!eatInstant(s.slice(0, 10), s.slice(11)),
        ),
    })
    .strict(),
  z
    .object({ action: z.literal("staff"), account: key, allow: z.boolean() })
    .strict(),
  z.object({ action: z.literal("invite"), ...guest }).strict(),
  z.object({ action: z.literal("cancel") }).strict(),
  z
    .object({
      action: z.literal("manage"),
      guest: key,
      operation: z.enum(["approve", "revoke", "reissue"]),
    })
    .strict(),
  z.object({ action: z.literal("scan"), pass: z.string().max(1200) }).strict(),
  z
    .object({
      action: z.literal("manual"),
      guest: key,
      version: z.number().int(),
    })
    .strict(),
  z
    .object({
      action: z.literal("rsvp"),
      ...auth,
      answer: z.enum(["yes", "no"]),
    })
    .strict(),
  z
    .object({
      action: z.literal("plus"),
      ...auth,
      extra: z.object(guest).strict(),
    })
    .strict(),
]);
export const guestView = z
  .object({ action: z.literal("guest"), ...auth })
  .strict();
export const codeRequest = z
  .object({ action: z.literal("code"), phone: phoneString })
  .strict();
export async function requestCode(id: string, phone: string) {
  // Do not test membership until after verification. Only the staging fixture
  // operator can read this inbox, never the sender of a forwarded invite.
  const code = newCode();
  await db.execute({
    sql: "INSERT INTO birthday_outbox(card,recipient,message) VALUES(?,?,?)",
    args: [id, phone, code],
  });
  return makeChallenge(phone, "birthday", code);
}
function secret() {
  check(process.env.JWT_SECRET);
  return new TextEncoder().encode(process.env.JWT_SECRET);
}
function active(c: Card) {
  check(
    c.published && c.claimed && !c.archived && c.party && !c.party.cancelled,
  );
  return c.party;
}
async function invited(
  c: Card,
  b:
    | z.infer<typeof guestView>
    | (z.infer<typeof partyActions> & { proof: string; phone: string }),
) {
  check(
    await proofIsValid(b.proof, b.phone, "birthday"),
    "Verify the invited number again.",
  );
  const g = active(c).guests.find(
    (i) => i.phone === b.phone && i.approved && !i.revoked,
  );
  check(g);
  return g;
}
export async function visit(
  c: Card,
  b: z.infer<typeof guestView>,
  seconds: number,
) {
  const g = await invited(c, b);
  const { time, venue } = active(c);
  const exp = Math.floor(Date.now() / 1000) + seconds;
  const pass =
    g.rsvp === "yes"
      ? await new SignJWT({ version: g.version })
          .setProtectedHeader({ alg: "HS256" })
          .setIssuer("peebee-birthdays")
          .setAudience(c.id)
          .setSubject(g.id)
          .setExpirationTime(exp)
          .sign(secret())
      : undefined;
  return {
    time,
    venue,
    name: g.name,
    rsvp: g.rsvp,
    pass,
    seconds,
    checked: !!g.checked,
  };
}
export function roster(c: Card, user: string) {
  check(user && (c.owner === user || c.staff.includes(user)));
  const guests = active(c).guests;
  return {
    host: c.owner === user,
    guests: guests
      .filter((g) => g.approved && !g.revoked)
      .map(({ id, name, rsvp, checked, version }) => ({
        id,
        name,
        rsvp,
        checked,
        version,
      })),
  };
}
function invite(
  c: Card,
  b: { phone: string; name: string },
  writes: DbStatement[],
  requestedBy?: string,
) {
  const p = active(c);
  check(
    !p.guests.some((g) => g.phone === b.phone && !g.revoked),
    "This number is already on the list.",
  );
  const g: Invite = {
    ...{ name: b.name, phone: b.phone },
    id: newId("guest"),
    rsvp: "waiting",
    version: 1,
    approved: !requestedBy,
    requestedBy,
  };
  p.guests.push(g);
  writes.push(
    notify(
      c,
      requestedBy ? c.owner : g.phone,
      requestedBy
        ? "A plus-one needs approval."
        : "You have a free party invitation.",
    ),
  );
}
export async function party(
  c: Card,
  user: string,
  b: z.infer<typeof partyActions>,
  writes: DbStatement[],
) {
  check(c.published && c.claimed && !c.archived);
  const host = user === c.owner;
  if (b.action === "party") {
    check(host && !c.party?.cancelled);
    c.party = {
      venue: b.venue,
      time: b.time,
      cancelled: false,
      guests: c.party?.guests ?? [],
    };
    for (const g of c.party.guests)
      if (g.approved && !g.revoked) {
        g.version++;
        writes.push(
          notify(c, g.phone, "Party details changed. Refresh your pass."),
        );
      }
    return;
  }
  const p = active(c);
  if (b.action === "rsvp" || b.action === "plus") {
    const g = await invited(c, b);
    if (b.action === "plus") {
      check(g.rsvp === "yes");
      invite(c, b.extra, writes, g.id);
    } else if (g.rsvp !== b.answer) {
      check(!g.checked);
      g.rsvp = b.answer;
      g.version++;
    }
    return;
  }
  if (b.action === "scan" || b.action === "manual") {
    check(user && (host || c.staff.includes(user)));
    const invalid = { result: "Invalid/cancelled" };
    let guest: Invite | undefined;
    if (b.action === "manual") {
      check(host);
      guest = p.guests.find((g) => g.id === b.guest && g.version === b.version);
    } else {
      try {
        const { payload } = await jwtVerify(b.pass, secret(), {
          issuer: "peebee-birthdays",
          audience: c.id,
          algorithms: ["HS256"],
          currentDate: new Date(Date.now()),
          requiredClaims: ["exp", "sub"],
        });
        guest = p.guests.find(
          (g) => g.id === payload.sub && g.version === payload.version,
        );
      } catch {
        return invalid;
      }
    }
    if (!guest || guest.revoked || !guest.approved || guest.rsvp !== "yes")
      return invalid;
    if (guest.checked)
      return { result: "Already checked in", name: guest.name };
    guest.checked = Date.now();
    return { result: "Valid", name: guest.name };
  }
  check(host);
  if (b.action === "staff") {
    await account(b.account);
    c.staff = c.staff.filter((id) => id !== b.account);
    if (b.allow) c.staff.push(b.account);
    writes.push(notify(c, b.account, "Check-in access changed."));
    return;
  }
  if (b.action === "invite") {
    invite(c, b, writes);
    return;
  }
  if (b.action === "cancel") {
    p.cancelled = true;
    for (const g of p.guests)
      if (g.approved && !g.revoked)
        writes.push(
          notify(c, g.phone, "Party cancelled. Your pass has been cancelled."),
        );
    return;
  }
  const g = p.guests.find((i) => i.id === b.guest);
  check(g && !g.revoked);
  if (b.operation === "approve") {
    check(!g.approved);
    g.approved = true;
  }
  if (b.operation === "revoke") g.revoked = true;
  if (b.operation === "reissue") check(g.approved && !g.checked);
  g.version++;
  writes.push(
    notify(
      c,
      g.phone,
      g.revoked
        ? "Invitation revoked."
        : "Your invitation is ready. Open your new pass.",
    ),
  );
}
