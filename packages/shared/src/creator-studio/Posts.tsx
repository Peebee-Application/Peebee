"use client";

import type { PostStatus, PostView } from "../index.js";
import { BarChart3, Eye, FileText, Images, Music, Send, Trash2, Video } from "lucide-react";
import { useEffect, useState } from "react";
import { CsNotice } from "./kit.js";
import { useStudio, StudioLink } from "./runtime.js";
import { friendlyErrorMessage as errorMessage } from "../api-client.js";
import { compactNumber, timeAgo, ugx } from "./format.js";
import { postScheduleDetail } from "./post-schedule.js";

const FILTERS: Array<{ id: PostStatus | "all"; label: string }> = [
  { id: "all", label: "All" }, { id: "published", label: "Published" }, { id: "draft", label: "Drafts" }, { id: "scheduled", label: "Scheduled" }, { id: "review", label: "In review" }, { id: "removed", label: "Removed" },
];
const STATUS: Record<string, { label: string; cls: string }> = {
  published: { label: "Published", cls: "" },
  draft: { label: "Draft", cls: " cs-pill--muted" },
  scheduled: { label: "Scheduled", cls: "" },
  review: { label: "In review", cls: " cs-pill--blue" },
  removed: { label: "Removed", cls: " cs-pill--red" },
};
const TYPE_ICON: Record<string, typeof FileText> = { video: Video, live: Video, audio: Music, poll: BarChart3, images: Images, carousel: Images, image: Images, text: FileText };

/** Your posts: an inset 2×3 filter grid, then one card per post with paired actions. "Create a post" sits in the bottom nav. */
export default function MyPostsPage() {
  const { api } = useStudio();
  const [filter, setFilter] = useState<PostStatus | "all">("all");
  const [posts, setPosts] = useState<PostView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [reload, setReload] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let active = true;
    setPosts(null);
    setError(null);
    api.myPosts(filter === "all" ? undefined : filter).then((r) => {
      if (active) setPosts(r.posts);
    }).catch((e) => {
      if (active) setError(errorMessage(e));
    });
    return () => { active = false; };
  }, [api, filter, reload]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  function refresh() {
    setNow(Date.now());
    setPosts(null);
    setError(null);
    setReload((version) => version + 1);
  }

  async function act(id: string, fn: () => Promise<unknown>) {
    setBusy(id);
    setError(null);
    try {
      await fn();
      refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="cs cs--posts">
      <h1 className="page-title">Your posts</h1>
      <div className="cs-track" role="group" aria-label="Post filters">
        {FILTERS.map((f) => <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => { if (filter !== f.id) { setPosts(null); setError(null); setFilter(f.id); } }} className={filter === f.id ? "cs-chip is-on" : "cs-chip"}>{f.label}</button>)}
      </div>
      <button type="button" className="cs-btn cs-btn--sm" onClick={refresh} disabled={posts === null && !error}>Refresh posts</button>
      {error && <CsNotice tone="error">{error}</CsNotice>}
      {posts === null && !error && <p className="cs-empty" aria-busy="true">Loading…</p>}
      {posts?.length === 0 && <p className="cs-empty">Nothing here yet. <StudioLink href="/studio/new">Create a post</StudioLink></p>}
      {posts?.map((p) => {
        const cover = p.media.coverUrl ?? p.media.images[0];
        const status = STATUS[p.status] ?? { label: p.status, cls: "" };
        const TypeIcon = TYPE_ICON[p.type] ?? FileText;
        const access = p.access !== "free" ? ` · ${p.access === "members" ? "Members" : ugx(p.priceUgx)}` : "";
        const working = busy === p.id;
        const primary = p.status === "published"
          ? <StudioLink href={`/post/${p.id}`} className="cs-btn cs-btn--gold"><Eye aria-hidden />View</StudioLink>
          : p.status === "draft" || p.status === "scheduled"
            ? <button type="button" disabled={working} onClick={() => void act(p.id, () => api.publishPost(p.id))} className="cs-btn cs-btn--gold"><Send aria-hidden />{p.status === "scheduled" ? "Post now" : "Post"}</button>
            : null;
        const remove = p.status !== "removed"
          ? <button type="button" disabled={working} onClick={() => { if (window.confirm("Delete this post?")) void act(p.id, () => api.deletePost(p.id)); }} className="cs-btn cs-btn--danger"><Trash2 aria-hidden />Delete</button>
          : null;
        return (
          <article key={p.id} className="cs-card cs-post">
            <div className="cs-post-top">
              {cover ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={cover} alt="" className="cs-thumb" /> : <span className="cs-thumb cs-thumb--type"><TypeIcon aria-hidden /><small>{p.type}</small></span>}
              <div className="cs-post-copy">
                <div className="cs-post-head">
                  <p className="cs-post-cap">{p.caption || <em>No caption</em>}</p>
                  <span className={`cs-pill${status.cls}`}>{status.label}</span>
                </div>
                <p className="cs-post-meta">
                  {p.status === "published"
                    ? <>{compactNumber(p.counts.views)} views · {compactNumber(p.counts.likes)} likes<br />{compactNumber(p.counts.comments)} comments · {timeAgo(p.publishedAt)}{access}</>
                    : p.status === "scheduled" ? `${postScheduleDetail(p.scheduledAt, now)}${access}` : `Saved ${timeAgo(p.createdAt)} ago${access}`}
                </p>
              </div>
            </div>
            {p.removedReason && p.status === "removed" && <p className="cs-note cs-note--danger">{p.removedReason}</p>}
            {p.status === "review" && <p className="cs-note">Waiting for Peebee to check it.</p>}
            {(remove || primary) && <div className="cs-pair">{remove}{primary}</div>}
          </article>
        );
      })}
    </div>
  );
}
