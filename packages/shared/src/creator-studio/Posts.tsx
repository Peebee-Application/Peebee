"use client";

import type { PostStatus, PostView } from "../index.js";
import { BarChart3, Crown, Eye, FileText, Images, Lock, Music, Play, Send, Trash2, Video } from "lucide-react";
import { useEffect, useState } from "react";
import { CsConfirm, CsNotice } from "./kit.js";
import { useStudio, StudioLink } from "./runtime.js";
import { friendlyErrorMessage as errorMessage } from "../api-client.js";
import { compactNumber, timeAgo, ugx } from "./format.js";
import { postScheduleDetail } from "./post-schedule.js";

const FILTERS: Array<{ id: PostStatus | "all"; label: string }> = [
  { id: "all", label: "All" },
  { id: "published", label: "Published" },
  { id: "draft", label: "Drafts" },
  { id: "scheduled", label: "Scheduled" },
  { id: "review", label: "In review" },
  { id: "removed", label: "Removed" },
];
const STATUS: Record<string, { label: string; cls: string }> = {
  published: { label: "Published", cls: " cs-pill--ok" },
  draft: { label: "Draft", cls: " cs-pill--muted" },
  scheduled: { label: "Scheduled", cls: "" },
  review: { label: "In review", cls: " cs-pill--blue" },
  removed: { label: "Removed", cls: " cs-pill--red" },
};
const TYPE_ICON: Record<string, typeof FileText> = { video: Video, live: Video, audio: Music, poll: BarChart3, images: Images, carousel: Images, image: Images, text: FileText };

/** Your posts (Screens 15–20): scrollable pill filters with counts, thumbnail cards with play overlay, and delete confirm dialog. */
export default function MyPostsPage() {
  const { api } = useStudio();
  const [filter, setFilter] = useState<PostStatus | "all">("all");
  const [allPosts, setAllPosts] = useState<PostView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PostView | null>(null);

  const [reload, setReload] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let active = true;
    setError(null);
    api.myPosts().then((r) => {
      if (active) setAllPosts(r.posts);
    }).catch((e) => {
      if (active) setError(errorMessage(e));
    });
    return () => { active = false; };
  }, [api, reload]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  function refresh() {
    setNow(Date.now());
    setError(null);
    setReload((version) => version + 1);
  }

  async function act(id: string, fn: () => Promise<unknown>) {
    setBusy(id);
    setError(null);
    try {
      await fn();
      setPendingDelete(null);
      refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const countFor = (id: PostStatus | "all") => {
    if (!allPosts) return null;
    if (id === "all") return allPosts.length;
    return allPosts.filter((p) => p.status === id).length;
  };
  const posts = allPosts ? (filter === "all" ? allPosts : allPosts.filter((p) => p.status === filter)) : null;

  return (
    <div className="cs cs--posts">
      <h1 className="page-title">Your posts</h1>
      <div className="cs-pills-row filter-bar" role="tablist" aria-label="Post filters">
        {FILTERS.map((f) => {
          const count = countFor(f.id);
          const on = filter === f.id;
          return (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={on}
              data-active={on ? "true" : undefined}
              onClick={() => setFilter(f.id)}
              className={on ? "cs-pill-tab is-on" : "cs-pill-tab"}
            >
              {f.label}{count !== null && count > 0 && <span>{count}</span>}
            </button>
          );
        })}
      </div>
      {error && <CsNotice tone="error">{error}</CsNotice>}
      {posts === null && !error && <p className="cs-empty" aria-busy="true">Loading…</p>}
      {posts?.length === 0 && (
        <div className="cs-empty-card">
          <span className="cs-empty-ico" aria-hidden><FileText /></span>
          <b>Nothing here</b>
          <StudioLink href="/studio/new" className="cs-btn cs-btn--gold cs-btn--sm">Create a post</StudioLink>
        </div>
      )}
      {posts?.map((p) => {
        const cover = p.media.coverUrl ?? p.media.images[0];
        const status = STATUS[p.status] ?? { label: p.status, cls: "" };
        const TypeIcon = TYPE_ICON[p.type] ?? FileText;
        const isVideo = p.type === "video" || p.type === "live";
        const working = busy === p.id;
        const primary = p.status === "published"
          ? <StudioLink href={`/post/${p.id}`} className="cs-btn cs-btn--outline cs-btn--sm"><Eye aria-hidden />View</StudioLink>
          : p.status === "draft" || p.status === "scheduled"
            ? <button type="button" disabled={working} onClick={() => void act(p.id, () => api.publishPost(p.id))} className="cs-btn cs-btn--gold cs-btn--sm"><Send aria-hidden />{p.status === "scheduled" ? "Post now" : "Post"}</button>
            : null;
        const remove = p.status !== "removed"
          ? <button type="button" aria-label="Delete post" disabled={working} onClick={() => setPendingDelete(p)} className="cs-btn cs-btn--icon-sq"><Trash2 aria-hidden /></button>
          : null;
        return (
          <article key={p.id} className="cs-card cs-post">
            <div className="cs-post-top">
              {cover ? (
                <span className="cs-thumb-wrap">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={cover} alt="" className="cs-thumb" />
                  {isVideo && <span className="cs-thumb-play" aria-hidden><Play fill="currentColor" /></span>}
                </span>
              ) : (
                <span className="cs-thumb cs-thumb--type"><TypeIcon aria-hidden /></span>
              )}
              <div className="cs-post-copy">
                <p className="cs-post-cap">{p.caption || <em>No caption</em>}</p>
                <p className="cs-post-meta">
                  {p.status === "published"
                    ? `${compactNumber(p.counts.views)} views · ${compactNumber(p.counts.likes)} likes · ${timeAgo(p.publishedAt)}`
                    : p.status === "scheduled" ? postScheduleDetail(p.scheduledAt, now) : `Saved ${timeAgo(p.createdAt)} ago`}
                </p>
                <div className="cs-post-badges">
                  <span className={`cs-pill${status.cls}`}>{status.label}</span>
                  {p.access === "members" && <span className="cs-pill"><Crown aria-hidden />Members</span>}
                  {p.access === "pay_per_view" && <span className="cs-pill"><Lock aria-hidden />{ugx(p.priceUgx)}</span>}
                </div>
              </div>
            </div>
            {p.status === "review" && <p className="cs-post-banner">Peebee is checking it</p>}
            {p.removedReason && p.status === "removed" && <p className="cs-post-banner cs-post-banner--danger">{p.removedReason}</p>}
            {(remove || primary) && <div className="cs-post-acts">{remove}{primary}</div>}
          </article>
        );
      })}

      <CsConfirm
        open={!!pendingDelete}
        onClose={() => setPendingDelete(null)}
        icon={<Trash2 />}
        tone="danger"
        title="Delete this post?"
        body={pendingDelete?.caption || "This post will be removed."}
        cancelLabel="Cancel"
        confirmLabel="Delete"
        busy={!!pendingDelete && busy === pendingDelete.id}
        onConfirm={() => { if (pendingDelete) void act(pendingDelete.id, () => api.deletePost(pendingDelete.id)); }}
      />
    </div>
  );
}
