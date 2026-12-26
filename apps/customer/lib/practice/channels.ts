import { CLARION_CELEBRATE_REACTION, CLARION_DEFAULT_MILESTONES, clarionMilestoneCards, clarionReactionsFor, filterEnabledPracticeDiscovery, practiceSpotlightPosts, type CauseView, type ChannelView, type ClarionReactionCount, type ClarionUpdateView, type CommentView, type LiveHostView, type PostView } from "@peebee/shared";
import config from "./channels.fixture.json";
import { setPracticeClarionPolicy, setPracticeClarionSupporter } from "./clarion-engagement";
import { practiceAttachedItems, practiceRules, resolvePracticeAttachments, searchPracticeAttachables } from "./attachables";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const now = () => new Date().toISOString();
const id = (kind: string) => `practice-${kind}-${crypto.randomUUID()}`;

export function sampleCause(): CauseView {
  return { id: "practice-cause", slug: "practice-library", title: "Entebbe community library", story: "A fictional cause for exploring contributions and updates.", coverUrl: "/home-screensaver/learn.webp", beneficiary: "Sample community library", goalUgx: 1000000, raisedUgx: 350000, percent: 35, donorCount: 7, endsAt: new Date(Date.now() + 14 * 86400000).toISOString(), daysLeft: 14, status: "live", fundingMode: "keep", publishedAt: now(), channel: { handle: "amina-practice", displayName: "Amina's Entebbe", avatarUrl: null, verified: true }, updates: [], donors: [], releasedUgx: 0, refundedUgx: 0, releasableUgx: 350000 };
}

/** Domain state for the existing studio, feed, video and contribution screens. */
export function createChannelsSimulation() {
  let channel: ChannelView = { id: "practice-channel", handle: "amina-practice", displayName: "Amina's Entebbe", bio: "Community stories from our fictional practice channel.", avatarUrl: null, bannerUrl: null, category: "Community", links: [], verified: true, status: "active", followerCount: 1200, postCount: 1, createdAt: now(), isOwner: true, isFollowing: false };
  const feed = practiceSpotlightPosts("/v1/spotlight/feed", "GET", new URLSearchParams()) as { posts: PostView[] };
  const publisher = () => ({ type: "channel" as const, id: channel.id, name: channel.displayName, handle: channel.handle, avatarUrl: channel.avatarUrl, verified: true, href: `/c/${channel.handle}` });
  let posts: PostView[] = [{ ...structuredClone(feed.posts[0]), id: "practice-own-post", publisher: publisher(), isMine: true, caption: "Welcome to our sample community channel." }];
  const comments = new Map<string, CommentView[]>();
  let causes: CauseView[] = [sampleCause()];
  const simulatedDonations = new Map<string, { code: string; amountUgx: number; status: "successful"; redirectUrl: null; causeTitle: string; causeSlug: string; tipUgx: number; createdAt: string }>();
  // Clarion updates on practice causes: posted updates, and every reaction keyed by "type:id".
  const clarionPosted = new Map<string, ClarionUpdateView[]>();
  const clarionReactions = new Map<string, { reactions: ClarionReactionCount[]; mine: string[] }>();
  const withReactions = (type: "update" | "media", u: { id: string }) => clarionReactions.get(type + ":" + u.id) ?? { reactions: [], mine: [] };
  let live: LiveHostView | null = null;
  let liveComments: Array<{ id: number; body: string; author: string; createdAt: string; pinned: boolean; mine: boolean }> = [];
  let tiers = [{ id: "practice-tier", channelId: channel.id, name: "Community supporter", description: "A sample membership", priceUgx: 5000, periodDays: 30, perks: ["Sample member posts"], active: true, members: 12 }];
  let accounts = [{ id: "practice-payout", network: "MTN", msisdn: "256700000000", maskedMsisdn: "25670••••000", accountName: "Amina (practice)", status: "verified", usableAt: now(), createdAt: now() }];
  // Two sample programmes already scheduled, so the Studio shows its upcoming-broadcasts badge.
  const airings: Array<Record<string, unknown>> = [1, 3].map((days, index) => ({ id: "practice-airing-" + (index + 1), postId: "practice-airing-post-" + (index + 1), kind: index ? "premiere" : "broadcast", status: "scheduled", title: index ? "Sample premiere" : "Sample programme", startsAt: new Date(Date.now() + days * 86400000).toISOString(), endsAt: new Date(Date.now() + days * 86400000 + 1800000).toISOString(), durationSeconds: 1800, items: 1, loops: 1, reminders: 0, remindMe: false, peakViewers: 0 }));
  const asset = { id: "practice-video", provider: "mock", source: "platform", title: "Sample video", status: "ready", durationSeconds: 15, width: 640, height: 480, posterUrl: "/home-screensaver/learn.webp", visibility: "public", error: null, createdAt: now() };
  const earnings = { availableUgx: 185000, lifetimeUgx: 420000, members: 12, last30Days: [{ kind: "membership", netUgx: 60000, count: 12 }], recent: [{ id: "practice-earning", kind: "membership", grossUgx: 60000, feeUgx: 3000, netUgx: 57000, note: "Sample community supporters", createdAt: now() }] };
  const kyc = { status: "approved", required: false, fullName: "Amina (practice)", idType: "national_id", idNumberMasked: "••••0000", dateOfBirth: "1990-01-01", submittedAt: now(), reviewedAt: now(), expiresAt: null, reason: null, rejectionReason: null };
  // Attach to stream: a live stream and a video in the feed with items attached, and the creator's own picks.
  const rules = practiceRules((config as { attachments?: Parameters<typeof practiceRules>[0] }).attachments);
  const clip = (name: string) => feed.posts.find((p) => p.type === "video" && p.media.coverUrl === `/demo-video/${name}.jpg`) ?? feed.posts[0]!;
  const liveDemo: PostView = { ...structuredClone(clip("market")), id: "practice-live-market", caption: "Live from Kitoro market: cooking Sunday pilau with the freshest greens.", liveStatus: "live", publishedAt: now(),
    attachments: practiceAttachedItems([["dish", "demo-food-lakeview-item-1"], ["campaign", "cleanup"]], rules) };
  const videoDemo: PostView = { ...structuredClone(clip("earbuds")), id: "practice-video-earbuds-shop", caption: "Budget earbuds that actually sound good. Links below.",
    attachments: practiceAttachedItems([["product", "pe_ph_1"], ["petition", "streetlights"]], rules) };
  const streamPosts = [liveDemo, videoDemo];
  let hostAttachments: NonNullable<PostView["attachments"]> = [];
  const attach = (input: unknown) => {
    const result = resolvePracticeAttachments(input, rules);
    if ("error" in result) return { error: json(result, result.error === "private_circles_off" ? 403 : 422) };
    return { items: result.items };
  };
  return (url: URL, method: string, body: Record<string, unknown>): Response | null => {
    const path = url.pathname;
    if (path === "/v1/channels/config") return json(config);
    if (path === "/v1/public/clarion/practice-discovery") {
      const mod = url.searchParams.get("module") as "celebrations" | "campaigns" | "projects" | "petitions" | "groups" | "circles" | null;
      return json({
        enabled: true,
        isDemo: true,
        classification: "practice_example",
        examples: filterEnabledPracticeDiscovery({ enabled: true, disabledIds: [] }, mod ?? undefined),
      });
    }
    if (path === "/v1/creator/attachables") return json(searchPracticeAttachables(rules, url.searchParams.get("q") ?? "", url.searchParams.get("category")));
    const attachMatch = /^\/v1\/(posts|live)\/([^/]+)\/attachments$/.exec(path);
    if (attachMatch && method === "PUT") {
      const saved = attach(body.items);
      if (saved.error) return saved.error;
      if (attachMatch[1] === "live") hostAttachments = saved.items!;
      else { const own = posts.find((entry) => entry.id === attachMatch[2]); if (own) own.attachments = saved.items; }
      return json({ attachments: saved.items });
    }
    if (method === "GET" && path === "/v1/spotlight/feed" && url.searchParams.get("filter") !== "following") {
      const sample = practiceSpotlightPosts(path, method, url.searchParams) as { posts: PostView[]; nextCursor: null };
      return json({ ...sample, posts: [...streamPosts, ...sample.posts] });
    }
    const demoMatch = /^\/v1\/(?:posts|live)\/(practice-live-market|practice-video-earbuds-shop)(?:\/(state|playback|like|view|vote|comments|report))?$/.exec(path);
    if (demoMatch) {
      const demo = streamPosts.find((entry) => entry.id === demoMatch[1])!;
      if (demoMatch[2] === "state") return json({ status: "live", viewers: 86, peakViewers: 112, comments: [], pinned: null, cursor: 0, serverNow: now(), title: demo.caption, playback: { mp4Url: "/demo-video/market.mp4" }, attachments: demo.attachments });
      if (demoMatch[2] === "playback") { const name = demo.media.videoAssetId?.replace("practice-video-", "") ?? "market"; return json({ playback: { mp4Url: `/demo-video/${name}.mp4`, posterUrl: `/demo-video/${name}.jpg` }, access: "free", preview: false }); }
      if (demoMatch[2] === "like") { demo.liked = !demo.liked; return json({ liked: demo.liked, likeCount: demo.counts.likes + Number(demo.liked) }); }
      if (demoMatch[2] === "comments") return json(method === "POST" ? { id: id("comment"), held: false } : { comments: [], nextCursor: null });
      if (demoMatch[2]) return json({ ok: true, counted: false });
      return json({ post: demo });
    }
    if (path === "/v1/channels/handle-available") return json({ available: true, reason: null });
    if (path === "/v1/channels/me" || path === "/v1/channels") {
      if (method === "PATCH" || method === "POST") channel = { ...channel, ...body } as ChannelView;
      return json(path.endsWith("/me") ? { config, channel, identities: [publisher()] } : { channel });
    }
    if (path === `/v1/public/channels/${channel.handle}`) return json({ channel, tiers, causes, membership: null });
    if (path === `/v1/public/channels/${channel.handle}/posts`) return json({ posts, nextCursor: null });
    if (path === "/v1/posts/mine") return json({ posts: url.searchParams.get("status") ? posts.filter((post) => post.status === url.searchParams.get("status")) : posts });
    if (path === "/v1/posts" && method === "POST") {
      const post = { ...structuredClone(feed.posts[0]), id: id("post"), publisher: publisher(), isMine: true, caption: String(body.caption ?? ""), type: body.type ?? "text", status: body.publish ? "published" : "draft", media: { images: body.images ?? [], audioUrl: body.audioPath ?? null, liveUrl: null, videoAssetId: body.videoAssetId ?? null, coverUrl: body.coverPath ?? null, durationSeconds: null }, poll: body.poll ?? null, access: body.access ?? "free", scheduledAt: body.scheduledAt ?? null, createdAt: now(), publishedAt: body.publish ? now() : null } as PostView;
      posts = [post, ...posts]; channel.postCount = posts.length; return json({ post });
    }
    const postMatch = /^\/v1\/posts\/([^/]+)(?:\/(publish|comments|report|like|view|vote|playback))?$/.exec(path);
    if (postMatch) {
      const post = posts.find((entry) => entry.id === postMatch[1]);
      if (postMatch[2] === "comments") {
        const list = comments.get(postMatch[1]) ?? [];
        if (method === "POST") { const comment = { id: id("comment"), body: String(body.body ?? ""), author: "Amina", createdAt: now(), mine: true, canDelete: true }; comments.set(postMatch[1], [...list, comment]); return json({ id: comment.id, held: false }); }
        return json({ comments: list, nextCursor: null });
      }
      if (post) {
        if (method === "DELETE") { posts = posts.filter((entry) => entry.id !== post.id); return json({ ok: true }); }
        if (method === "PATCH") Object.assign(post, body);
        if (postMatch[2] === "publish") { post.status = body.scheduledAt ? "scheduled" : "published"; post.scheduledAt = body.scheduledAt as string ?? null; post.publishedAt = now(); }
        if (postMatch[2] === "like") { post.liked = !post.liked; return json({ liked: post.liked, likeCount: post.counts.likes + Number(post.liked) }); }
        if (postMatch[2] === "playback") return json({ playback: { mp4Url: "/demo-video/market.mp4", posterUrl: "/home-screensaver/learn.webp" }, access: "free", preview: false });
        return json({ post, ok: true, counted: false });
      }
      if (["report", "view", "vote"].includes(postMatch[2] ?? "")) return json({ ok: true, counted: false });
    }
    if (path.startsWith("/v1/comments/")) return json({ ok: true });
    if (path === "/v1/creator/earnings") return json(earnings);
    if (path === "/v1/creator/rewards") return json({ enabled: true, points: 1200, lifetimePoints: 5000, estimatedValueUgx: 6000, currentRateUgxPer1000: 5000, rateBasis: "Current practice rate", minCashoutPoints: 1000, nextCashoutAt: null, history: [] });
    if (path === "/v1/creator/kyc") return json(kyc);
    if (path.startsWith("/v1/creator/payout-accounts")) {
      if (method === "POST") accounts.push({ ...accounts[0], ...body, id: id("payout") });
      if (method === "DELETE") accounts = accounts.filter((account) => !path.endsWith(account.id));
      return json({ accounts, account: accounts.at(-1) });
    }
    if (path === "/v1/creator/withdrawals") return json(method === "GET" ? { availableUgx: 40000, lifetimeUgx: 65000, kyc, accounts, canMoveToWallet: true, recent: [], limits: { minUgx: 1000, maxUgx: 40000, dailyCapUgx: 100000, monthlyCapUgx: 500000, withdrawnTodayUgx: 0, withdrawnThisMonthUgx: 0, accountCooldownDays: 0 } } : { withdrawalId: id("withdrawal"), amountUgx: body.amountUgx, status: "successful" });
    if (path.startsWith("/v1/creator/withdrawals/")) return json({ id: path.split("/").at(-2), status: "successful" });
    if (path === "/v1/creator/move-to-wallet") return json({ walletBalanceUgx: 2040000, movedUgx: body.amountUgx });
    if (/\/tiers(?:\/|$)/.test(path)) { if (method === "POST") tiers.push({ ...tiers[0], ...body, id: id("tier") }); return json({ tiers, tier: tiers.at(-1) }); }
    if (path === "/v1/creator/causes" || path === "/v1/public/causes") {
      if (method === "POST") {
        const days = Number(body.days ?? 30) || 30;
        const cause: CauseView = { ...sampleCause(), ...body, id: id("cause"), slug: id("cause"), status: "draft", coverUrl: null, beneficiary: typeof body.beneficiary === "string" && body.beneficiary ? body.beneficiary : null, goalUgx: Number(body.goalUgx ?? 0), raisedUgx: 0, percent: 0, donorCount: 0, daysLeft: days, endsAt: new Date(Date.now() + days * 86400000).toISOString(), publishedAt: null, updates: [], donors: [], releasedUgx: 0, refundedUgx: 0, releasableUgx: 0 };
        causes.push(cause);
        setPracticeClarionPolicy("cause", cause.id, body.commentPolicy === "supporters_only" ? "supporters_only" : "public");
        return json({ cause });
      }
      return json({ causes });
    }
    const causeMatch = /^\/v1\/(public|creator)\/causes\/([^/]+)(?:\/(donate|donation-lookup|updates|submit|close|release))?$/.exec(path);
    if (causeMatch) {
      const cause = causes.find((entry) => entry.id === causeMatch[2] || entry.slug === causeMatch[2]) ?? causes[0];
      if (method === "PATCH") {
        Object.assign(cause, body);
        if (body.commentPolicy === "public" || body.commentPolicy === "supporters_only") setPracticeClarionPolicy("cause", cause.id, body.commentPolicy);
      }
      if (causeMatch[3] === "donate") setPracticeClarionSupporter("cause", cause.id);
      const donationKey = cause.id + ":" + String(body.requestKey ?? "");
      if (causeMatch[3] === "donation-lookup") return json({ donation: simulatedDonations.get(donationKey) ?? null });
      if (causeMatch[3] === "donate") {
        const previous = simulatedDonations.get(donationKey);
        if (previous) return previous.amountUgx === Number(body.amountUgx ?? 0) ? json(previous) : json({ error: "idempotency_conflict", message: "This simulated request has another amount." }, 409);
        if (!body.requestKey) return json({ error: "request_key_required" }, 400);
        const amountUgx = Number(body.amountUgx ?? 0);
        cause.raisedUgx += amountUgx;
        cause.percent = Math.min(100, Math.round(cause.raisedUgx / cause.goalUgx * 100));
        cause.donorCount++;
        const donation = { code: id("donation"), status: "successful" as const, redirectUrl: null, amountUgx, tipUgx: Number(body.tipUgx ?? 0), causeTitle: cause.title, causeSlug: cause.slug, createdAt: now() };
        simulatedDonations.set(donationKey, donation);
        return json(donation);
      }
      if (causeMatch[3] === "submit") cause.status = "live";
      if (causeMatch[3] === "close") cause.status = "closed";
      if (causeMatch[3] === "updates") cause.updates.push({ id: id("update"), body: String(body.body ?? ""), createdAt: now() });
      return json({ cause, ok: true, releasedUgx: body.amountUgx ?? 0 });
    }
    const clarionMatch = /^\/v1\/(public|creator)\/clarion\/cause\/([^/]+)\/updates$/.exec(path);
    if (clarionMatch) {
      const cause = causes.find((entry) => entry.id === clarionMatch[2] || entry.slug === clarionMatch[2]) ?? causes[0];
      const posted = clarionPosted.get(cause.id) ?? [];
      if (method === "POST") {
        const media = Array.isArray(body.media) ? (body.media as Array<Record<string, unknown>>) : [];
        const update: ClarionUpdateView = {
          id: id("clarion-update"), kind: body.kind as ClarionUpdateView["kind"], title: typeof body.title === "string" ? body.title : null, body: typeof body.body === "string" ? body.body : null,
          mediaUrl: typeof body.mediaPath === "string" ? body.mediaPath : null, mediaType: body.mediaType === "video" ? "video" : body.mediaType === "image" ? "image" : null, mediaDurationSec: null,
          milestoneLabel: null, milestoneDetail: null, milestonePercent: null, createdAt: now(), reactions: [], mine: [],
          media: media.map((m, position) => ({ id: id("clarion-media"), position, mediaType: m.mediaType === "video" ? "video" : "image", url: String(m.path ?? ""), thumbnailUrl: null, caption: typeof m.caption === "string" && m.caption ? m.caption : null, durationSec: null, reactions: [], mine: [] })),
        };
        clarionPosted.set(cause.id, [update, ...posted]);
        return json({ id: update.id }, 201);
      }
      const milestones = clarionMilestoneCards(cause.milestones ?? CLARION_DEFAULT_MILESTONES, cause.raisedUgx, cause.goalUgx).filter((m) => m.reached).reverse().map((m): ClarionUpdateView => ({
        id: cause.id + "-milestone-" + m.key, kind: "milestone", title: null, body: null, mediaUrl: null, mediaType: null, mediaDurationSec: null,
        milestoneLabel: m.label, milestoneDetail: m.detail, milestonePercent: m.percent, createdAt: cause.publishedAt ?? now(), media: [], reactions: [], mine: [],
      }));
      const legacy = cause.updates.map((u): ClarionUpdateView => ({ id: u.id, kind: "text", title: null, body: u.body, mediaUrl: null, mediaType: null, mediaDurationSec: null, milestoneLabel: null, milestoneDetail: null, milestonePercent: null, createdAt: u.createdAt, media: [], reactions: [], mine: [] }));
      const updates = [...milestones, ...posted, ...legacy.reverse()].map((u) => ({ ...u, ...withReactions("update", u), media: u.media.map((m) => ({ ...m, ...withReactions("media", m) })) }));
      return json({ updates, reactions: [...clarionReactionsFor(cause.title, cause.story), CLARION_CELEBRATE_REACTION], canPost: true });
    }
    if (path === "/v1/clarion/reactions" && method === "POST") {
      const key = String(body.targetType) + ":" + String(body.targetId);
      const emoji = String(body.emoji ?? "");
      const cur = clarionReactions.get(key) ?? { reactions: [], mine: [] };
      const had = cur.mine.includes(emoji);
      const reactions = cur.reactions.map((r) => (r.emoji === emoji ? { ...r, count: r.count + (had ? -1 : 1) } : r)).filter((r) => r.count > 0);
      if (!had && !cur.reactions.some((r) => r.emoji === emoji)) reactions.push({ emoji, count: 1 });
      const next = { reactions: reactions.sort((a, b) => b.count - a.count), mine: had ? cur.mine.filter((e) => e !== emoji) : [...cur.mine, emoji] };
      clarionReactions.set(key, next);
      return json({ reacted: !had, ...next });
    }
    if (path.startsWith("/v1/public/donations/")) { const donation = [...simulatedDonations.values()].find(d => path.endsWith(d.code)); return donation ? json(donation) : json({ error: "not_found" }, 404); }
    if (path === "/v1/live/mine") return json({ live, streams: live ? [{ id: live.id, title: live.title, mine: true }] : [] });
    if (path === "/v1/live/start") { hostAttachments = []; live = { id: id("live"), postId: id("post"), status: "ready", title: String(body.title ?? "Practice broadcast"), provider: "mock", publishUrl: null, mock: true, startedAt: null, endsAt: new Date(Date.now() + 3600000).toISOString() }; return json({ live }); }
    if (path.startsWith("/v1/live/")) {
      if (path.endsWith("/go") && live) { live.status = "live"; live.startedAt = now(); return json({ live }); }
      if (path.endsWith("/end")) { if (live) live.status = "ended"; return json({ status: "ended", seconds: 30, peakViewers: 12, comments: liveComments.length }); }
      if (path.endsWith("/comments") && method === "POST") { const comment = { id: liveComments.length + 1, body: String(body.body ?? ""), author: "Amina", createdAt: now(), pinned: false, mine: true }; liveComments.push(comment); return json({ id: comment.id }); }
      if (path.endsWith("/helper-code")) return json({ code: "2468", expiresAt: new Date(Date.now() + 3600000).toISOString() });
      if (path.endsWith("/state")) return json({ status: live?.status ?? "ready", viewers: 12, peakViewers: 12, comments: liveComments, pinned: null, cursor: liveComments.length, serverNow: now(), title: live?.title, playback: { mp4Url: "/demo-video/market.mp4" }, attachments: hostAttachments });
      return json({ ok: true, live });
    }
    if (path === "/v1/video/providers") return json({ enabled: true, byoEnabled: true, maxDurationSeconds: 600, providers: [{ key: "mock", displayName: "Practice video", summary: "Simulated upload", supportsDirectUpload: true, supportsProtectedPlayback: true, platform: { available: true }, byo: { allowed: true, needsAccount: false, connected: true, fields: [] } }] });
    if (path === "/v1/video/uploads") return json({ asset: { ...asset, title: body.title ?? asset.title }, upload: { externalId: asset.id, uploadUrl: "/practice-upload", method: "PUT", protocol: "raw", expiresAt: new Date(Date.now() + 3600000).toISOString() } });
    if (path.startsWith("/v1/video/assets")) return json({ asset: { ...asset, title: body.title ?? asset.title }, ok: true });
    if (path.startsWith("/v1/video/connections")) return json({ connected: true, changed: [], ok: true });
    if (path === "/v1/video/mine") return json({ assets: [asset] });
    if (path === "/v1/ads/plan") return json({ preroll: false, midrollAtSeconds: [], skipAfterSeconds: 0 });
    if (path === "/v1/ads/decision") return json({ ad: null });
    if (path === "/v1/ads/earnings") return json({ impressions: 0, earnedUgx: 0, days: 30 });
    if (path === "/v1/airings/mine") return json({ airings });
    if (/^\/v1\/airings\/(broadcast|premiere)$/.test(path)) { const airing = { id: id("airing"), kind: path.endsWith("premiere") ? "premiere" : "broadcast", status: "scheduled", title: String(body.title ?? "Sample programme"), startsAt: body.startsAt ?? now(), endsAt: new Date(Date.now() + 3600000).toISOString(), durationSeconds: 15, items: 1, loops: 1, reminders: 0, remindMe: false }; airings.push(airing); return json({ airing }); }
    if (path.startsWith("/v1/airings/")) return json({ ok: true, airing: airings[0], remindMe: body.on ?? true, reminders: 1 });
    if (/^\/v1\/(channels|posts)\//.test(path) && /\/(subscribe|tip|unlock|gifts|membership)(?:\/|$)/.test(path)) return json({ ok: true, status: "active", membership: { id: "practice-membership", tierId: tiers[0].id, status: "active", currentPeriodEnd: new Date(Date.now() + 30 * 86400000).toISOString(), autoRenew: false }, code: "practice-payment", redirectUrl: null });
    const sample = practiceSpotlightPosts(path, method, url.searchParams);
    return sample ? json(sample) : null;
  };
}
