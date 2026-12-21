import {
  CLARION_CELEBRATE_REACTION, CLARION_CORE_REACTIONS, CLARION_DEFAULT_MILESTONES, clarionCategoryReactions, clarionMilestoneCards,
  type ClarionGoalUnit, type ClarionMilestones, type ClarionReactionCount, type ClarionUpdateMediaView, type ClarionUpdateView,
} from "@peebee/shared";

/**
 * Practice updates for Clarion calls: each call type gets a timeline that fits it. Campaigns and projects get
 * milestone cards, photo and video updates and a gallery; petitions, groups and circles get milestone cards,
 * announcements and meeting notes. Reactions are seeded and then change only on this device.
 */

export type PracticeCall = {
  id: string; kind: "campaigns" | "projects" | "petitions" | "groups" | "dsla"; title: string; tag?: string; update: string;
  image?: string; updateImage?: string; raised?: number; goal?: number; target?: number; supporters?: number;
};

const DAY = 86_400_000;
/** Dates count back from today so the timeline always looks recent. */
const daysAgo = (n: number, hour = 10) => {
  const d = new Date(Date.now() - n * DAY);
  d.setUTCHours(hour - 3, 0, 0, 0);
  return d.toISOString().slice(0, 19).replace("T", " ");
};

function seed(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296;
}

function seededReactions(key: string, pool: readonly string[], n: number, top: number): { reactions: ClarionReactionCount[]; mine: string[] } {
  const rnd = seed(key);
  const picked = [...new Set(pool)].sort(() => rnd() - 0.5).slice(0, n);
  const reactions = picked.map((emoji, i) => ({ emoji, count: Math.max(2, Math.round(top * (1 - i * 0.32) * (0.7 + rnd() * 0.5))) })).sort((a, b) => b.count - a.count);
  const mine = rnd() > 0.45 && reactions[1] ? [reactions[1].emoji] : [];
  return { reactions: reactions.map(r => (mine.includes(r.emoji) ? { ...r, count: r.count } : r)), mine };
}

const GALLERY_IMAGES = ["/clarion/update-nets.webp", "/clarion/update-cleanup.webp", "/clarion/lakeshore-cleanup.webp", "/clarion/update-runners.webp", "/clarion/nets.webp", "/clarion/update-garden.webp", "/clarion/update-borehole.webp", "/clarion/update-school-kits.webp"];
const CAPTIONS = [
  "Everything packed and ready before the day began.",
  "Volunteers at work. Thank you to everyone who came.",
  "Before and after: the difference your support makes.",
  "The team at the end of a long, good day.",
  "Supplies bought with your donations, ready to go.",
  "A quick thank-you from all of us.",
];

function unitFor(call: PracticeCall): ClarionGoalUnit {
  if (call.kind === "petitions") return { kind: "count", noun: "Signatures", verb: "Reached" };
  if (call.kind === "groups" || call.kind === "dsla") return { kind: "count", noun: "Members", verb: "Joined" };
  return { kind: "money" };
}

function milestoneUpdates(call: PracticeCall, pool: readonly string[]): ClarionUpdateView[] {
  const unit = unitFor(call);
  const goal = unit.kind === "money" ? call.goal ?? 0 : call.target ?? Math.max(20, Math.ceil(((call.supporters ?? 0) * 1.6) / 10) * 10);
  const progress = unit.kind === "money" ? call.raised ?? 0 : call.supporters ?? 0;
  const reached = clarionMilestoneCards(CLARION_DEFAULT_MILESTONES, progress, goal, unit).filter(m => m.reached);
  const latest = reached[reached.length - 1];
  if (!latest) return [];
  const rx = seededReactions(call.id + "ms", [CLARION_CELEBRATE_REACTION, "❤️", "👍", ...pool], 3, 30);
  // The celebration emoji always leads a milestone.
  const reactions = rx.reactions.some(r => r.emoji === CLARION_CELEBRATE_REACTION) ? rx.reactions : [{ emoji: CLARION_CELEBRATE_REACTION, count: 31 }, ...rx.reactions.slice(0, 2)];
  return [{
    id: call.id + "-ms-" + latest.key, kind: "milestone", title: null, body: null, mediaUrl: null, mediaType: null, mediaDurationSec: null,
    milestoneLabel: latest.label, milestoneDetail: latest.detail, milestonePercent: latest.percent, createdAt: daysAgo(2, 16),
    media: [], reactions: reactions.sort((a, b) => b.count - a.count), mine: rx.mine,
  }];
}

function base(id: string, kind: ClarionUpdateView["kind"], createdAt: string, extra: Partial<ClarionUpdateView>, pool: readonly string[], top = 20): ClarionUpdateView {
  const rx = seededReactions(id, pool, 3, top);
  return { id, kind, title: null, body: null, mediaUrl: null, mediaType: null, mediaDurationSec: null, milestoneLabel: null, milestoneDetail: null, milestonePercent: null, createdAt, media: [], ...rx, ...extra };
}

export function practiceUpdatesFor(call: PracticeCall): { updates: ClarionUpdateView[]; reactions: string[] } {
  const category = clarionCategoryReactions(call.tag, call.title);
  const pool = [...CLARION_CORE_REACTIONS, ...category];
  const reactions = [...CLARION_CORE_REACTIONS, ...category, CLARION_CELEBRATE_REACTION];
  const updates: ClarionUpdateView[] = [...milestoneUpdates(call, pool)];
  if (call.id === "cleanup" || call.id === "outreach") {
    const isCleanup = call.id === "cleanup";
    const media: ClarionUpdateMediaView[] = [call.image, call.updateImage].filter((url): url is string => !!url).map((url, i) => ({
      id: `${call.id}-photo-${i}`, position: i, mediaType: "image", url, thumbnailUrl: url, durationSec: null,
      caption: isCleanup ? ["The Kigungu shoreline and our Saturday crew.", "Sacks waiting for pickup after the first sweep."][i] : ["The team prepares books and supplies.", "The first 24 kits are ready for the next count."][i],
      ...seededReactions(call.id + "-photo-" + i, pool, 3, 12),
    }));
    updates.push(
      base(call.id + "-latest", "media", daysAgo(1), { title: isCleanup ? "14 sacks ready for collection" : "24 kits packed and counted", body: call.update, mediaUrl: call.updateImage ?? call.image ?? null, mediaType: "image" }, pool, 18),
      base(call.id + "-gallery", "gallery", daysAgo(3), { title: isCleanup ? "From the shoreline" : "Packing day in pictures", body: "Photos illustrate this fictional Practice listing.", media }, pool, 19),
      base(call.id + "-plan", "announcement", daysAgo(5), { title: isCleanup ? "How to join the next cleanup" : "What goes into each kit", body: isCleanup ? "Closed shoes, two hours, and no wading. Gloves and drinking water are provided." : "Four exercise books, two pencils, an eraser and a bag. The adult coordinator will verify the final handover count." }, pool, 11),
    );
  } else if (call.kind === "campaigns" || call.kind === "projects") {
    const images = [GALLERY_IMAGES[0], call.image, call.updateImage, ...GALLERY_IMAGES.slice(1)].filter((x, i, all): x is string => !!x && all.indexOf(x) === i).slice(0, 6);
    const media: ClarionUpdateMediaView[] = images.map((url, i) => {
      const video = i === 1 || i === 3;
      const rx = seededReactions(call.id + "m" + i, pool, video ? 4 : 3, 14);
      return { id: call.id + "-g" + i, position: i, mediaType: video ? "video" : "image", url, thumbnailUrl: url, caption: CAPTIONS[i] ?? null, durationSec: video ? 42 - i * 6 : null, ...rx };
    });
    updates.push(
      base(call.id + "-latest", "media", daysAgo(1), { title: "Latest from the team", body: call.update, mediaUrl: call.updateImage ?? call.image ?? null, mediaType: "image" }, pool, 16),
      base(call.id + "-gallery", "gallery", daysAgo(4), { title: call.kind === "projects" ? "Progress in pictures" : "The day in pictures", body: "Photos and clips from the team on the ground.", media }, pool, 26),
      base(call.id + "-video", "media", daysAgo(7), { title: "A walk around the site", body: "Where the work happens, and what comes next.", mediaUrl: images[2] ?? call.image ?? null, mediaType: "video", mediaDurationSec: 42 }, pool, 18),
    );
  } else {
    updates.push(
      base(call.id + "-ann", "announcement", daysAgo(1), { title: call.kind === "petitions" ? "Where the signatures go" : "This week", body: call.update }, pool, 21),
      base(call.id + "-meet", "meeting", daysAgo(6), {
        title: call.kind === "petitions" ? "Council meeting next month" : call.kind === "dsla" ? "Monthly meeting notes" : "Notes from our last meeting",
        body: call.kind === "petitions" ? "The committee will review the petition. Signers are welcome to attend." : call.kind === "dsla" ? "Shares were bought, one loan was repaid, and the next meeting is on Saturday." : "We agreed the plan for the month. Everyone is welcome to join in.",
      }, pool, 8),
    );
  }
  return { updates, reactions };
}

/** Milestones for a new practice call, by type. */
export function practiceMilestoneUnit(kind: PracticeCall["kind"]): ClarionGoalUnit {
  return unitFor({ id: "", kind, title: "", update: "" });
}

export const PRACTICE_DEFAULT_MILESTONES: ClarionMilestones = { mode: "both", percents: [25, 50, 100], amounts: [500_000, 1_000_000] };
