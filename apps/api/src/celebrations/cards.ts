import { z } from "zod";
import { db, executeBatch, type DbStatement } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { ageOn } from "../channels/kyc.js";
import { dateString } from "../lib/validation.js";
import { check, notify, hosts, isHost, type Card } from "./model.js";

export const key = z.string().trim().min(1).max(128);
const photo = z
  .string()
  .max(400000)
  .regex(/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*$/);
export const create = z
  .object({
    action: z.literal("create"),
    day: dateString,
    message: z.string().trim().min(1).max(360),
    template: z.enum(["birthday", "wedding"]).default("birthday"),
    partner: key.optional(),
    nominee: key.optional(),
    photo: photo.optional(),
  })
  .strict();
export const edits = z.discriminatedUnion("action", [
  z.object({ action: z.literal("claim") }).strict(),
  z.object({ action: z.literal("publish") }).strict(),
  z
    .object({
      action: z.literal("settings"),
      public: z.boolean(),
      closed: z.boolean(),
      age: z.number().int().min(18).max(125).optional(),
    })
    .strict(),
  z.object({ action: z.literal("archive") }).strict(),
  z
    .object({ action: z.literal("reader"), account: key, allow: z.boolean() })
    .strict(),
  z
    .object({
      action: z.literal("wish"),
      text: z.string().trim().max(800),
      photo: photo.optional(),
      parent: key.optional(),
    })
    .strict(),
  z.object({ action: z.literal("remove"), item: key }).strict(),
  z.object({ action: z.literal("report"), item: key }).strict(),
  z.object({ action: z.literal("block"), item: key }).strict(),
]);
export async function account(id: string) {
  const u = (
    await db.execute({
      sql: "SELECT id,name FROM users WHERE id=? AND status='active'",
      args: [id],
    })
  ).rows[0];
  check(u, "Use an existing Peebee account ID.");
  return String(u.name || "Peebee member");
}
function store(c: Card, jpeg: string, writes: DbStatement[]) {
  const id = newId("photo");
  writes.push({
    sql: "INSERT INTO celebration_photos(id,card,jpeg) VALUES(?,?,?)",
    args: [id, c.id, jpeg],
  });
  return id;
}
async function adultHost(id: string) {
  const row = (
    await db.execute({
      sql: "SELECT date_of_birth FROM creator_kyc WHERE user_id=?",
      args: [id],
    })
  ).rows[0];
  if (row?.date_of_birth)
    check(
      (ageOn(String(row.date_of_birth)) ?? 0) >= 18,
      "Guardian verification is unavailable.",
    );
}
export async function start(user: string, input: z.infer<typeof create>) {
  check(user);
  const owner = input.nominee ?? user;
  await adultHost(owner);
  if (input.partner) await adultHost(input.partner);
  const wedding = input.template === "wedding";
  check(wedding ? !input.nominee && !(input.partner === user) : !input.partner);
  const c: Card = {
    template: input.template,
    partner: input.partner,
    approvals: [],
    pledges: [],
    organizers: [],
    id: newId("celebration"),
    creator: user,
    owner,
    name:
      (await account(owner)) +
      (input.partner ? " & " + (await account(input.partner)) : ""),
    day: input.day,
    message: input.message,
    claimed: !wedding && owner === user,
    published: false,
    public: false,
    readers: [],
    blocked: [],
    hidden: [],
    wishes: [],
    staff: [],
    gifts: [],
  };
  const writes: DbStatement[] = [];
  if (input.photo) c.cover = store(c, input.photo, writes);
  if (input.partner)
    writes.push(notify(c, input.partner, "Review your wedding draft."));
  if (owner !== user)
    writes.push(notify(c, owner, "A celebration draft awaits your approval."));
  await executeBatch([
    {
      sql: "INSERT INTO celebration_cards(id,owner,state) VALUES(?,?,?)",
      args: [c.id, owner, JSON.stringify(c)],
    },
    ...writes,
  ]);
  return { id: c.id, mine: owner === user };
}
export async function list(user: string) {
  // Party guests and door staff never get card content through discovery.
  const rows = await db.execute({
    sql: `SELECT id,json_extract(state,'$.name') name,json_extract(state,'$.template') template,(owner=? OR json_extract(state,'$.partner')=?) mine,
 json_extract(state,'$.claimed') claimed FROM celebration_cards
 WHERE owner=? OR json_extract(state,'$.partner')=? OR (json_extract(state,'$.published')=1 AND json_extract(state,'$.archived') IS NOT 1
 AND (json_extract(state,'$.public')=1 OR EXISTS(SELECT 1 FROM json_each(state,'$.readers') WHERE value=?))
 AND NOT EXISTS(SELECT 1 FROM json_each(state,'$.blocked') WHERE value=?))
 ORDER BY rowid DESC`,
    args: [user, user, user, user, user, user],
  });
  const doors = user
    ? (
        await db.execute({
          sql: `SELECT id FROM celebration_cards WHERE json_extract(state,'$.party.cancelled')=0 AND json_extract(state,'$.archived') IS NOT 1 AND EXISTS(SELECT 1 FROM json_each(state,'$.staff') WHERE value=?)`,
          args: [user],
        })
      ).rows
    : [];
  const organizing = user
    ? (
        await db.execute({
          sql: `SELECT id FROM celebration_cards WHERE json_extract(state,'$.party.cancelled')=0 AND json_extract(state,'$.archived') IS NOT 1 AND EXISTS(SELECT 1 FROM json_each(state,'$.organizers') WHERE value=?)`,
          args: [user],
        })
      ).rows
    : [];
  return { cards: rows.rows, doors, organizing, account: user };
}
export function visible(c: Card, user: string) {
  return c.wishes.filter(
    (w) => !c.hidden.some((h) => h.viewer === user && h.author === w.author),
  );
}
export async function edit(
  c: Card,
  user: string,
  b: z.infer<typeof edits>,
  writes: DbStatement[],
) {
  check(user && !c.archived);
  const mine = isHost(c, user);
  if (b.action === "claim") {
    check(mine && !c.claimed);
    if (!c.approvals.includes(user)) c.approvals.push(user);
    c.claimed = hosts(c).every((id) => c.approvals.includes(id));
    return;
  }
  check(c.claimed);
  if (b.action === "publish") {
    check(mine);
    for (const id of hosts(c)) await adultHost(id);
    c.published = true;
    return;
  }
  if (b.action === "settings") {
    check(mine);
    c.public = b.public;
    c.closed = b.closed;
    check(!b.age || c.template === "birthday");
    c.age = b.age;
    return;
  }
  if (b.action === "archive") {
    check(mine);
    c.archived = true;
    c.public = false;
    c.closed = true;
    if (c.party)
      for (const g of c.party.guests)
        if (g.approved && !g.revoked)
          writes.push(notify(c, g.phone, "Party access has ended."));
    return;
  }
  if (b.action === "remove" && b.item === "cover") {
    check(mine);
    if (c.cover)
      writes.push({
        sql: "DELETE FROM celebration_photos WHERE id=?",
        args: [c.cover],
      });
    delete c.cover;
    return;
  }
  check(c.published);
  if (b.action === "reader") {
    check(mine && !c.blocked.includes(b.account));
    await account(b.account);
    c.readers = c.readers.filter((id) => id !== b.account);
    if (b.allow) c.readers.push(b.account);
    writes.push(
      notify(
        c,
        b.account,
        b.allow
          ? "You’re invited to sign a celebration card."
          : "Card access changed.",
      ),
    );
    return;
  }
  if (b.action === "wish") {
    check(
      !c.closed &&
        (b.text || b.photo) &&
        (!b.parent || visible(c, user).some((w) => w.id === b.parent)),
    );
    c.wishes.push({
      id: newId("wish"),
      author: user,
      name: await account(user),
      text: b.text,
      parent: b.parent,
      photo: b.photo ? store(c, b.photo, writes) : undefined,
    });
    return;
  }
  const wish = c.wishes.find((w) => w.id === b.item);
  const author = b.item === "card" ? c.owner : wish?.author;
  check(author);
  if (b.action === "report") {
    writes.push(
      notify(c, "moderation", JSON.stringify({ item: b.item, reporter: user })),
    );
    return;
  }
  if (b.action === "block") {
    check(user !== author && !(mine && isHost(c, author)));
    if (mine) {
      c.blocked.push(author);
      c.readers = c.readers.filter((id) => id !== author);
    }
    if (author === c.owner) c.blocked.push(user);
    c.hidden.push({ viewer: user, author });
    return;
  }
  check(wish && (mine || user === author));
  if (wish.photo)
    writes.push({
      sql: "DELETE FROM celebration_photos WHERE id=?",
      args: [wish.photo],
    });
  c.wishes = c.wishes.filter((w) => w !== wish);
}
