/**
 * Practice copy of the Clarion Groups API (/v1/clarion/groups/...). Practice mode
 * renders the same Groups screens as live and this in-memory simulation answers
 * their requests, so nothing leaves the device.
 */
type Role = "owner" | "moderator" | "publisher" | "member";
type Tier = "free" | "standard" | "vip";
type Admission = "open" | "approval" | "private";
type Member = { user_id: string; member_name: string; role: Role; tier: Tier; status: "active" | "pending" | "removed" };
type HandoverStatus = "reserved" | "ready" | "collected" | "cancelled" | "expired" | "no_show";
type HandoverMeta = { status: HandoverStatus; ready_at: string | null; collected_at: string | null; confirmed_by: string | null; discrepancy_note: string | null; updated_at: string };
type Post = { id: string; kind: "article" | "announcement" | "poll" | "offer"; title: string; body: string; thumbnail: string | null; author_id: string; author_name: string; visibility_tier: Tier; comment_tier: Tier | "off"; options: string[]; votes: Map<string, number>; likes: Set<string>; offer_quantity: number | null; pickup_date?: string | null; pickup_time?: "morning" | "afternoon" | "evening" | null; pickup_location?: string | null; reservations: Set<string>; handovers: Map<string, HandoverMeta>; comments: Comment[]; hidden: boolean };
type Comment = { id: string; user_id: string; author_name: string; body: string; created_at: string; hidden?: boolean };
type Message = Comment;
type Plan = { tier: "standard" | "vip"; enabled: number; price_ugx: number; period_days: number; benefits: string };
type Receipt = { id: string; group_id: string; tier: "standard" | "vip"; price_ugx: number; period_days: number; starts_at: string; current_period_end: string; cancelled_at: string | null; refund_status?: string; is_active: number };
type Group = { id: string; name: string; description: string; cover: string | null; admission: Admission; publishRole: Role; memberListVisible: boolean; archived?: boolean; members: Member[]; messages: Message[]; posts: Post[]; plans: Plan[]; reports: { id: string; kind: string; target_id: string; reason: string; snapshot: string; created_at: string; scope?: string }[] };

const ME = "practice-me";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const unavailable = () => json({ error: "group_unavailable", message: "This group is unavailable." }, 404);
const ago = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString();
const rank: Record<Role, number> = { member: 1, publisher: 2, moderator: 3, owner: 4 };
const tierRank: Record<Tier, number> = { free: 1, standard: 2, vip: 3 };
let seq = 1;
const nid = (p: string) => p + "-" + Date.now().toString(36) + "-" + seq++;
const people = ["Grace Atim", "Daniel Ssemwogerere", "Agnes Tendo", "Joseph Mugisha", "Betty Nalwoga", "Dorothy Nankya", "Maria Nakitende", "Joan Akello", "Isaac Wamala", "Aisha Namukasa"];
const crowd = (count: number, me?: Partial<Member>): Member[] => [...(me ? [{ user_id: ME, member_name: "You", role: "member" as Role, tier: "free" as Tier, status: "active" as const, ...me }] : []), ...people.slice(0, count).map((n, i): Member => ({ user_id: "pm-" + i, member_name: n, role: i === 0 ? "moderator" : i === 1 ? "publisher" : "member", tier: i === 2 ? "vip" : i < 5 ? "standard" : "free", status: "active" }))];
const post = (p: Partial<Post> & Pick<Post, "id" | "kind" | "title" | "body">): Post => ({ thumbnail: null, author_id: "pm-0", author_name: "Grace Atim", visibility_tier: "free", comment_tier: "free", options: [], votes: new Map(), likes: new Set(["pm-0", "pm-1"]), offer_quantity: null, pickup_date: null, pickup_time: null, pickup_location: null, reservations: new Set(), handovers: new Map(), comments: [], hidden: false, ...p });
const plans = (s: number, v: number): Plan[] => [{ tier: "standard", enabled: 1, price_ugx: s, period_days: 30, benefits: "Workshops" }, { tier: "vip", enabled: 1, price_ugx: v, period_days: 30, benefits: "1-on-1 help" }];

function seed(): Group[] {
  const growers: Group = { id: "garden", name: "Entebbe Community Growers", description: "Share seedlings and tend the Kitoro garden together.", cover: "/clarion/garden.webp", admission: "open", publishRole: "publisher", memberListVisible: true, members: [...crowd(10, { role: "owner" }), { user_id: "pm-req-1", member_name: "Peter Okello", role: "member", tier: "free", status: "pending" }, { user_id: "pm-req-2", member_name: "Ruth Achieng", role: "member", tier: "free", status: "pending" }], plans: plans(10000, 25000),
    messages: [{ id: "gm1", user_id: "pm-3", author_name: "Agnes Tendo", body: "See you at 9!", created_at: ago(20) }, { id: "gm2", user_id: ME, author_name: "You", body: "I will bring two trays.", created_at: ago(40) }, { id: "gm3", user_id: "pm-1", author_name: "Daniel Ssemwogerere", body: "Yes. Pick up Saturday morning at the garden.", created_at: ago(55) }, { id: "gm4", user_id: "pm-0", author_name: "Grace Atim", body: "Are the seed packs the same mix as last time?", created_at: ago(70) }],
    posts: [
      post({ id: "gp-offer", kind: "offer", title: "30 seed packs · Saturday", body: "Collect at the Kitoro garden gate.", thumbnail: "/clarion/update-garden.webp", offer_quantity: 30, pickup_location: "Kitoro garden Gate B desk", reservations: new Set(people.slice(0, 12).map((_, i) => "pm-" + i)) }),
      post({ id: "gp-1", kind: "announcement", title: "Seedlings ready for Saturday", body: "Water the trays in the morning.", thumbnail: "/clarion/garden.webp", comments: [{ id: "gc1", user_id: "pm-3", author_name: "Joseph Mugisha", body: "I can bring 10 trays on Saturday.", created_at: ago(60) }, { id: "gc2", user_id: "pm-4", author_name: "Betty Nalwoga", body: "Do we need gloves?", created_at: ago(120) }, { id: "gc3", user_id: "pm-0", author_name: "Grace Atim", body: "Yes, bring gloves and water.", created_at: ago(118) }] }),
      post({ id: "gp-poll", kind: "poll", title: "What should we grow next?", body: "", author_name: "Daniel Ssemwogerere", author_id: "pm-1", options: ["Tomatoes", "Onions", "Sukuma wiki"], votes: new Map([["pm-0", 0], ["pm-2", 0], ["pm-3", 1], ["pm-4", 0], ["pm-5", 2]]) }),
      post({ id: "gp-vip", kind: "article", title: "VIP workshop notes", body: "Natural pest control: neem, ash and companion planting.", visibility_tier: "vip", comment_tier: "vip" }),
    ], reports: [{ id: "grp-r1", kind: "message", target_id: "gm3", reason: "Wrong pick-up time", snapshot: "Yes. Pick up Saturday morning at the garden.", created_at: ago(90) }] };
  const books: Group = { id: "books", name: "Book Club", description: "One book a month, tea on Sundays.", cover: "/clarion/book-club.webp", admission: "open", publishRole: "moderator", memberListVisible: true, members: crowd(6, { role: "member", tier: "free" }), plans: plans(5000, 15000),
    messages: [{ id: "bm1", user_id: "pm-0", author_name: "Grace Atim", body: "Chapter 4 for Sunday.", created_at: ago(300) }], posts: [post({ id: "bp1", kind: "announcement", title: "Sunday tea at 4", body: "Bring the book and a friend.", thumbnail: "/clarion/update-book-club.webp" })], reports: [] };
  const skills: Group = { id: "makers", name: "Entebbe Skills Circle", description: "Tailoring, phone repair and baking classes.", cover: "/clarion/skills.webp", admission: "approval", publishRole: "owner", memberListVisible: true, members: crowd(9), plans: plans(10000, 30000), messages: [], posts: [post({ id: "sp1", kind: "announcement", title: "New sewing class", body: "Starts Monday." })], reports: [] };
  const runners: Group = { id: "runners", name: "Morning Runners", description: "5 km along the lake, every weekday at 6.", cover: "/clarion/runners.webp", admission: "open", publishRole: "publisher", memberListVisible: true, members: crowd(7), plans: [], messages: [{ id: "rm1", user_id: "pm-2", author_name: "Agnes Tendo", body: "Meet at the gate.", created_at: ago(500) }], posts: [], reports: [] };
  const savers: Group = { id: "savers", name: "Kitoro Women Savers", description: "Private savings and business tips.", cover: "/clarion/reading-corner.webp", admission: "private", publishRole: "owner", memberListVisible: false, members: [...crowd(5), { user_id: ME, member_name: "You", role: "member", tier: "free", status: "pending" }], plans: [], messages: [], posts: [], reports: [] };
  return [growers, books, skills, runners, savers];
}

export function createClarionGroupsSimulation() {
  let groups = seed();
  const receipts: Receipt[] = [];
  let pendingInvites: { group_id: string; user_id: string; invited_by: string; inviter_name: string; created_at: string }[] = [
    { group_id: "savers", user_id: ME, invited_by: "pm-0", inviter_name: "Grace Atim", created_at: ago(45) },
  ];
  let notifications: { id: string; group_id: string; group_name: string; type: string; actor_id: string; actor_name: string; target_kind: string | null; target_id: string | null; read_at: string | null; created_at: string }[] = [
    { id: "gn-1", group_id: "garden", group_name: "Entebbe Community Growers", type: "request_received", actor_id: "pm-req-1", actor_name: "Peter Okello", target_kind: "group", target_id: "garden", read_at: null, created_at: ago(15) },
    { id: "gn-2", group_id: "books", group_name: "Book Club", type: "new_post", actor_id: "pm-0", actor_name: "Grace Atim", target_kind: "post", target_id: "bp1", read_at: ago(10), created_at: ago(120) },
  ];
  const meIn = (g: Group) => g.members.find(m => m.user_id === ME);
  const active = (g: Group) => { const m = meIn(g); return m?.status === "active" ? m : null; };
  const policy = { allowedAdmissions: ["open", "approval", "private"], allowedPublishRoles: ["owner", "moderator", "publisher", "member"], allowMemberListVisible: true, allowComments: true, profilesReady: true, reportsReady: true, likesReady: true, notificationsReady: true, handoverReady: true };
  const myTier = (g: Group, m: Member): Tier => { const r = receipts.find(x => x.group_id === g.id && x.is_active && x.refund_status !== "refunded"); return r && tierRank[r.tier] > tierRank[m.tier] ? r.tier : m.tier; };
  const view = (g: Group, me: Member) => {
    const tier = myTier(g, me), mod = rank[me.role] >= 3;
    return {
      billingAvailable: true, paidTiersReady: true, complimentaryTiersAllowed: true, heldReservations: [],
      group: { id: g.id, name: g.name, description: g.description, cover: g.cover, admission: g.admission, publishRole: g.publishRole, memberListVisible: g.memberListVisible },
      me: { user_id: ME, role: me.role, tier }, policy,
      messages: g.messages.filter(m => !m.hidden),
      members: g.memberListVisible || mod ? g.members.filter(m => m.status !== "removed" && (mod || m.status === "active")).map(m => ({ ...m })) : [],
      posts: g.posts.filter(p => !p.hidden && (mod || tierRank[tier] >= tierRank[p.visibility_tier])).map(p => {
        const results = p.options.map((_, i) => ({ option: i, votes: [...p.votes.values()].filter(v => v === i).length }));
        const reservedByMe = p.reservations.has(ME);
        const canSeeLoc = mod || p.author_id === ME || reservedByMe;
        const collectedCount = [...p.handovers.values()].filter(h => h.status === "collected").length;
        const myH = p.handovers.get(ME)?.status ?? (reservedByMe ? "reserved" : null);
        return { id: p.id, kind: p.kind, title: p.title, body: p.body, thumbnail: p.thumbnail, author_id: p.author_id, author_name: p.author_name, visibility_tier: p.visibility_tier, options_json: p.kind === "poll" ? JSON.stringify(p.options) : null, offer_quantity: p.offer_quantity, offer_reserved: p.reservations.size, offer_collected: collectedCount, pickup_date: p.pickup_date ?? null, pickup_time: p.pickup_time ?? null, pickup_location: canSeeLoc ? (p.pickup_location ?? null) : null, my_handover_status: myH, like_count: p.likes.size, liked_by_me: p.likes.has(ME), my_vote: p.votes.get(ME) ?? null, my_reservation: reservedByMe ? "reserved" : null, comment_tier: p.comment_tier, canComment: p.comment_tier !== "off" && tierRank[tier] >= tierRank[p.comment_tier as Tier], poll_results: p.votes.has(ME) ? results : [] };
      }),
    };
  };
  const billing = (g: Group, me: Member) => ({ ready: true, recipientName: g.members.find(m => m.role === "owner")?.member_name ?? "Group owner", owner: me.role === "owner", plans: g.plans.filter(p => p.enabled || me.role === "owner"), receipts: receipts.filter(r => r.group_id === g.id), limits: { maxPriceUgx: 200000, minPeriodDays: 30, maxPeriodDays: 365 } });

  return (url: URL, method: string, body: Record<string, unknown>): Response | null => {
    const path = url.pathname;
    if (path === "/v1/wallet/transfer" && method === "POST" && body.groupMembership) {
      const gm = body.groupMembership as { groupId: string; tier: "standard" | "vip"; periodDays: number };
      const g = groups.find(x => x.id === gm.groupId && !x.archived); if (!g || !active(g)) return unavailable();
      const plan = g.plans.find(p => p.tier === gm.tier && p.enabled);
      if (!plan || plan.price_ugx !== body.amount) return json({ error: "membership_price_changed", message: "The price changed. Check it and try again." }, 409);
      const existing = receipts.find(r => r.id === "gmr-" + String(body.idempotencyKey).slice(5, 17));
      if (existing) return json({ membershipId: existing.id, status: "successful", amountUgx: existing.price_ugx, currentPeriodEnd: existing.current_period_end, replay: true });
      const r: Receipt = { id: "gmr-" + String(body.idempotencyKey).slice(5, 17), group_id: g.id, tier: gm.tier, price_ugx: plan.price_ugx, period_days: plan.period_days, starts_at: new Date().toISOString(), current_period_end: new Date(Date.now() + plan.period_days * 864e5).toISOString(), cancelled_at: null, is_active: 1 };
      receipts.unshift(r);
      return json({ membershipId: r.id, status: "successful", amountUgx: r.price_ugx, currentPeriodEnd: r.current_period_end });
    }
    if (!path.startsWith("/v1/clarion/groups")) return null;
    const rest = path.slice("/v1/clarion/groups".length).split("/").filter(Boolean).map(decodeURIComponent);
    if (!rest.length) {
      if (method === "GET") {
        const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
        const adm = url.searchParams.get("admission");
        const mine = url.searchParams.get("mine") === "1";
        const filtered = groups.filter(g => !g.archived && (g.admission !== "private" || meIn(g)?.status === "active" || meIn(g)?.status === "pending"))
          .filter(g => !q || g.name.toLowerCase().includes(q) || g.description.toLowerCase().includes(q))
          .filter(g => (adm !== "open" && adm !== "approval") || g.admission === adm)
          .filter(g => !mine || meIn(g)?.status === "active");
        return json({ groups: filtered.map(g => ({ id: g.id, name: g.name, description: g.description, cover: g.cover, admission: g.admission, my_status: meIn(g)?.status ?? null, my_role: meIn(g)?.role ?? null })), nextCursor: null, policy });
      }
      const id = nid("practice-group");
      groups = [{ id, name: String(body.name ?? "New group").slice(0, 120), description: String(body.description ?? ""), cover: typeof body.cover === "string" ? body.cover : null, admission: (body.admission as Admission) ?? "approval", publishRole: (body.publishRole as Role) ?? "publisher", memberListVisible: body.memberListVisible !== undefined ? !!body.memberListVisible : true, members: [{ user_id: ME, member_name: "You", role: "owner", tier: "free", status: "active" }], messages: [], posts: [], plans: [], reports: [] }, ...groups];
      return json({ id });
    }
    if (rest[0] === "invites") {
      if (method === "GET") {
        return json({ invites: pendingInvites.filter(i => i.user_id === ME).map(i => { const gr = groups.find(x => x.id === i.group_id); return gr && !gr.archived ? { group_id: gr.id, invited_by: i.invited_by, created_at: i.created_at, group_name: gr.name, admission: gr.admission, inviter_name: i.inviter_name, cover: gr.cover } : null; }).filter(Boolean) });
      }
      if (rest[1] === "accept" && method === "POST") {
        const gid = String(body.groupId ?? "");
        const gr = groups.find(x => x.id === gid && !x.archived); if (!gr) return unavailable();
        pendingInvites = pendingInvites.filter(i => !(i.group_id === gid && i.user_id === ME));
        const existing = meIn(gr);
        if (existing) existing.status = "active";
        else gr.members.push({ user_id: ME, member_name: "You", role: "member", tier: "free", status: "active" });
        return json({ ok: true, status: "active" });
      }
      if (rest[1] === "decline" && method === "POST") {
        const gid = String(body.groupId ?? "");
        pendingInvites = pendingInvites.filter(i => !(i.group_id === gid && i.user_id === ME));
        return json({ ok: true });
      }
    }
    if (rest[0] === "notifications") {
      if (method === "GET") return json({ notifications, unreadCount: notifications.filter(n => !n.read_at).length });
      if (rest[1] === "read" && method === "POST") {
        const ids = Array.isArray(body.ids) ? body.ids.map(String) : null;
        const now = new Date().toISOString();
        notifications = notifications.map(n => (!ids || ids.includes(n.id)) && !n.read_at ? { ...n, read_at: now } : n);
        return json({ ok: true });
      }
    }
    if (rest[0] === "receipts") return json({ receipts, refundsEnabled: true });
    if (rest[0] === "refunds") {
      if (rest.length === 1) return json({ refunds: [] });
      const r = receipts.find(x => x.id === rest[1]); if (r && rest[2] === "request") r.refund_status = "requested";
      return json({ ok: true });
    }
    const g = groups.find(x => x.id === rest[0] && !x.archived); if (!g) return unavailable();
    const me = meIn(g), sub = rest[1];
      if (sub === "preview" && method === "GET") {
      if (g.admission === "private") return unavailable();
      return json({ preview: { id: g.id, name: g.name, description: g.description, cover: g.cover, admission: g.admission, memberCount: g.members.filter(m => m.status === "active").length, paidTiers: g.plans.filter(p => p.enabled).map(p => ({ tier: p.tier, price_ugx: p.price_ugx, period_days: p.period_days, benefits: p.benefits })) } });
    }
    if (sub === "join" && method === "POST") {
      if (me?.status === "active") return json({ status: "active" });
      if (g.admission === "private") { if (me?.status !== "pending") return unavailable(); me.status = "active"; return json({ status: "active" }); }
      const status = g.admission === "approval" ? "pending" : "active";
      g.members = [...g.members.filter(m => m.user_id !== ME), { user_id: ME, member_name: "You", role: "member", tier: "free", status }];
      return json({ status });
    }
    if (sub === "leave" && method === "POST") { if (!me || me.role === "owner") return unavailable(); g.members = g.members.filter(m => m.user_id !== ME); g.posts.forEach(p => p.reservations.delete(ME)); return json({ ok: true }); }
    const m = active(g); if (!m) return unavailable();
    const mod = rank[m.role] >= 3;
    if (!sub) return json(view(g, m));
    if (sub === "messages" && method === "POST") { g.messages.unshift({ id: nid("gm"), user_id: ME, author_name: "You", body: String(body.body ?? "").slice(0, 1000), created_at: new Date().toISOString() }); return json({ ok: true }); }
    if (sub === "posts" && rest.length === 2 && method === "POST") {
      if (rank[m.role] < rank[g.publishRole]) return unavailable();
      g.posts.unshift(post({ id: nid("gp"), kind: body.kind as Post["kind"], title: String(body.title ?? ""), body: String(body.body ?? ""), thumbnail: typeof body.thumbnail === "string" ? body.thumbnail : null, author_id: ME, author_name: "You", visibility_tier: (body.visibilityTier as Tier) ?? "free", comment_tier: (body.commentTier as Tier | "off") ?? "free", options: Array.isArray(body.options) ? body.options.map(String) : [], offer_quantity: body.kind === "offer" ? Number(body.quantity) || 1 : null, pickup_date: body.kind === "offer" && typeof body.pickupDate === "string" ? body.pickupDate : null, pickup_time: body.kind === "offer" && (body.pickupTime === "morning" || body.pickupTime === "afternoon" || body.pickupTime === "evening") ? body.pickupTime : null, pickup_location: body.kind === "offer" && typeof body.pickupLocation === "string" ? body.pickupLocation : null }));
      return json({ ok: true });
    }
    if (sub === "posts" && rest[2]) {
      const p = g.posts.find(x => x.id === rest[2] && !x.hidden); if (!p) return unavailable();
      const action = rest[3];
      if (!action && method === "PATCH") {
        if (p.author_id !== ME) return unavailable();
        if (typeof body.title === "string") p.title = body.title;
        if (typeof body.body === "string") p.body = body.body;
        if (body.thumbnail !== undefined) p.thumbnail = typeof body.thumbnail === "string" ? body.thumbnail : null;
        if (p.kind === "offer") {
          if (typeof body.quantity === "number" && body.quantity >= p.reservations.size) p.offer_quantity = body.quantity;
          if (body.pickupDate !== undefined) p.pickup_date = typeof body.pickupDate === "string" ? body.pickupDate : null;
          if (body.pickupTime !== undefined) p.pickup_time = (body.pickupTime === "morning" || body.pickupTime === "afternoon" || body.pickupTime === "evening") ? body.pickupTime : null;
          if (body.pickupLocation !== undefined) p.pickup_location = typeof body.pickupLocation === "string" ? body.pickupLocation : null;
        }
        return json({ ok: true });
      }
      if (!action && method === "DELETE") {
        if (p.author_id !== ME && !mod) return unavailable();
        p.hidden = true;
        if (p.kind === "offer") p.reservations.clear();
        return json({ ok: true });
      }
      if (action === "like") {
        if (method === "POST") p.likes.add(ME);
        else if (method === "DELETE") p.likes.delete(ME);
        return json({ ok: true, liked: p.likes.has(ME), like_count: p.likes.size });
      }
      if (action === "vote") { if (p.votes.has(ME)) return json({ recorded: false }); p.votes.set(ME, Number(body.option)); return json({ recorded: true }); }
      if (action === "reserve") { if (p.reservations.has(ME)) return json({ result: "reserved" }); if (p.reservations.size >= (p.offer_quantity ?? 0)) return json({ result: "sold_out" }); p.reservations.add(ME); p.handovers.set(ME, { status: "reserved", ready_at: null, collected_at: null, confirmed_by: null, discrepancy_note: null, updated_at: new Date().toISOString() }); return json({ result: "reserved" }); }
      if (action === "cancel-reservation") { if (p.handovers.get(ME)?.status === "collected") return json({ error: "already_collected", message: "Collected items cannot be cancelled." }, 409); p.reservations.delete(ME); p.handovers.set(ME, { status: "cancelled", ready_at: null, collected_at: null, confirmed_by: null, discrepancy_note: null, updated_at: new Date().toISOString() }); return json({ result: "cancelled" }); }
      if (action === "handover" && mod) {
        if (p.kind !== "offer") return unavailable();
        const targetUid = rest[4];
        if (!targetUid && method === "GET") {
          const allUids = new Set([...p.reservations, ...p.handovers.keys()]);
          const items = [...allUids].map(uid => {
            const mem = g.members.find(x => x.user_id === uid);
            const h = p.handovers.get(uid);
            const resStatus = p.reservations.has(uid) ? "reserved" : "cancelled";
            return { user_id: uid, member_name: mem?.member_name ?? "Member", reservation_status: resStatus, handover_status: h?.status ?? resStatus, quantity: 1, ready_at: h?.ready_at ?? null, collected_at: h?.collected_at ?? null, confirmed_by: h?.confirmed_by ?? null, discrepancy_note: h?.discrepancy_note ?? null, updated_at: h?.updated_at ?? new Date().toISOString() };
          });
          const offered = p.offer_quantity ?? 0;
          const reserved = items.filter(i => i.handover_status === "reserved" || i.handover_status === "ready").length;
          const ready = items.filter(i => i.handover_status === "ready").length;
          const collected = items.filter(i => i.handover_status === "collected").length;
          const cancelled = items.filter(i => i.handover_status === "cancelled" || i.handover_status === "expired" || i.handover_status === "no_show").length;
          return json({ handoverReady: true, summary: { offered, unreserved: Math.max(0, offered - p.reservations.size), reserved, ready, collected, cancelled }, items });
        }
        if (targetUid && method === "POST") {
          if (!p.reservations.has(targetUid)) return json({ error: "reservation_not_active", message: "No active reservation found for this member." }, 409);
          const status = body.status as HandoverStatus;
          const now = new Date().toISOString();
          const note = typeof body.discrepancyNote === "string" ? body.discrepancyNote : null;
          if (status === "no_show" || status === "expired") p.reservations.delete(targetUid);
          const prev = p.handovers.get(targetUid);
          p.handovers.set(targetUid, { status, ready_at: status === "ready" ? now : (prev?.ready_at ?? null), collected_at: status === "collected" ? now : (prev?.collected_at ?? null), confirmed_by: ME, discrepancy_note: note ?? prev?.discrepancy_note ?? null, updated_at: now });
          return json({ ok: true, handover_status: status });
        }
      }
      if (action === "comments") {
        if (method === "POST") { p.comments.unshift({ id: nid("gc"), user_id: ME, author_name: "You", body: String(body.body ?? "").slice(0, 500), created_at: new Date().toISOString() }); return json({ ok: true }); }
        return json({ comments: p.comments.filter(c => !c.hidden), canComment: p.comment_tier !== "off" && tierRank[myTier(g, m)] >= tierRank[p.comment_tier as Tier] });
      }
      return unavailable();
    }
    if (sub === "members" && rest[2] && mod) {
      const target = g.members.find(x => x.user_id === rest[2]);
      if (body.action === "add_private") { if (!target) g.members.push({ user_id: rest[2], member_name: "Invited contact", role: "member", tier: "free", status: "pending" }); return json({ ok: true }); }
      if (!target || target.role === "owner") return unavailable();
      if (body.action === "approve") target.status = "active";
      else if (body.action === "remove") target.status = "removed";
      else if (body.action === "set_role" && m.role === "owner") target.role = body.role as Role;
      else if (body.action === "set_tier" && m.role === "owner") target.tier = body.tier as Tier;
      return json({ ok: true });
    }
    if (sub === "moderate" && mod) { const id = String(body.targetId); g.messages.forEach(x => { if (x.id === id) x.hidden = true; }); g.posts.forEach(x => { if (x.id === id) x.hidden = true; x.comments.forEach(c => { if (c.id === id) c.hidden = true; }); }); return json({ ok: true }); }
    if (sub === "settings" && m.role === "owner") { Object.assign(g, { name: String(body.name ?? g.name), description: String(body.description ?? g.description), cover: typeof body.cover === "string" ? body.cover : null, admission: body.admission ?? g.admission, publishRole: body.publishRole ?? g.publishRole, memberListVisible: !!body.memberListVisible }); return json({ ok: true }); }
    if (sub === "report") { if (body.scope === "group") g.reports.unshift({ id: nid("grp-r"), kind: String(body.kind), target_id: String(body.targetId), reason: String(body.reason ?? ""), snapshot: g.messages.find(x => x.id === body.targetId)?.body ?? g.posts.find(x => x.id === body.targetId)?.title ?? "", created_at: new Date().toISOString() }); return json({ ok: true }); }
    if (sub === "invites" && mod) {
      if (method === "GET") return json({ invites: pendingInvites.filter(i => i.group_id === g.id) });
      const ids = Array.isArray(body.userIds) ? body.userIds.map(String) : [];
      ids.forEach(uid => {
        if (!pendingInvites.some(i => i.group_id === g.id && i.user_id === uid)) {
          pendingInvites.push({ group_id: g.id, user_id: uid, invited_by: ME, inviter_name: "You", created_at: new Date().toISOString() });
        }
      });
      return json({ ok: true, invited: ids });
    }
    if (sub === "archive" && m.role === "owner" && method === "POST") {
      if (receipts.some(r => r.group_id === g.id && r.is_active && r.refund_status !== "refunded")) return json({ error: "active_paid_memberships", message: "Cannot archive while paid memberships are active." }, 409);
      if (receipts.some(r => r.group_id === g.id && (r.refund_status === "requested" || r.refund_status === "consented"))) return json({ error: "pending_group_refunds", message: "Cannot archive while membership refunds are unresolved." }, 409);
      g.archived = true;
      return json({ ok: true });
    }
    if (sub === "reports" && mod) {
      if (method === "GET") return json({ reports: g.reports });
      if (rest[3] === "escalate" && method === "POST") {
        g.reports = g.reports.filter(x => x.id !== rest[2]);
        return json({ ok: true });
      }
      const r = g.reports.find(x => x.id === rest[2]); if (r && body.action === "hide") { g.messages.forEach(x => { if (x.id === r.target_id) x.hidden = true; }); g.posts.forEach(x => { if (x.id === r.target_id) x.hidden = true; }); }
      g.reports = g.reports.filter(x => x.id !== rest[2]); return json({ ok: true });
    }
    if (sub === "billing") {
      if (rest.length === 2) return json(billing(g, m));
      if (rest[2] === "plan" && m.role === "owner") { const t = body.tier as "standard" | "vip"; const next: Plan = { tier: t, enabled: body.enabled ? 1 : 0, price_ugx: Number(body.priceUgx) || 1000, period_days: Number(body.periodDays) || 30, benefits: String(body.benefits ?? "") }; g.plans = [...g.plans.filter(p => p.tier !== t), next]; return json({ ok: true }); }
      if (rest[3] === "cancel") { const r = receipts.find(x => x.id === rest[2]); if (r) r.cancelled_at = new Date().toISOString(); return json({ ok: true }); }
    }
    return unavailable();
  };
}
