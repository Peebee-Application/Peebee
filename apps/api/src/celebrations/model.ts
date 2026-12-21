import {
  db,
  executeBatch,
  requireChangedRow,
  type DbStatement,
} from "../db/client.js";
import { ChannelsError } from "../channels/common.js";
import { eatInstant } from "../lib/validation.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { getChannelsConfig } from "../channels/settings.js";
import { hasTable } from "../lib/schema.js";

export type Invite = {
  id: string;
  name: string;
  phone: string;
  version: number;
  rsvp: "waiting" | "yes" | "no";
  checked?: number;
  revoked?: boolean;
  requestedBy?: string;
  approved: boolean;
};
export type Pledge = {
  id: string;
  donor: string;
  amount: number;
  remind: boolean;
  notified?: boolean;
  cancelled?: boolean;
};
export type Proposal = {
  id: string;
  payee: string;
  label: string;
  end: number;
  target?: number;
  approved: string[];
};
export type Gift = {
  pledge?: string;
  request: string;
  id: string;
  donor: string;
  amount: number;
  recipient: string;
  started: number;
  status: "pending" | "confirmed" | "refunded" | "failed";
};
export type Card = {
  template: "birthday" | "wedding";
  partner?: string;
  approvals: string[];
  proposal?: Proposal;
  pledges: Pledge[];
  organizers: string[];
  id: string;
  owner: string;
  name: string;
  creator: string;
  day: string;
  message: string;
  claimed: boolean;
  published: boolean;
  public: boolean;
  age?: number;
  closed?: boolean;
  archived?: boolean;
  cover?: string;
  readers: string[];
  blocked: string[];
  hidden: { viewer: string; author: string }[];
  wishes: {
    id: string;
    author: string;
    name: string;
    text: string;
    photo?: string;
    parent?: string;
  }[];
  target?: number;
  sameDay?: boolean;
  destination?: string;
  gifts: Gift[];
  staff: string[];
  party?: { venue: string; time: string; cancelled: boolean; guests: Invite[] };
};
export function check(
  ok: unknown,
  message = "This invitation or card is unavailable.",
): asserts ok {
  if (!ok) throw new ChannelsError("unavailable", message, 403);
}
export async function pilot() {
  const cfg = await getChannelsConfig();
  return cfg.enabled &&
    cfg.celebrations.enabled &&
    (await getPlatformEnvironment()) === "sandbox" &&
    (await hasTable("celebration_cards"))
    ? cfg
    : null;
}
export function cutoff(day: string, sameDay = false) {
  return eatInstant(day, "00:00")! + (sameDay ? 1 : 2) * 86400000;
}
export async function read(id: string) {
  const row = (
    await db.execute({
      sql: "SELECT version,state FROM celebration_cards WHERE id=?",
      args: [id],
    })
  ).rows[0];
  check(row);
  return {
    card: JSON.parse(String(row.state)) as Card,
    version: Number(row.version),
  };
}
export function notify(
  card: Card,
  recipient: string,
  message: string,
): DbStatement {
  return {
    sql: "INSERT INTO celebration_outbox(card,recipient,message) VALUES(?,?,?)",
    args: [card.id, recipient, message],
  };
}
export function hosts(c: Card) {
  return c.partner ? [c.owner, c.partner] : [c.owner];
}
export function isHost(c: Card, user: string) {
  return hosts(c).includes(user);
}
export function canRead(c: Card, user: string) {
  return (
    isHost(c, user) ||
    (c.published &&
      !c.archived &&
      !c.blocked.includes(user) &&
      (c.public || c.readers.includes(user)))
  );
}
// Re-run authorization and the transition on the winning version, never overwrite it.
export async function change<T>(
  id: string,
  apply: (card: Card, writes: DbStatement[]) => Promise<T>,
) {
  for (let i = 0; i < 4; i++) {
    const { card, version } = await read(id);
    const writes: DbStatement[] = [];
    const result = await apply(card, writes);
    const update = {
      sql: "UPDATE celebration_cards SET state=?,version=version+1 WHERE id=? AND version=?",
      args: [JSON.stringify(card), id, version],
    };
    try {
      if (writes.length)
        await executeBatch([update, requireChangedRow, ...writes]);
      else if (!(await db.execute(update)).rowsAffected) continue;
      return result;
    } catch (error) {
      if ((await read(id)).version === version) throw error;
    }
  }
  throw new ChannelsError("busy", "Please refresh and try again.", 409);
}
