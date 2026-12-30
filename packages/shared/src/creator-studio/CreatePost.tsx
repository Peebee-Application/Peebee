"use client";

import type { AttachedItem, PostType, PublisherView, TierView, VideoAssetView } from "../index.js";
import { AlignLeft, AudioLines, BarChart3, CalendarClock, ChevronRight, Clapperboard, Crown, FileEdit, Film, Globe, Images, Image as ImageIcon, ImagePlus, LayoutGrid, Lock, Plus, Radio, Send, Sparkles, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { OpenChannel } from "./OpenChannel.js";
import { CsArea, CsField, CsLoading, CsNotice, CsRange, CsSwitch } from "./kit.js";
import { useMyChannel } from "./useMyChannel.js";
import { VideoPicker } from "./VideoPicker.js";
import { isVideoPreparing } from "./video-preparation.js";
import { AttachPicker, AttachRow, toAttachmentRefs } from "./AttachPicker.js";
import { useStudio, useStudioNavAction, StudioLink } from "./runtime.js";
import { friendlyErrorMessage as errorMessage } from "../api-client.js";
import { ugx } from "./format.js";
import { Select } from "@peebee/shared/select";

const TYPE_META: Record<PostType, { label: string; icon: typeof Film }> = {
  video: { label: "Video", icon: Film },
  image: { label: "Picture", icon: ImageIcon },
  carousel: { label: "Carousel", icon: Images },
  text: { label: "Text & poll", icon: AlignLeft },
  audio: { label: "Audio", icon: AudioLines },
  live: { label: "Live", icon: Radio },
};

const KIND_LABEL: Record<string, string> = { channel: "My channel", personal: "Me", store: "Store", restaurant: "Restaurant", learn: "School", driver: "Driver" };

/** Create a post (Screens 06–12). */
export default function NewPostPage() {
  const { api, uploadAudio, uploadPicture, provider, publicHref } = useStudio();
  const router = useRouter();
  const { channel, config, identities, loading, reload } = useMyChannel();
  const [identityKey, setIdentityKey] = useState<string>("");
  const query = () => (typeof window === "undefined" ? null : new URLSearchParams(window.location.search));
  const [type, setType] = useState<PostType>(() => (query()?.get("type") === "video" ? "video" : "image"));
  const [caption, setCaption] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [tagOpen, setTagOpen] = useState(false);
  const [images, setImages] = useState<Array<{ path: string; url: string }>>([]);
  const [audio, setAudio] = useState<{ path: string; url: string; name: string } | null>(null);
  const [video, setVideo] = useState<VideoAssetView | null>(null);
  const [cover, setCover] = useState<{ path: string; url: string } | null>(null);
  const [pollOn, setPollOn] = useState(false);
  const [pollQuestion, setPollQuestion] = useState("");
  const [pollOptions, setPollOptions] = useState(["", ""]);
  const [access, setAccess] = useState<"free" | "members" | "pay_per_view">("free");
  const [price, setPrice] = useState(2000);
  const [preview, setPreview] = useState(15);
  const [minTier, setMinTier] = useState("");
  const [tiers, setTiers] = useState<TierView[]>([]);
  const [toChannel, setToChannel] = useState(true);
  const [toSpotlight, setToSpotlight] = useState(true);
  const [schedule, setSchedule] = useState(false);
  const [scheduledAt, setScheduledAt] = useState("");
  const [premiere, setPremiere] = useState(false);
  const [premiereAt, setPremiereAt] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attached, setAttached] = useState<AttachedItem[]>([]);
  const [attachOpen, setAttachOpen] = useState(() => query()?.get("type") === "video" && query()?.get("attach") === "1");
  const submitRef = useRef<() => void>(() => undefined);

  const pub = config?.publishing;
  const usable: PublisherView[] = useMemo(
    () => identities.filter((i) => (i.type === "personal" ? pub?.personalPosting : pub?.publishers.includes(i.type))),
    [identities, pub],
  );
  const identity = usable.find((i) => `${i.type}:${i.id}` === identityKey) ?? usable[0] ?? null;
  const isChannel = identity?.type === "channel";
  const allowedTypes: PostType[] = ((pub?.postTypes ?? []) as PostType[]).filter((t) => t !== "live");
  const money = config?.monetization;
  const canLock = isChannel && !!money?.enabled && (money.memberships || money.payPerView) && type !== "live";

  useEffect(() => { if (usable.length && !identityKey) setIdentityKey(`${usable[0]!.type}:${usable[0]!.id}`); }, [usable, identityKey]);
  useEffect(() => { if (allowedTypes.length && !allowedTypes.includes(type)) setType(allowedTypes[0]!); }, [allowedTypes, type]);
  useEffect(() => { if (isChannel && money?.memberships) api.myTiers().then((r) => setTiers(r.tiers.filter((t) => t.active !== false))).catch(() => undefined); }, [isChannel, money?.memberships]);
  useEffect(() => { if (!isChannel) { setAccess("free"); setToChannel(false); } else setToChannel(true); }, [isChannel]);

  const pollOk = !pollOn || pollOptions.filter((o) => o.trim()).length >= 2;
  const mediaOk =
    type === "video" ? !!video && (video.status === "ready" || schedule) && (access === "free" || video.visibility === "protected")
    : type === "image" ? images.length === 1
    : type === "carousel" ? images.length >= 2
    : type === "audio" ? !!audio
    : caption.trim().length > 0 || (pollOn && pollOk);
  const priceOk = access !== "pay_per_view" || (money && price >= money.minPayPerViewUgx && price <= money.maxPayPerViewUgx);
  const scheduleOk = !schedule || (scheduledAt !== "" && new Date(scheduledAt).getTime() > Date.now());
  const premiereOn = premiere && type === "video" && !!config?.live?.premieresEnabled;
  const premiereOk = !premiereOn || premiereAt !== "";
  const canPublish = busy === null && !!identity && mediaOk && pollOk && priceOk && scheduleOk && premiereOk;
  const ctaLabel = busy === "publish" ? "Posting…" : premiereOn ? "Set the premiere" : schedule ? "Schedule" : "Post";

  const inNav = useStudioNavAction(!loading && !!config && !!identity ? { label: ctaLabel, icon: premiereOn ? Clapperboard : Send, busy: busy === "publish", disabled: !canPublish, onClick: () => submitRef.current() } : null);

  if (loading) return <CsLoading />;
  if (!config) return null;
  if (!channel && usable.length === 0) return <OpenChannel config={config} onOpened={reload} />;
  if (!identity) return <CsNotice tone="info">Posting is not available for you right now.</CsNotice>;

  function addTag() {
    const clean = tagInput.trim().replace(/^#+/, "").replace(/\s+/g, "");
    if (clean && !tags.includes(clean)) setTags((prev) => [...prev, clean]);
    setTagInput("");
    setTagOpen(false);
  }

  async function addImages(files: FileList | null) {
    if (!files) return;
    setError(null);
    try {
      const max = type === "image" ? 1 : (pub?.maxCarouselImages ?? 10);
      const room = type === "image" ? 1 : Math.max(0, max - images.length);
      if (room <= 0) return;
      const picked: Array<{ path: string; url: string }> = [];
      for (const f of Array.from(files).slice(0, room)) picked.push(await uploadPicture(f));
      setImages((prev) => (type === "image" ? picked.slice(0, 1) : [...prev, ...picked].slice(0, max)));
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function submit(publish: boolean) {
    if (!identity) return;
    setBusy(publish ? "publish" : "draft");
    setError(null);
    try {
      const wantsPremiere = publish && premiereOn;
      const { post } = await api.createPost({
        publisherType: identity.type,
        publisherId: identity.id,
        type,
        caption: caption.trim() || undefined,
        tags,
        images: type === "image" || type === "carousel" ? images.map((i) => i.path) : undefined,
        audioPath: type === "audio" ? audio?.path : undefined,
        videoAssetId: type === "video" ? video?.id : undefined,
        coverPath: type === "video" || type === "audio" ? cover?.path ?? null : null,
        poll: type === "text" && pollOn ? { question: pollQuestion.trim() || undefined, options: pollOptions.map((o) => o.trim()).filter(Boolean) } : null,
        access: canLock ? access : "free",
        priceUgx: access === "pay_per_view" ? price : undefined,
        previewSeconds: type === "video" && access !== "free" ? preview : undefined,
        minTierId: access === "members" && minTier ? minTier : null,
        toChannel: isChannel ? toChannel : false,
        toSpotlight,
        publish: wantsPremiere ? false : publish,
        scheduledAt: publish && schedule && !wantsPremiere ? new Date(scheduledAt).toISOString() : null,
      });
      if (type === "video" && attached.length) {
        try {
          await api.setPostAttachments(post.id, toAttachmentRefs(attached));
        } catch (err) {
          setError(`Your video is saved, but the items could not be attached. ${errorMessage(err)}`);
          return;
        }
      }
      if (wantsPremiere) {
        try {
          await api.createPremiere({ postId: post.id, startsAt: new Date(premiereAt).toISOString() });
        } catch (err) {
          setError(`Your video is saved as a draft, but the premiere could not be set up. ${errorMessage(err)}`);
          return;
        }
        if (provider) router.push("/studio/posts");
        else router.push(publicHref(`/post/${post.id}`));
        return;
      }
      router.push(post.status === "published" && !provider ? publicHref(`/post/${post.id}`) : "/studio/posts");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }
  submitRef.current = () => { if (canPublish) void submit(true); };

  const draftReady = busy === null && (type === "video" ? !!video : mediaOk);

  return (
    <div className="cs">
      <h1 className="page-title">Create a post</h1>

      {config.live?.enabled && (
        <StudioLink href="/live" className="cs-live-banner">
          <span className="cs-live-ico" aria-hidden><Radio /></span>
          <b>Go live now</b>
          <span className="cs-live-arrow" aria-hidden><ChevronRight /></span>
        </StudioLink>
      )}

      {!channel && <CsNotice tone="info">You are posting as yourself. <StudioLink href="/studio" className="font-bold underline">Open a channel</StudioLink> for followers, memberships and earnings.</CsNotice>}

      <div className="cs-type-grid" role="group" aria-label="What are you posting?">
        {allowedTypes.map((t) => {
          const Icon = TYPE_META[t].icon;
          const on = type === t;
          return (
            <button key={t} type="button" aria-pressed={on} onClick={() => { if (t !== type) { setType(t); setImages([]); } }} className={on ? "cs-type-card is-on" : "cs-type-card"}>
              <Icon aria-hidden />
              <span>{TYPE_META[t].label}</span>
            </button>
          );
        })}
      </div>

      {type === "video" && (
        <div className="space-y-3">
          <VideoPicker protectedPlayback={canLock && access !== "free"} asset={video} onAsset={setVideo} />
          <AttachRow items={attached} onOpen={() => setAttachOpen(true)} />
          <AttachPicker open={attachOpen} onClose={() => setAttachOpen(false)} value={attached} max={config.attachments?.maxStreamAttachments} onAttach={setAttached} />
        </div>
      )}

      {(type === "image" || type === "carousel") && (
        <div className="space-y-2">
          <div className="cs-upload-grid">
            {images.map((im, i) => (
              <div key={im.path} className="cs-upload-tile">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={im.url} alt={`Picture ${i + 1}`} />
                {type === "carousel" && <span className="cs-upload-num">{i + 1}</span>}
                <button type="button" aria-label={`Remove picture ${i + 1}`} onClick={() => setImages((prev) => prev.filter((x) => x.path !== im.path))} className="cs-upload-del"><X className="h-3.5 w-3.5" /></button>
              </div>
            ))}
            {(type === "image" ? images.length < 1 : images.length < (pub?.maxCarouselImages ?? 10)) && (
              <label className="cs-upload-add">
                <ImagePlus aria-hidden />
                <span>{type === "image" ? "Add photo" : `Add\n${images.length} / ${pub?.maxCarouselImages ?? 10}`}</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" multiple={type === "carousel"} className="sr-only-cs" onChange={(e) => { void addImages(e.target.files); e.target.value = ""; }} />
              </label>
            )}
          </div>
          {type === "carousel" && images.length < 2 && <p className="cs-muted">Add at least 2 pictures for a carousel.</p>}
        </div>
      )}

      {type === "audio" && (
        <div className="space-y-2">
          {audio ? (
            <div className="cs-audio-row">
              <span className="cs-h-ico" aria-hidden><AudioLines /></span>
              <div><b>{audio.name}</b><small>Audio ready</small></div>
              <label className="cs-btn cs-btn--outline cs-btn--sm cursor-pointer">
                Change
                <input type="file" accept="audio/*" className="sr-only-cs" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { setError(null); setAudio({ ...(await uploadAudio(f)), name: f.name }); } catch (err) { setError(errorMessage(err)); } e.target.value = ""; }} />
              </label>
            </div>
          ) : (
            <label className="cs-btn cs-btn--outline cs-full cursor-pointer">
              <AudioLines aria-hidden />Choose an audio file
              <input type="file" accept="audio/*" className="sr-only-cs" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { setError(null); setAudio({ ...(await uploadAudio(f)), name: f.name }); } catch (err) { setError(errorMessage(err)); } e.target.value = ""; }} />
            </label>
          )}
          <p className="cs-muted">Up to {pub?.maxAudioMb ?? 25} MB.</p>
        </div>
      )}

      {type === "text" && (
        <div className="space-y-3">
          <CsSwitch icon={<BarChart3 />} label="Add a poll" checked={pollOn} onChange={setPollOn} />
          {pollOn && (
            <div className="space-y-2">
              <CsField id="np-q" label="Question" value={pollQuestion} onChange={setPollQuestion} maxLength={200} placeholder="Ask a question…" />
              {pollOptions.map((o, i) => (
                <div key={i} className="cs-box field-box">
                  <span className="cs-pre">{i + 1}</span>
                  <input id={`np-o${i}`} aria-label={`Option ${i + 1}`} value={o} onChange={(e) => setPollOptions((prev) => prev.map((x, j) => (j === i ? e.target.value : x)))} maxLength={80} placeholder={`Option ${i + 1}`} />
                  {pollOptions.length > 2 && <button type="button" aria-label={`Remove option ${i + 1}`} onClick={() => setPollOptions((prev) => prev.filter((_, j) => j !== i))} className="cs-suf text-ink-500"><X className="h-4 w-4" /></button>}
                </div>
              ))}
              {pollOptions.length < (pub?.maxPollOptions ?? 4) && (
                <button type="button" onClick={() => setPollOptions((p) => [...p, ""])} className="cs-btn cs-btn--outline cs-full"><Plus aria-hidden />Add an option</button>
              )}
            </div>
          )}
        </div>
      )}

      <CsArea id="np-caption" label={type === "text" ? "Your message" : "Caption"} value={caption} onChange={setCaption} maxLength={pub?.maxCaptionChars ?? 2200} rows={type === "text" ? 4 : 3} placeholder="Say something about this post…" />

      {usable.length > 1 && (
        <label className="cs-field">
          <span className="cs-label">Post as</span>
          <span className="cs-box field-box">
            <span className="cs-pre" aria-hidden><Clapperboard /></span>
            <Select sizing="stretch" value={`${identity.type}:${identity.id}`} onValueChange={setIdentityKey} className="h-12 w-full text-sm font-bold text-ink outline-none">
              {usable.map((i) => <option key={`${i.type}:${i.id}`} value={`${i.type}:${i.id}`}>{KIND_LABEL[i.type]} · {i.name}</option>)}
            </Select>
          </span>
        </label>
      )}

      {canLock && (
        <div className="space-y-3">
          <p className="cs-label mb-0">Who can watch?</p>
          <div className="cs-opts cs-opts--3" role="group" aria-label="Who can watch">
            <button type="button" aria-pressed={access === "free"} onClick={() => setAccess("free")} className={access === "free" ? "cs-opt cs-opt--stack is-on" : "cs-opt cs-opt--stack"}>
              <span className="cs-opt-ico" aria-hidden><Globe /></span><span>Everyone</span>
            </button>
            {money?.memberships && (
              <button type="button" aria-pressed={access === "members"} onClick={() => setAccess("members")} className={access === "members" ? "cs-opt cs-opt--stack is-on" : "cs-opt cs-opt--stack"}>
                <span className="cs-opt-ico" aria-hidden><Crown /></span><span>Members</span>
              </button>
            )}
            {money?.payPerView && (
              <button type="button" aria-pressed={access === "pay_per_view"} onClick={() => setAccess("pay_per_view")} className={access === "pay_per_view" ? "cs-opt cs-opt--stack is-on" : "cs-opt cs-opt--stack"}>
                <span className="cs-opt-ico" aria-hidden><Lock /></span><span>Pay per view</span>
              </button>
            )}
          </div>
          {access === "pay_per_view" && money && (
            <CsRange
              id="np-price"
              label="Price"
              value={price}
              display={ugx(price)}
              min={money.minPayPerViewUgx}
              max={money.maxPayPerViewUgx}
              step={500}
              minLabel={ugx(money.minPayPerViewUgx)}
              maxLabel={ugx(money.maxPayPerViewUgx)}
              onChange={setPrice}
            />
          )}
          {access === "members" && (
            tiers.length === 0
              ? <CsNotice tone="info">Create a membership tier first. <StudioLink href="/studio/members" className="font-bold underline">Set up memberships</StudioLink></CsNotice>
              : (
                <label className="cs-field">
                  <span className="cs-label">Lowest tier</span>
                  <span className="cs-box field-box">
                    <span className="cs-pre" aria-hidden><Crown /></span>
                    <Select sizing="stretch" value={minTier} onValueChange={setMinTier} className="h-12 w-full text-sm font-bold text-ink outline-none">
                      <option value="">Any member</option>
                      {tiers.map((t) => <option key={t.id} value={t.id}>{t.name} · {ugx(t.priceUgx)}</option>)}
                    </Select>
                  </span>
                </label>
              )
          )}
          {access !== "free" && type === "video" && (money?.maxPreviewSeconds ?? 0) > 0 && (
            <CsRange
              id="np-preview"
              label="Free preview"
              value={preview}
              display={`${preview} s`}
              min={0}
              max={money!.maxPreviewSeconds}
              step={5}
              minLabel="0 s"
              maxLabel={`${money!.maxPreviewSeconds} s`}
              onChange={setPreview}
            />
          )}
        </div>
      )}

      <div className="space-y-2">
        <p className="cs-label mb-0">Where should it show?</p>
        <div className="cs-switches">
          {isChannel && <CsSwitch icon={<LayoutGrid />} label="Channel page" checked={toChannel} onChange={setToChannel} />}
          <CsSwitch icon={<Sparkles />} label="Spotlight" checked={toSpotlight} onChange={setToSpotlight} />
          {type === "video" && config.live?.premieresEnabled && (
            <CsSwitch icon={<Clapperboard />} iconTone="blue" label="Premiere" checked={premiere} onChange={(v) => { setPremiere(v); if (v) setSchedule(false); }} />
          )}
          {pub?.schedulingEnabled && !premiereOn && (
            <CsSwitch icon={<CalendarClock />} label="Schedule for later" checked={schedule} onChange={setSchedule} />
          )}
        </div>
        {premiere && (
          <div className="space-y-2 pt-1">
            <CsField id="np-premiere" label="Premieres at" type="datetime-local" value={premiereAt} onChange={setPremiereAt} />
            <p className="cs-post-banner">Countdown and reminders on</p>
          </div>
        )}
        {schedule && !premiereOn && (
          <div className="pt-1">
            <CsField id="np-when" label="Publish at" type="datetime-local" value={scheduledAt} onChange={setScheduledAt} />
          </div>
        )}
        {config.moderationMode === "before" && <p className="cs-muted">New posts are checked by Peebee before they show.</p>}
      </div>

      <div className="space-y-2">
        <p className="cs-label mb-0">Tags</p>
        <div className="cs-tags-row">
          {tags.map((t) => (
            <span key={t} className="cs-tag-pill">
              #{t}
              <button type="button" aria-label={`Remove tag ${t}`} onClick={() => setTags((p) => p.filter((x) => x !== t))}><X className="h-3.5 w-3.5" /></button>
            </span>
          ))}
          {tagOpen ? (
            <form onSubmit={(e) => { e.preventDefault(); addTag(); }} className="cs-box field-box min-h-[36px] rounded-full px-3">
              <input autoFocus value={tagInput} onChange={(e) => setTagInput(e.target.value)} onBlur={addTag} placeholder="tag" className="h-8 w-24 text-sm" />
            </form>
          ) : (
            <button type="button" onClick={() => setTagOpen(true)} className="cs-tag-add"><Plus className="h-3.5 w-3.5" aria-hidden />Add</button>
          )}
        </div>
      </div>

      {(type === "video" || type === "audio") && (
        <div className="space-y-2">
          <p className="cs-label mb-0">Cover picture</p>
          <div className="cs-cover-row">
            {cover && /* eslint-disable-next-line @next/next/no-img-element */ <img src={cover.url} alt="Cover" />}
            <label className="cs-btn cs-btn--outline cs-btn--sm cursor-pointer">
              <ImagePlus aria-hidden />{cover ? "Change" : "Add cover"}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only-cs" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { try { setCover(await uploadPicture(f)); } catch (err) { setError(errorMessage(err)); } } }} />
            </label>
          </div>
        </div>
      )}

      {error && <CsNotice tone="error">{error}</CsNotice>}
      {type === "video" && video && isVideoPreparing(video.status) && <p className="cs-muted text-center">You can post as soon as your video is ready, or save a draft now.</p>}

      <div className={inNav ? "pt-1" : "cs-pair pt-1"}>
        <button type="button" disabled={!draftReady} onClick={() => void submit(false)} className="cs-btn cs-btn--outline cs-full">
          <FileEdit aria-hidden />{busy === "draft" ? "Saving…" : "Save draft"}
        </button>
        {!inNav && (
          <button type="button" disabled={!canPublish} onClick={() => void submit(true)} className="cs-btn cs-btn--gold cs-full">
            {premiereOn ? <Clapperboard aria-hidden /> : <Send aria-hidden />}{ctaLabel}
          </button>
        )}
      </div>
    </div>
  );
}
