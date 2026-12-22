"use client";
/* eslint-disable @next/next/no-img-element */

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { getStoredToken } from "../../lib/api";

type GroupSummary = { id: string; name: string; description: string; admission: "open" | "approval" | "private"; my_status: string | null; my_role: string | null };
type Post = { id: string; kind: "article" | "announcement" | "poll" | "offer"; title: string; body: string; thumbnail: string | null; options_json: string | null; offer_quantity: number | null; offer_reserved: number; my_vote: number | null; my_reservation: string | null; comment_tier: string };
type Detail = { group: { id: string; name: string; description: string; admission: string; publishRole: string }; me: { role: string; tier: string }; messages: { id: string; user_id: string; body: string }[]; posts: Post[]; members: { user_id: string; role: string; tier: string; status: string }[] };
async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const token = getStoredToken();
  if (!token) throw new Error("Sign in to use Groups.");
  const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000"}/v1${path}`, {
    method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), cache: "no-store",
  });
  if (!response.ok) throw new Error(response.status === 404 ? "This Group is unavailable to your membership." : "Could not complete that action.");
  return response.json() as Promise<T>;
}
const roleRank: Record<string, number> = { member: 1, publisher: 2, moderator: 3, owner: 4 };
export function ClarionGroupsLive() {
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [selected, setSelected] = useState("");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [view, setView] = useState<"chat" | "posts">("chat");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [comments, setComments] = useState<Record<string, { body: string; user_id: string }[]>>({});
  const load = useCallback(async () => setGroups((await request<{ groups: GroupSummary[] }>("/clarion/groups")).groups), []);
  const loadDetail = useCallback(async (groupId: string) => {
    try { setDetail(await request<Detail>(`/clarion/groups/${groupId}`)); }
    catch (error) { setDetail(null); throw error; }
  }, []);
  useEffect(() => {
    let active = true;
    void request<{ groups: GroupSummary[] }>("/clarion/groups")
      .then(data => { if (active) setGroups(data.groups); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : "Groups could not load."); });
    const directId = new URLSearchParams(window.location.search).get("open");
    if (directId) {
      void request<Detail>(`/clarion/groups/${encodeURIComponent(directId)}`)
        .then(data => { if (active) { setSelected(directId); setDetail(data); } })
        .catch(e => { if (active) setError(e instanceof Error ? e.message : "This Group is unavailable."); });
    }
    return () => { active = false; };
  }, []);
  async function run(action: () => Promise<void>) {
    setBusy(true); setError(""); setNotice("");
    try { await action(); } catch (e) { setError(e instanceof Error ? e.message : "Please try again."); }
    finally { setBusy(false); }
  }
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget, data = new FormData(form);
    await run(async () => {
      const result = await request<{ id: string }>("/clarion/groups", "POST", { name: data.get("name"), description: data.get("description"), admission: data.get("admission"), publishRole: data.get("publishRole") });
      form.reset(); await load(); setSelected(result.id); await loadDetail(result.id);
      setNotice("Group created. Membership is free in this pilot.");
    });
  }
  async function join(groupId: string) {
    await run(async () => {
      const result = await request<{ status: string }>(`/clarion/groups/${groupId}/join`, "POST");
      await load(); setNotice(result.status === "pending" ? "Membership request pending approval." : "You joined as a free member.");
      if (result.status === "active") { setSelected(groupId); await loadDetail(groupId); }
    });
  }
  async function postMessage(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget, body = String(new FormData(form).get("message") ?? "");
    await run(async () => { await request(`/clarion/groups/${selected}/messages`, "POST", { body }); form.reset(); await loadDetail(selected); });
  }
  async function createPost(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget, data = new FormData(form), kind = String(data.get("kind"));
    await run(async () => {
      await request(`/clarion/groups/${selected}/posts`, "POST", {
        kind, title: data.get("title"), body: data.get("body"), thumbnail: String(data.get("thumbnail") || "") || null,
        commentTier: data.get("comments"), visibilityTier: "free",
        ...(kind === "poll" ? { options: String(data.get("options") ?? "").split(",").map(s => s.trim()) } : {}),
        ...(kind === "offer" ? { quantity: Number(data.get("quantity")) } : {}),
      });
      form.reset(); await loadDetail(selected); setNotice("Published to approved free members.");
    });
  }
  async function act(path: string, body?: unknown) {
    await run(async () => {
      const result = await request<{ result?: string; recorded?: boolean }>(path, "POST", body);
      await loadDetail(selected);
      setNotice(result.result ?? (result.recorded ? "Vote saved." : "Your vote was already recorded."));
    });
  }
  async function showComments(postId: string) {
    await run(async () => {
      const data = await request<{ comments: { body: string; user_id: string }[] }>(`/clarion/groups/${selected}/posts/${postId}/comments`);
      setComments(previous => ({ ...previous, [postId]: data.comments }));
    });
  }
  return <div className="space-y-5">
    <p className="clr-meta">Free Groups pilot · Chat, posts and reservations persist. Paid membership is unavailable.</p>
    <form className="clr-inset space-y-2" onSubmit={create} aria-label="Create Group">
      <h2 className="clr-h3">Create Group</h2>
      <label className="block">Group name<input className="clr-field w-full" name="name" required maxLength={120} /></label>
      <label className="block">Description<textarea className="clr-field w-full" name="description" maxLength={400} /></label>
      <label className="block">Admission<select className="clr-field w-full" name="admission"><option value="open">Open</option><option value="approval">Approval</option><option value="private">Private</option></select></label>
      <label className="block">Who can publish<select className="clr-field w-full" name="publishRole"><option value="owner">Owner</option><option value="moderator">Moderators and owner</option><option value="publisher">Publishers and above</option><option value="member">All approved members</option></select></label>
      <button className="clr-btn clr-btn--gold" disabled={busy}>Create free Group</button>
    </form>
    <section className="space-y-2" aria-label="Groups">
      <h2 className="clr-h3">Groups</h2>
      {groups.map(g => <div className="clr-inset" key={g.id}><h3 className="clr-h3">{g.name}</h3><p>{g.description}</p><p className="clr-meta">{g.admission} · {g.my_status ?? "not joined"}</p>{g.my_status === "active" ? <button className="clr-btn" onClick={() => run(async () => { setDetail(null); setComments({}); setSelected(g.id); await loadDetail(g.id); })}>Open Group</button> : g.my_status !== "pending" && g.admission !== "private" ? <button className="clr-btn" onClick={() => join(g.id)}>Join free</button> : null}</div>)}
    </section>
    {detail && selected && <section className="space-y-3" aria-label="Group room">
      <h2 className="clr-h3">{detail.group.name}</h2>
      <p className="clr-meta">Your role: {detail.me.role} · Tier: {detail.me.tier}</p>
      <div className="flex gap-2"><button className="clr-btn" aria-pressed={view === "chat"} onClick={() => setView("chat")}>Chat</button><button className="clr-btn" aria-pressed={view === "posts"} onClick={() => setView("posts")}>Posts &amp; polls</button></div>
      {view === "chat" ? <section className="clr-inset space-y-2" aria-label="Group chat"><ul className="space-y-2">{[...detail.messages].reverse().map(m => <li key={m.id}><strong>{m.user_id}</strong>: {m.body}{roleRank[detail.me.role] >= 3 && <button className="clr-btn ml-2" onClick={() => act(`/clarion/groups/${selected}/moderate`, { kind: "message", targetId: m.id })}>Hide</button>}</li>)}</ul><form onSubmit={postMessage}><label className="block">Message<input className="clr-field w-full" name="message" maxLength={400} required /></label><button className="clr-btn clr-btn--gold" disabled={busy}>Send</button></form></section> : <section className="space-y-3" aria-label="Posts and polls">
        {roleRank[detail.me.role] >= roleRank[detail.group.publishRole] && <form className="clr-inset space-y-2" onSubmit={createPost}><h3 className="clr-h3">Publish</h3><label className="block">Kind<select className="clr-field w-full" name="kind"><option value="article">Text article</option><option value="announcement">Announcement</option><option value="poll">Poll</option>{detail.me.role === "owner" && <option value="offer">Pinned offer</option>}</select></label><label className="block">Title<input className="clr-field w-full" name="title" required maxLength={120} /></label><label className="block">Text<textarea className="clr-field w-full" name="body" required maxLength={4000} /></label><label className="block">Thumbnail path, if available<input className="clr-field w-full" name="thumbnail" placeholder="/clarion/garden.webp" /></label><label className="block">Poll choices, separated by commas<input className="clr-field w-full" name="options" /></label><label className="block">Offer quantity<input className="clr-field w-full" name="quantity" type="number" min="1" /></label><label className="block">Comments<select className="clr-field w-full" name="comments"><option value="free">Approved free members</option><option value="off">Off</option></select></label><button className="clr-btn clr-btn--gold" disabled={busy}>Publish</button></form>}
        {detail.posts.map(p => <article className="clr-inset space-y-2" key={p.id}><p className="clr-meta">{p.kind}</p>{p.thumbnail && <img src={p.thumbnail} alt="" className="h-28 w-full rounded-xl object-cover" />}<h3 className="clr-h3">{p.title}</h3><p>{p.body}</p>{p.kind === "poll" && <div className="space-y-1">{(JSON.parse(p.options_json ?? "[]") as string[]).map((option, index) => <button key={index} className="clr-btn mr-2" aria-pressed={p.my_vote === index} disabled={p.my_vote !== null || busy} onClick={() => act(`/clarion/groups/${selected}/posts/${p.id}/vote`, { option })}>{option}</button>)}</div>}{p.kind === "offer" && <div><p role="status">{(p.offer_quantity ?? 0) - p.offer_reserved} left · {p.my_reservation === "reserved" ? "Your pack is reserved" : "No reservation"}</p><button className="clr-btn" disabled={busy} onClick={() => act(`/clarion/groups/${selected}/posts/${p.id}/${p.my_reservation === "reserved" ? "cancel-reservation" : "reserve"}`)}>{p.my_reservation === "reserved" ? "Cancel reservation" : "Reserve one"}</button></div>}<button className="clr-btn" onClick={() => showComments(p.id)}>Comments</button>{comments[p.id] && <div className="space-y-2">{comments[p.id].map((comment, i) => <p key={i}>{comment.user_id}: {comment.body}</p>)}{p.comment_tier !== "off" && <form onSubmit={e => { e.preventDefault(); const form = e.currentTarget; const body = String(new FormData(form).get("comment") ?? ""); void run(async () => { await request(`/clarion/groups/${selected}/posts/${p.id}/comments`, "POST", { body }); form.reset(); await showComments(p.id); }); }}><label className="block">Add comment<input className="clr-field w-full" name="comment" required maxLength={500} /></label><button className="clr-btn">Post comment</button></form>}</div>}{roleRank[detail.me.role] >= 3 && <button className="clr-btn" onClick={() => act(`/clarion/groups/${selected}/moderate`, { kind: "post", targetId: p.id })}>Hide post</button>}</article>)}
      </section>}
      {roleRank[detail.me.role] >= 3 && <section className="clr-inset space-y-2" aria-label="Membership review"><h3 className="clr-h3">Membership review</h3>{detail.members.map(m => <p key={m.user_id}>{m.user_id} · {m.status} · {m.role}{m.status === "pending" && <button className="clr-btn ml-2" onClick={() => act(`/clarion/groups/${selected}/members/${m.user_id}`, { action: "approve" })}>Approve</button>}{m.status === "active" && m.role !== "owner" && <button className="clr-btn ml-2" onClick={() => act(`/clarion/groups/${selected}/members/${m.user_id}`, { action: "remove" })}>Remove</button>}</p>)}</section>}
    </section>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
