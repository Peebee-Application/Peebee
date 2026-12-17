import { practiceSpotlightPosts, type CauseView, type ChannelView, type CommentView, type LiveHostView, type PostView } from "@peebee/shared";
import config from "./channels.fixture.json";

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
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
  let live: LiveHostView | null = null;
  let liveComments: Array<{ id: number; body: string; author: string; createdAt: string; pinned: boolean; mine: boolean }> = [];
  let tiers = [{ id: "practice-tier", channelId: channel.id, name: "Community supporter", description: "A sample membership", priceUgx: 5000, periodDays: 30, perks: ["Sample member posts"], active: true, members: 12 }];
  let accounts = [{ id: "practice-payout", network: "MTN", msisdn: "256700000000", maskedMsisdn: "25670••••000", accountName: "Amina (practice)", status: "verified", usableAt: now(), createdAt: now() }];
  // Two sample programmes already scheduled, so the Studio shows its upcoming-broadcasts badge.
  const airings: Array<Record<string, unknown>> = [1, 3].map((days, index) => ({ id: "practice-airing-" + (index + 1), postId: "practice-airing-post-" + (index + 1), kind: index ? "premiere" : "broadcast", status: "scheduled", title: index ? "Sample premiere" : "Sample programme", startsAt: new Date(Date.now() + days * 86400000).toISOString(), endsAt: new Date(Date.now() + days * 86400000 + 1800000).toISOString(), durationSeconds: 1800, items: 1, loops: 1, reminders: 0, remindMe: false, peakViewers: 0 }));
  const asset = { id: "practice-video", provider: "mock", source: "platform", title: "Sample video", status: "ready", durationSeconds: 15, width: 640, height: 480, posterUrl: "/home-screensaver/learn.webp", visibility: "public", error: null, createdAt: now() };
  const earnings = { availableUgx: 185000, lifetimeUgx: 420000, members: 12, last30Days: [{ kind: "membership", netUgx: 60000, count: 12 }], recent: [{ id: "practice-earning", kind: "membership", grossUgx: 60000, feeUgx: 3000, netUgx: 57000, note: "Sample community supporters", createdAt: now() }] };
  const kyc = { status: "approved", required: false, fullName: "Amina (practice)", idType: "national_id", idNumberMasked: "••••0000", dateOfBirth: "1990-01-01", submittedAt: now(), reviewedAt: now(), expiresAt: null, reason: null, rejectionReason: null };
  return (url: URL, method: string, body: Record<string, unknown>): Response | null => {
    const path = url.pathname;
    if (path === "/v1/channels/config") return json(config);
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
        causes.push(cause); return json({ cause });
      }
      return json({ causes });
    }
    const causeMatch = /^\/v1\/(public|creator)\/causes\/([^/]+)(?:\/(donate|updates|submit|close|release))?$/.exec(path);
    if (causeMatch) {
      const cause = causes.find((entry) => entry.id === causeMatch[2] || entry.slug === causeMatch[2]) ?? causes[0];
      if (method === "PATCH") Object.assign(cause, body);
      if (causeMatch[3] === "donate") { cause.raisedUgx += Number(body.amountUgx ?? 0); cause.donorCount++; return json({ code: "practice-donation", status: "successful", redirectUrl: null }); }
      if (causeMatch[3] === "submit") cause.status = "live";
      if (causeMatch[3] === "close") cause.status = "closed";
      if (causeMatch[3] === "updates") cause.updates.push({ id: id("update"), body: String(body.body ?? ""), createdAt: now() });
      return json({ cause, ok: true, releasedUgx: body.amountUgx ?? 0 });
    }
    if (path.startsWith("/v1/public/donations/")) return json({ code: "practice-donation", status: "successful", amountUgx: 10000, tipUgx: 0, causeTitle: causes[0].title, causeSlug: causes[0].slug, createdAt: now() });
    if (path === "/v1/live/mine") return json({ live, streams: live ? [{ id: live.id, title: live.title, mine: true }] : [] });
    if (path === "/v1/live/start") { live = { id: id("live"), postId: id("post"), status: "ready", title: String(body.title ?? "Practice broadcast"), provider: "mock", publishUrl: null, mock: true, startedAt: null, endsAt: new Date(Date.now() + 3600000).toISOString() }; return json({ live }); }
    if (path.startsWith("/v1/live/")) {
      if (path.endsWith("/go") && live) { live.status = "live"; live.startedAt = now(); return json({ live }); }
      if (path.endsWith("/end")) { if (live) live.status = "ended"; return json({ status: "ended", seconds: 30, peakViewers: 12, comments: liveComments.length }); }
      if (path.endsWith("/comments") && method === "POST") { const comment = { id: liveComments.length + 1, body: String(body.body ?? ""), author: "Amina", createdAt: now(), pinned: false, mine: true }; liveComments.push(comment); return json({ id: comment.id }); }
      if (path.endsWith("/helper-code")) return json({ code: "2468", expiresAt: new Date(Date.now() + 3600000).toISOString() });
      if (path.endsWith("/state")) return json({ status: live?.status ?? "ready", viewers: 12, peakViewers: 12, comments: liveComments, pinned: null, cursor: liveComments.length, serverNow: now(), title: live?.title, playback: { mp4Url: "/demo-video/market.mp4" } });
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
