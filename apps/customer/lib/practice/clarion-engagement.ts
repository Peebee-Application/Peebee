import type { ClarionComment, ClarionCommentPolicy, ClarionEngagement } from "@peebee/shared";

/**
 * Practice copy of the Clarion engagement API (/v1/clarion/engagement/...): likes, shares, comments and
 * who can comment, all kept in memory for the practice session. Practice screens tell it when the persona
 * takes a call's action (donates, signs, joins, buys shares) and which comment rule a new call was given,
 * so the drawer locks and unlocks exactly as it does live.
 */

type Entry = { likes: number; liked: boolean; shares: number; policy: ClarionCommentPolicy; supporter: boolean; comments: ClarionComment[] };

const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
const keyOf = (type: string, id: string) => `${type}:${id}`;

/** Demo calls that start as supporters-only, so practice shows the locked composer too. */
const SUPPORTERS_ONLY = new Set(["campaign:nets", "project:outreach", "petition:library", "group:makers"]);
const BADGE: Record<string, string> = { campaign: "Donated", cause: "Donated", project: "Contributor", petition: "Signed", group: "Member", circle: "Member" };

const DEMO: Array<[string, boolean, number, string]> = [
  ["Amina Nakato", true, 2 / 24, "Count me in. Bringing gloves and two friends!"],
  ["Brian Kato", true, 1, "Thank you for organising this. See you there."],
  ["Sarah Namuli", false, 2, "Can we join with the kids?"],
  ["David Okello", true, 3, "Happy to help our neighbourhood."],
  ["Grace Atim", false, 4, "Great idea. Sharing with my church group."],
  ["Peter Ssali", true, 6, "Proud to be part of this."],
];

const LISTING_COMMENTS: Record<string, typeof DEMO> = {
  // Private circles: member chatter only, never campaign copy.
  "circle:katabi": [
    ["Grace Atim", true, 0.2, "I will pay my 3 shares today on Mobile Money."],
    ["Daniel Ssemwogerere", true, 1, "Treasurer here. Cash from Saturday is recorded."],
    ["Joseph Mugisha", true, 2, "Thank you all for approving my loan. Repaying next month."],
  ],
  "circle:kitoro": [
    ["Betty Nalwoga", true, 0.5, "Monday meeting starts at 9. Please come on time."],
    ["Dorothy Nankya", true, 3, "Stall rent is due soon, remember to save early this week."],
  ],
  "circle:nakawa": [
    ["Betty Nalwoga", true, 0.4, "Welcome to everyone who joined this week."],
  ],
  "campaign:cleanup": [
    ["Amina Nakato", true, 0.25, "I can bring extra sacks. Do we meet at the landing site?"],
    ["Brian Kato", false, 0.5, "I can cover the lower footpath for the first hour."],
    ["Grace Atim", false, 1, "Yes, meet the team at the landing site. Closed shoes, please. We’ll have gloves."],
  ],
  "project:outreach": [
    ["Maria Nakitende", false, 0.25, "We packed 24 kits. We’ll check the remaining stock before announcing handover."],
    ["Joseph Mugisha", true, 0.6, "Thanks for spelling out the list. I’m helping with the exercise books."],
    ["Dorothy Nankya", true, 1, "Can I help count bags at the staffed packing table on Saturday?"],
  ],
};

function seed(type: string, id: string): Entry {
  let hash = 0;
  for (const ch of keyOf(type, id)) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const created = id.startsWith("demo-created") || id.startsWith("practice") || /^[0-9a-f-]{36}$/.test(id) || type === "cause";
  const at = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();
  const short = (name: string) => { const [first, last] = name.split(" "); return last ? `${first} ${last[0]}.` : first; };
  return {
    likes: created ? 0 : 40 + (hash % 120),
    liked: false,
    // Private circles are never shared publicly, so they start at zero.
    shares: created || type === "circle" ? 0 : 6 + (hash % 40),
    policy: SUPPORTERS_ONLY.has(keyOf(type, id)) ? "supporters_only" : "public",
    supporter: false,
    comments: created ? [] : (LISTING_COMMENTS[keyOf(type, id)] ?? DEMO).map(([name, took, days, body], i) => ({
      id: `demo-${id}-${i}`, authorName: short(name), body, badge: took ? BADGE[type] ?? "Supporter" : null, creator: false, createdAt: at(days), mine: false,
    })),
  };
}

function entry(type: string, id: string): Entry {
  const key = keyOf(type, id);
  let found = entries.get(key);
  if (!found) { found = seed(type, id); entries.set(key, found); }
  return found;
}

const notify = () => { for (const listener of listeners) listener(); };

/** The persona took the call's action (or, for a circle, holds shares). */
export function setPracticeClarionSupporter(type: string, id: string, supporter = true) {
  const e = entry(type, id);
  if (e.supporter === supporter) return;
  e.supporter = supporter;
  notify();
}

/** A call the persona created gets the comment rule they picked; they can always comment on it. */
export function setPracticeClarionPolicy(type: string, id: string, policy: ClarionCommentPolicy | undefined, owner = true) {
  if (!policy) return;
  const e = entry(type, id);
  e.policy = policy;
  if (owner) ownCalls.add(keyOf(type, id));
  notify();
}

export function practiceClarionPolicy(type: string, id: string): ClarionCommentPolicy {
  return entry(type, id).policy;
}

/** Screens re-read their engagement when practice state changes (an action taken elsewhere on the page). */
export function subscribePracticeClarion(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

const ownCalls = new Set<string>();

function view(type: string, id: string): ClarionEngagement {
  const e = entry(type, id);
  const owner = ownCalls.has(keyOf(type, id));
  return {
    likes: e.likes, comments: e.comments.length, shares: e.shares, liked: e.liked, supporter: e.supporter,
    canComment: e.policy === "public" || e.supporter || owner, signedIn: true, commentPolicy: e.policy, available: true,
  };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export function createClarionEngagementSimulation() {
  return (url: URL, method: string, body: Record<string, unknown>): Response | null => {
    const match = /^\/v1\/clarion\/engagement\/([^/]+)\/([^/]+)(?:\/(like|share|comments))?$/.exec(url.pathname);
    if (!match) return null;
    const type = decodeURIComponent(match[1]);
    const id = decodeURIComponent(match[2]);
    const e = entry(type, id);
    switch (match[3]) {
      case undefined:
        return json({ engagement: view(type, id) });
      case "like":
        e.liked = !e.liked;
        e.likes = Math.max(0, e.likes + (e.liked ? 1 : -1));
        return json({ liked: e.liked, likes: e.likes });
      case "share":
        e.shares += 1;
        return json({ shares: e.shares });
      case "comments": {
        if (method === "GET") return json({ comments: e.comments, commentPolicy: e.policy });
        const text = String(body.body ?? "").trim();
        if (!text) return json({ error: "invalid_body", message: "Write a comment." }, 400);
        if (!view(type, id).canComment) return json({ error: "comments_supporters_only", message: "Only supporters can comment on this call.", commentPolicy: e.policy }, 403);
        const user = (() => { try { return JSON.parse(window.localStorage.getItem("peebee_customer_user") ?? "null") as { name?: string } | null; } catch { return null; } })();
        const [first = "You", last] = String(user?.name ?? "You").trim().split(/\s+/);
        const comment: ClarionComment = {
          id: `mine-${Date.now()}`, authorName: last ? `${first} ${last[0]}.` : first, body: text.slice(0, 1000),
          badge: e.supporter ? BADGE[type] ?? "Supporter" : null, creator: ownCalls.has(keyOf(type, id)), createdAt: new Date().toISOString(), mine: true,
        };
        e.comments = [comment, ...e.comments];
        return json({ comment, comments: e.comments.length }, 201);
      }
    }
    return null;
  };
}
