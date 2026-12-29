"use client";

import type { WalletContact } from "@peebee/shared";
import { startQrCamera, type QrCameraHandle } from "@peebee/shared/qr";
import { Check, Heart, Plus, QrCode, ScrollText, Share2, UserPlus, UsersRound } from "lucide-react";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { api, getStoredToken } from "../../lib/api";
import { shareLink } from "../../lib/channels";
import { ClarionWebSurface } from "../../lib/clarion-web-surface";
import { useRegisterNavBack, useRegisterNavPrimaryAction, type NavPrimaryAction } from "../../lib/nav-primary-action";
import { useRegisterClarionHeader } from "./clarion-header-context";
import { OCCASION_LIST } from "./celebrations/types";
import { openCustomerPractice } from "../../lib/practice/mode";
import { ClarionBirthdayReminders } from "./ClarionBirthdayReminders";
import { useClarionSingleView } from "./clarion-single-view";
import { scrollToTop } from "./circles/controls";
import {
  CommentsSideDrawer, GuestbookScreen, PostUpdateSheet, UpdatesScreen,
} from "./celebrations/gift-social";
import {
  CelebrationEmptyState, CelebrationLoadingState, CelebrationsHomeScreen,
} from "./celebrations/home-detail";
import {
  CelebrationSettingsScreen, CheckInRosterScreen, CheckInScanScreen, CheckInStaffSheet,
  CreateCelebrationWizard, DraftCreatedScreen, GiftsReceivedScreen, GuestListScreen,
  InviteGuestsSheet, InviteReadySheet, ManageCelebrationHub,
  type HostSub, type InviteGuestPayload, type NewCelebrationInput,
} from "./celebrations/host-flows";
import {
  formatKampalaDate, type CelebrationCardVM, type GuestVM, type OccasionKey, type VenueVisibility,
} from "./celebrations/types";
import "./circles/cc.css";
import "./celebrations/cb.css";

type EventSummary = {
  id: string;
  template: "birthday" | "wedding";
  title: string;
  starts_at: string;
  status: string;
  occasion?: OccasionKey;
};

type Content = {
  entries: { id: string; kind: "update" | "comment"; text: string; hidden: number; name: string | null }[];
  wishes: { guest_id: string; name: string; text: string; hidden: number }[];
};

type EventDetail = {
  checkInStaff?: { id: string; name: string }[];
  birthdayReminderReady: boolean;
  birthdayReminderEnabled: boolean;
  giftsReady: boolean;
  giftsEnabled: boolean;
  gifts: { id: string; name: string; amount_ugx: number; created_at: string }[];
  giftSummary?: { count: number; totalUgx: number } | null;
  profile: { occasion: OccasionKey; story: string } | null;
  owner: boolean;
  contentReady: boolean;
  event: EventSummary & { venue: string | null };
  guests: { id: string; name: string; status: string; invite_version: number; checked_in_at: string | null }[];
  wishes: { name: string; text: string }[];
  preview: { title: string; venue: null; attendees: null; guestState: string };
};

async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const token = getStoredToken();
  if (!token) throw new Error("Sign in to manage a Celebration.");
  const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000"}/v1${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(response.status === 404 ? "Celebrations are not available yet." : "Could not complete that action.");
  }
  return response.json() as Promise<T>;
}

/** Convert local Date to ISO string in EAT (+03:00) preserving chosen wall-clock date/hour. */
function toEatIso(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  const h = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  return new Date(`${y}-${m}-${d}T${h}:${min}:00+03:00`).toISOString();
}

export function ClarionCelebrationsLive({ query = "" }: { query?: string } = {}) {
  const web = useContext(ClarionWebSurface);
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [occasionFilter, setOccasionFilter] = useState<"all" | OccasionKey>("all");
  const [profilesReady, setProfilesReady] = useState(false);
  const [selected, setSelected] = useState("");
  const [sub, setSub] = useState<HostSub>("hub");
  const detailRequest = useRef(0);
  const actionLock = useRef(false);
  const [detail, setDetail] = useState<EventDetail | null>(null);
  const [content, setContent] = useState<Content | null>(null);

  // Sheets & drawers
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteReadyOpen, setInviteReadyOpen] = useState(false);
  const [lastInvitedName, setLastInvitedName] = useState("");
  const [link, setLink] = useState("");
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [postUpdateOpen, setPostUpdateOpen] = useState(false);
  const [updateDraft, setUpdateDraft] = useState("");
  const [notifyGuests, setNotifyGuests] = useState(true);
  const [staffOpen, setStaffOpen] = useState(false);
  const [contacts, setContacts] = useState<WalletContact[]>([]);
  const [contactsLoading, setContactsLoading] = useState(false);
  const [contactsError, setContactsError] = useState(false);
  const [staffId, setStaffId] = useState("");

  // Check-in camera & pass text
  const [passText, setPassText] = useState("");
  const [scanError, setScanError] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const scanHandlerRef = useRef<(raw: string) => void>(() => {});

  // Local settings preferences (venue visibility & RSVP alerts)
  const [venueVisibility, setVenueVisibility] = useState<VenueVisibility>("after_rsvp");
  const [notifyRsvp, setNotifyRsvp] = useState(true);

  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await request<{ events: EventSummary[]; profilesReady: boolean }>("/clarion/celebrations");
      setEvents(result.events);
      setProfilesReady(result.profilesReady);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load Celebrations.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDetail = useCallback(async (eventId: string) => {
    const generation = ++detailRequest.current;
    const next = await request<EventDetail>(`/clarion/celebrations/${encodeURIComponent(eventId)}`);
    if (generation === detailRequest.current) setDetail(next);
  }, []);

  const loadContent = useCallback(async (eventId: string) => {
    setContent(await request<Content>(`/clarion/celebrations/${encodeURIComponent(eventId)}/content`));
  }, []);

  const loadContacts = useCallback(async () => {
    setContactsLoading(true);
    setContactsError(false);
    try {
      const r = await api.getWalletContacts();
      setContacts(r.contacts);
    } catch {
      setContactsError(true);
    } finally {
      setContactsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void request<{ events: EventSummary[]; profilesReady: boolean }>("/clarion/celebrations")
      .then((result) => {
        if (active) {
          setEvents(result.events);
          setProfilesReady(result.profilesReady);
          setLoading(false);
        }
      })
      .catch((e) => {
        if (active) {
          setError(e instanceof Error ? e.message : "Could not load Celebrations.");
          setLoading(false);
        }
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (sub !== "checkin" || !selected) return;
    let disposed = false;
    let handle: QrCameraHandle | null = null;
    if (!videoRef.current) return;
    void startQrCamera(videoRef.current, (raw) => {
      if (!disposed) scanHandlerRef.current(raw);
    })
      .then((cam) => {
        if (disposed) cam.stop();
        else handle = cam;
      })
      .catch(() => {
        if (!disposed) setScanError("Camera unavailable. Use the pass code field or roster instead.");
      });
    return () => {
      disposed = true;
      handle?.stop();
    };
  }, [sub, selected]);

  async function run(action: () => Promise<void>) {
    if (actionLock.current) return;
    actionLock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      actionLock.current = false;
      setBusy(false);
    }
  }

  async function handleCreate(input: NewCelebrationInput) {
    await run(async () => {
      const result = await request<{ id: string }>("/clarion/celebrations", "POST", {
        template: input.occasion === "birthday" ? "birthday" : "wedding",
        occasion: input.occasion,
        ...(profilesReady ? { story: input.story } : {}),
        title: input.title,
        startsAt: toEatIso(input.startsAt),
        venue: input.venue,
      });
      setCreating(false);
      await load();
      setSelected(result.id);
      setSub("draft_created");
      await loadDetail(result.id);
      setNotice("Draft created. Add guests, then publish.");
      scrollToTop();
    });
  }

  async function handleInvite(payload: InviteGuestPayload) {
    await run(async () => {
      const result = await request<{ link: string }>(`/clarion/celebrations/${selected}/invites`, "POST", {
        name: payload.name,
        ...(payload.savedContactId
          ? { savedContactId: payload.savedContactId }
          : payload.email
            ? { email: payload.email }
            : { phone: payload.phone }),
      });
      setLink(new URL(result.link, window.location.origin).toString());
      setLastInvitedName(payload.name);
      setInviteOpen(false);
      setInviteReadyOpen(true);
      setNotice("Invite link ready. It has not been sent.");
      await loadDetail(selected);
    });
  }

  async function handlePublish() {
    await run(async () => {
      await request(`/clarion/celebrations/${selected}/publish`, "POST");
      await loadDetail(selected);
      await load();
      setSub("hub");
      setNotice("Published privately. No invitations sent.");
    });
  }

  async function reissue(guest: GuestVM) {
    await run(async () => {
      const result = await request<{ link: string }>(`/clarion/celebrations/${selected}/guests/${guest.id}/reissue`, "POST");
      setLink(new URL(result.link, window.location.origin).toString());
      setLastInvitedName(guest.name);
      setInviteReadyOpen(true);
      await loadDetail(selected);
      setNotice("New link ready. The previous link and pass no longer work.");
    });
  }

  async function revoke(guest: GuestVM) {
    await run(async () => {
      await request(`/clarion/celebrations/${selected}/guests/${guest.id}/revoke`, "POST");
      await loadDetail(selected);
      setNotice("Invitation revoked.");
    });
  }

  async function shareInvite() {
    if (!link) return;
    const result = await shareLink("Private Peebee invitation", new URL(link).pathname + new URL(link).search);
    setNotice(
      result === "shared"
        ? "Share completed on this device. Delivery is not confirmed."
        : result === "copied"
          ? "Link copied. Invitation has not been sent."
          : "Sharing was cancelled or unavailable.",
    );
  }

  async function copyLink() {
    if (!link) return;
    await run(async () => {
      await navigator.clipboard.writeText(link);
      setNotice("Link copied. The invite has not been sent and no RSVP has been received.");
    });
  }

  async function admitPass(pass: string) {
    await run(async () => {
      const result = await request<{ result: string; name?: string }>(`/clarion/celebrations/${selected}/check-in`, "POST", { pass });
      setNotice(
        result.result === "admitted"
          ? `${result.name} admitted.`
          : result.result === "already_admitted"
            ? `${result.name} was already admitted.`
            : "Pass invalid or expired.",
      );
      setPassText("");
      await loadDetail(selected);
    });
  }

  useEffect(() => {
    scanHandlerRef.current = (raw: string) => {
      void admitPass(raw.trim());
    };
  });

  async function manualAdmit(guest: GuestVM) {
    await run(async () => {
      const result = await request<{ result: string; name?: string }>(`/clarion/celebrations/${selected}/check-in/manual`, "POST", {
        guestId: guest.id,
        version: guest.inviteVersion ?? 1,
      });
      setNotice(
        result.result === "admitted"
          ? `${result.name} admitted at the staffed desk.`
          : result.result === "already_admitted"
            ? `${result.name} was already admitted.`
            : "Admission refused. Refresh the roster.",
      );
      await loadDetail(selected);
    });
  }

  const navigateSub = (next: HostSub) => {
    setError("");
    setNotice("");
    setSub(next);
    scrollToTop();
    if ((next === "guestbook" || next === "updates") && selected) {
      setContent(null);
      void run(() => loadContent(selected));
    }
  };

  const openComments = () => {
    setCommentsOpen(true);
    if (selected) {
      setContent(null);
      void run(() => loadContent(selected));
    }
  };

  const openInviteSheet = () => {
    setInviteOpen(true);
    void loadContacts();
  };

  const openStaffSheet = () => {
    setStaffOpen(true);
    void loadContacts();
  };

  function closeCelebration() {
    if (actionLock.current) return;
    detailRequest.current++;
    setSelected("");
    setSub("hub");
    setDetail(null);
    setContent(null);
    setLink("");
    setNotice("");
    setError("");
    setStaffOpen(false);
    setInviteOpen(false);
    setInviteReadyOpen(false);
    setCommentsOpen(false);
    setPostUpdateOpen(false);
  }

  function handleBack() {
    if (inviteOpen) { setInviteOpen(false); return; }
    if (inviteReadyOpen) { setInviteReadyOpen(false); return; }
    if (commentsOpen) { setCommentsOpen(false); return; }
    if (postUpdateOpen) { setPostUpdateOpen(false); return; }
    if (staffOpen) { setStaffOpen(false); return; }
    if (selected && sub !== "hub") {
      setSub("hub");
      scrollToTop();
      return;
    }
    closeCelebration();
  }

  useClarionSingleView(!!selected || creating);
  useRegisterNavBack(!!selected && !creating, handleBack, 3);

  useRegisterClarionHeader(!web && !creating && !selected ? {
    tabs: [
      { id: "all", label: "All" },
      ...OCCASION_LIST.map((o) => ({ id: o.key, label: o.label, icon: <o.icon size={16} aria-hidden /> })),
    ],
    activeTab: occasionFilter,
    onSelectTab: (id) => setOccasionFilter(id as OccasionKey | "all"),
    createAction: { label: "Create celebration", onClick: () => { setError(""); setNotice(""); setCreating(true); } },
  } : null);

  let navAction: NavPrimaryAction | null = null;
  if (!web && !creating) {
    if (selected && detail) {
      if (inviteReadyOpen) {
        navAction = {
          tone: "gold",
          label: "Share",
          icon: Share2,
          onClick: () => void shareInvite(),
          companion: { label: "Copy link", onClick: () => void copyLink() },
        };
      } else if (postUpdateOpen) {
        navAction = {
          tone: "gold",
          label: "Post update",
          icon: ScrollText,
          disabled: busy || !updateDraft.trim(),
          busy,
          onClick: () =>
            void run(async () => {
              await request(`/clarion/celebrations/${selected}/updates`, "POST", { text: updateDraft.trim() });
              setUpdateDraft("");
              setPostUpdateOpen(false);
              await loadContent(selected);
              setNotice("Update posted.");
            }),
        };
      } else if (staffOpen) {
        navAction = {
          tone: "gold",
          label: "Grant access",
          icon: Check,
          disabled: busy || !staffId,
          busy,
          onClick: () =>
            void run(async () => {
              await request(`/clarion/celebrations/${selected}/staff`, "POST", { userId: staffId, allow: true });
              await loadDetail(selected);
              setStaffId("");
              setNotice("Check-in access granted.");
            }),
        };
      } else if (sub === "draft_created") {
        navAction = {
          tone: "gold",
          label: "Publish privately",
          icon: Heart,
          disabled: busy,
          busy,
          onClick: () => void handlePublish(),
          companion: { label: "Invite guests", disabled: busy, onClick: openInviteSheet },
        };
      } else if (sub === "hub") {
        if (detail.event.status === "draft" && detail.owner) {
          navAction = { tone: "gold", label: "Publish privately", icon: Heart, disabled: busy, busy, onClick: () => void handlePublish() };
        } else if (detail.event.status === "published") {
          navAction = detail.owner
            ? {
                tone: "gold",
                label: "Prepare invite",
                icon: UsersRound,
                disabled: busy,
                onClick: openInviteSheet,
                companion: { label: "Check-in", disabled: busy, onClick: () => navigateSub("checkin") },
              }
            : { tone: "gold", label: "Scan guest pass", icon: QrCode, disabled: busy, onClick: () => navigateSub("checkin") };
        }
      } else if (sub === "guests" && detail.owner && detail.event.status !== "cancelled") {
        navAction = { tone: "gold", label: "Prepare invite", icon: UserPlus, disabled: busy, onClick: openInviteSheet };
      } else if (sub === "checkin") {
        navAction = {
          tone: "gold",
          label: "Check pass",
          icon: QrCode,
          disabled: busy || !passText.trim(),
          busy,
          onClick: () => void admitPass(passText.trim()),
          companion: { label: "Roster", onClick: () => navigateSub("roster") },
        };
      } else if (sub === "roster") {
        navAction = { tone: "gold", label: "Scan pass", icon: QrCode, onClick: () => navigateSub("checkin") };
      } else if (sub === "updates" && detail.owner && detail.event.status === "published") {
        navAction = { tone: "gold", label: "Post update", icon: ScrollText, onClick: () => setPostUpdateOpen(true) };
      } else if (sub === "settings") {
        navAction = { tone: "gold", label: "Done", icon: Check, onClick: () => navigateSub("hub") };
      }
    }
  }
  useRegisterNavPrimaryAction(navAction, 2);

  if (creating) {
    return (
      <div className="celebration-live" data-clarion-immersive="">
        <CreateCelebrationWizard
          allowAllOccasions={profilesReady}
          allowStory={profilesReady}
          busy={busy}
          error={error}
          useNavActions={!web}
          onCancel={() => setCreating(false)}
          onSubmit={handleCreate}
        />
      </div>
    );
  }

  if (!selected) {
    const visibleEvents = events.filter((item) =>
      (occasionFilter === "all" || (item.occasion ?? item.template) === occasionFilter) &&
      item.title.toLowerCase().includes(query.trim().toLowerCase()),
    );
    const cards: CelebrationCardVM[] = visibleEvents.map((item) => ({
      id: item.id,
      title: item.title,
      occasion: item.occasion ?? item.template,
      schedule: formatKampalaDate(item.starts_at),
      status: item.status,
    }));

    return (
      <div className="celebration-live cc cc-root">
        {web && (
          <div className="cc-row">
            <div className="cc-sp" />
            <button type="button" className="cc-btn sm gold" style={{ width: "auto" }} onClick={() => setCreating(true)}>
              <Plus size={16} aria-hidden /> Create celebration
            </button>
          </div>
        )}
        <CelebrationsHomeScreen
          loading={loading}
          items={cards}
          showFilterChips={web}
          occasionFilter={occasionFilter}
          onOccasionFilter={setOccasionFilter}
          onOpen={(id) => {
            setSelected(id);
            setSub("hub");
            setDetail(null);
            setLink("");
            setError("");
            setNotice("");
            void loadDetail(id).catch((e) => setError(String(e)));
          }}
          remindersSlot={<ClarionBirthdayReminders />}
          emptySlot={
            <CelebrationEmptyState
              title={events.length ? "No matching celebrations" : "No celebrations yet"}
              sub={
                events.length
                  ? "Try a different occasion or search term."
                  : "Create a private celebration to invite loved ones, collect wishes, and manage check-in."
              }
              onCreate={() => setCreating(true)}
              onTryPractice={() => openCustomerPractice("/clarion/celebrations")}
            />
          }
        />
        {error && (
          <div className="cc-col g8">
            <div className="cc-err" role="alert">{error}</div>
            <button
              type="button"
              className="cc-btn"
              onClick={() => { setError(""); setLoading(true); void load(); }}
            >
              Try again
            </button>
          </div>
        )}
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="celebration-live cc cc-root" data-clarion-immersive="">
        {error ? (
          <div className="cc-card cc-col g12">
            <div className="cc-err" role="alert">{error}</div>
            <button
              type="button"
              className="cc-btn"
              onClick={() => { setError(""); void loadDetail(selected).catch((e) => setError(String(e))); }}
            >
              Try again
            </button>
          </div>
        ) : (
          <CelebrationLoadingState />
        )}
      </div>
    );
  }

  const occasion: OccasionKey = detail.profile?.occasion ?? detail.event.occasion ?? detail.event.template;
  const schedule = formatKampalaDate(detail.event.starts_at);
  const guests: GuestVM[] = detail.guests.map((g) => ({
    id: g.id,
    name: g.name,
    status: (g.status === "yes" || g.status === "no" || g.status === "revoked" ? g.status : "invited"),
    checkedIn: !!g.checked_in_at,
    inviteVersion: g.invite_version,
  }));
  const giftSummary = detail.giftSummary ?? null;
  const giftsTotalUgx = giftSummary?.totalUgx ?? detail.gifts.reduce((sum, g) => sum + g.amount_ugx, 0);
  const wishes = content
    ? content.wishes.map((w) => ({ id: w.guest_id, name: w.name, text: w.text, hidden: !!w.hidden }))
    : detail.wishes.map((w, i) => ({ id: `w-${i}`, name: w.name, text: w.text }));
  const updates = content
    ? content.entries.filter((e) => e.kind === "update").map((e) => ({ id: e.id, text: e.text, author: e.name ?? "Host", hidden: !!e.hidden }))
    : [];
  const comments = content
    ? content.entries.filter((e) => e.kind === "comment").map((e) => ({ id: e.id, name: e.name ?? "Host", text: e.text, isHost: !e.name, hidden: !!e.hidden }))
    : [];

  return (
    <section className="celebration-live cc cc-root" aria-label="Manage Celebration" data-clarion-immersive="">
      {web && (
        <button type="button" className="cc-btn sm" style={{ width: "auto", alignSelf: "flex-start" }} onClick={handleBack} disabled={busy}>
          Back
        </button>
      )}

      {sub === "draft_created" && (
        <DraftCreatedScreen
          title={detail.event.title}
          occasion={occasion}
          schedule={schedule}
          busy={busy}
          showInlineActions={web}
          onInvite={openInviteSheet}
          onPublish={() => void handlePublish()}
        />
      )}

      {sub === "hub" && (
        <ManageCelebrationHub
          title={detail.event.title}
          occasion={occasion}
          status={detail.event.status}
          schedule={schedule}
          venue={detail.event.venue}
          story={detail.profile?.story}
          guests={guests}
          giftsTotalUgx={giftsTotalUgx}
          giftsCount={giftSummary?.count ?? detail.gifts.length}
          giftsAreRecent={giftSummary === null}
          wishesCount={wishes.length}
          updatesCount={updates.length}
          commentsCount={comments.length}
          isOwner={detail.owner}
          contentReady={detail.contentReady}
          giftsVisible={detail.giftsReady || detail.giftsEnabled || detail.gifts.length > 0}
          onNavigate={navigateSub}
          onInvite={openInviteSheet}
          onComments={openComments}
          onStaff={openStaffSheet}
          onPublish={() => void handlePublish()}
          busy={busy}
          showInlinePublish={web}
        />
      )}

      {sub === "guests" && (
        <GuestListScreen
          guests={guests}
          isOwner={detail.owner}
          canAdmit={detail.event.status === "published"}
          canManage={detail.owner && detail.event.status !== "cancelled"}
          busy={busy}
          onAdmit={(g) => void manualAdmit(g)}
          onReissue={(g) => void reissue(g)}
          onRevoke={(g) => void revoke(g)}
          onInvite={openInviteSheet}
          showInlineInvite={web}
        />
      )}

      {sub === "checkin" && (
        <CheckInScanScreen
          videoRef={videoRef}
          scanError={scanError}
          passText={passText}
          onPassText={setPassText}
          admittedCount={guests.filter((g) => g.checkedIn).length}
          expectedCount={guests.filter((g) => g.status === "yes").length}
          lastResult={notice}
          busy={busy}
          onCheckPass={() => void admitPass(passText.trim())}
          onOpenRoster={() => navigateSub("roster")}
          showInlineActions={web}
        />
      )}

      {sub === "roster" && (
        <CheckInRosterScreen
          guests={guests}
          busy={busy}
          onAdmit={(g) => void manualAdmit(g)}
          onOpenScan={() => navigateSub("checkin")}
          showInlineScan={web}
        />
      )}

      {sub === "gifts" && (
        <GiftsReceivedScreen
          gifts={detail.gifts.map((g) => ({
            id: g.id,
            name: g.name,
            amountUgx: g.amount_ugx,
            date: formatKampalaDate(g.created_at),
          }))}
          giftSummary={giftSummary}
          giftsEnabled={detail.giftsEnabled}
          busy={busy}
          onToggleGifts={
            detail.owner && (detail.giftsReady || detail.giftsEnabled) && detail.event.status !== "cancelled"
              ? (enabled) =>
                  void run(async () => {
                    await request(`/clarion/celebrations/${selected}/gifts/settings`, "POST", { enabled });
                    await loadDetail(selected);
                    setNotice("Gift preference saved.");
                  })
              : undefined
          }
        />
      )}

      {sub === "guestbook" && (
        <GuestbookScreen
          wishes={wishes}
          canModerate={detail.owner && detail.contentReady}
          busy={busy}
          onModerate={(id, hidden) =>
            void run(async () => {
              await request(`/clarion/celebrations/${selected}/content/moderate`, "POST", { kind: "wish", id, hidden });
              await loadContent(selected);
            })
          }
        />
      )}

      {sub === "updates" && (
        <UpdatesScreen
          updates={updates}
          canPost={detail.owner && detail.event.status === "published"}
          canModerate={detail.owner && detail.contentReady}
          busy={busy}
          showInlinePost={web}
          onOpenPost={() => setPostUpdateOpen(true)}
          onModerate={(id, hidden) =>
            void run(async () => {
              await request(`/clarion/celebrations/${selected}/content/moderate`, "POST", { kind: "entry", id, hidden });
              await loadContent(selected);
            })
          }
        />
      )}

      {sub === "settings" && (
        <CelebrationSettingsScreen
          giftsEnabled={detail.giftsEnabled}
          giftsAvailable={detail.owner && (detail.giftsReady || detail.giftsEnabled) && detail.event.status !== "cancelled"}
          onToggleGifts={(enabled) =>
            void run(async () => {
              await request(`/clarion/celebrations/${selected}/gifts/settings`, "POST", { enabled });
              await loadDetail(selected);
              setNotice("Gift preference saved.");
            })
          }
          birthdayRemindersEnabled={detail.birthdayReminderEnabled}
          birthdayRemindersAvailable={detail.owner && detail.birthdayReminderReady && detail.event.status === "published"}
          onToggleBirthdayReminders={(enabled) =>
            void run(async () => {
              await request(`/clarion/celebrations/${selected}/birthday-reminder/settings`, "POST", { enabled });
              await loadDetail(selected);
              setNotice("Birthday reminder setting saved.");
            })
          }
          notifyRsvp={notifyRsvp}
          onToggleNotifyRsvp={setNotifyRsvp}
          venueVisibility={venueVisibility}
          onVenueVisibility={setVenueVisibility}
          previewTitle={detail.preview.title}
          canCancel={detail.owner && detail.event.status !== "cancelled"}
          onOpenStaff={detail.owner && detail.event.status !== "cancelled" ? openStaffSheet : undefined}
          onCancelCelebration={async () => {
            await run(async () => {
              await request(`/clarion/celebrations/${selected}/cancel`, "POST");
              setLink("");
              await loadDetail(selected);
              await load();
              setSub("hub");
              setNotice("Celebration cancelled.");
            });
          }}
          busy={busy}
          notice={notice}
          error={error}
        />
      )}

      {notice && sub !== "settings" && sub !== "checkin" && <div className="cc-ok" role="status">{notice}</div>}
      {error && sub !== "settings" && <div className="cc-err" role="alert">{error}</div>}

      {/* Sheets & Side Drawer */}
      <InviteGuestsSheet
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        contacts={contacts}
        contactsLoading={contactsLoading}
        contactsError={contactsError}
        onRetryContacts={() => void loadContacts()}
        busy={busy}
        error={error}
        showInlineSubmit
        onCreateInvite={handleInvite}
      />

      <InviteReadySheet
        open={inviteReadyOpen && !!link}
        onClose={() => setInviteReadyOpen(false)}
        guestName={lastInvitedName}
        link={link}
        notice={notice}
        showInlineActions={web}
        onCopy={() => void copyLink()}
        onShare={() => void shareInvite()}
      />

      <CheckInStaffSheet
        open={staffOpen}
        onClose={() => setStaffOpen(false)}
        contacts={contacts}
        staff={detail.checkInStaff ?? []}
        selectedId={staffId}
        onSelect={setStaffId}
        busy={busy}
        error={error}
        showInlineGrant={web}
        onGrant={() =>
          void run(async () => {
            await request(`/clarion/celebrations/${selected}/staff`, "POST", { userId: staffId, allow: true });
            await loadDetail(selected);
            setStaffId("");
            setNotice("Check-in access granted.");
          })
        }
        onRemove={(userId) =>
          void run(async () => {
            await request(`/clarion/celebrations/${selected}/staff`, "POST", { userId, allow: false });
            await loadDetail(selected);
          })
        }
      />

      <PostUpdateSheet
        open={postUpdateOpen}
        onClose={() => setPostUpdateOpen(false)}
        value={updateDraft}
        onChange={setUpdateDraft}
        notifyGuests={notifyGuests}
        onNotifyGuests={setNotifyGuests}
        busy={busy}
        error={error}
        showInlineSubmit={web}
        onSubmit={() =>
          void run(async () => {
            await request(`/clarion/celebrations/${selected}/updates`, "POST", { text: updateDraft.trim() });
            setUpdateDraft("");
            setPostUpdateOpen(false);
            await loadContent(selected);
            setNotice("Update posted.");
          })
        }
      />

      <CommentsSideDrawer
        open={commentsOpen}
        onClose={() => setCommentsOpen(false)}
        title={detail.event.title}
        likesCount={0}
        comments={comments}
        canPost={false}
        canModerate={detail.owner && detail.contentReady}
        busy={busy}
        error={error}
        onModerate={(id, hidden) =>
          void run(async () => {
            await request(`/clarion/celebrations/${selected}/content/moderate`, "POST", { kind: "entry", id, hidden });
            await loadContent(selected);
          })
        }
      />
    </section>
  );
}
