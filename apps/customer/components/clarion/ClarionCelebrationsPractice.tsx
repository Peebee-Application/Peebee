"use client";

import type { WalletContact } from "@peebee/shared";
import { CELEBRATION_OCCASION_LABELS, type CelebrationOccasionKey } from "@peebee/shared";
import {
  ArrowRight, Cake, CalendarDays, Check, ClipboardList, Gift, Heart, KeyRound, LockKeyhole, Plus,
  QrCode, ScrollText, Share2, UserPlus,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useContext, useEffect, useState } from "react";
import { ClarionLink as Link, ClarionWebSurface, useClarionRouter as useRouter } from "../../lib/clarion-web-surface";
import { useRegisterNavBack, useRegisterNavPrimaryAction, type NavPrimaryAction } from "../../lib/nav-primary-action";
import { useRegisterClarionHeader } from "./clarion-header-context";
import { OCCASION_LIST } from "./celebrations/types";
import { openCustomerPractice } from "../../lib/practice/mode";
import { readClarionPracticeSlice, writeClarionPracticeSlice } from "../../lib/practice/clarion-session";
import { BirthdayRemindersRail, type BirthdayReminderItem } from "./ClarionBirthdayReminders";
import { shareClarionLink } from "./ClarionEngagement";
import { useClarionSingleView } from "./clarion-single-view";
import {
  CELEBRATION_PRACTICE_FIXTURES, findCelebrationPracticeFixture, type CelebrationPracticeFixture,
} from "./clarion-celebrations-practice-data";
import { CcSegmented, scrollToTop } from "./circles/controls";
import { ugx } from "./circles/screens";
import {
  CommentsSideDrawer, GiftAmountSheet, GiftCheckoutScreen, GiftSentScreen, GuestbookScreen,
  PostUpdateSheet, UpdatesScreen, WriteWishSheet, type GiftPayMethod,
} from "./celebrations/gift-social";
import {
  CelebrationEmptyState, CelebrationGuestDetail, CelebrationHeroCover, CelebrationsHomeScreen,
  EnterCodeScreen, GuestPassScreen, InvitationReceivedSheet, RsvpSheet, VerifyInviteScreen,
} from "./celebrations/home-detail";
import {
  CelebrationSettingsScreen, CheckInRosterScreen, CheckInScanScreen, CheckInStaffSheet,
  CreateCelebrationWizard, DraftCreatedScreen, GiftsReceivedScreen, GuestListScreen,
  InviteGuestsSheet, InviteReadySheet, ManageCelebrationHub, ShareInviteSheet,
  type HostSub, type InviteGuestPayload, type NewCelebrationInput,
} from "./celebrations/host-flows";
import {
  DEFAULT_GIFT_IDEAS, occasionMeta, type CelebrationCardVM, type GiftRecordVM, type GuestVM, type OccasionKey,
  type VenueVisibility,
} from "./celebrations/types";
import "./circles/cc.css";
import "./celebrations/cb.css";

const PATH = "/clarion/celebrations";
const practiceHref = (open?: string) => PATH + "?practice=ui" + (open ? "&open=" + encodeURIComponent(open) : "");

const PRACTICE_CONTACTS: WalletContact[] = [
  { id: "pc-1", recipientId: "u-grace", name: "Grace Atim", nickname: null, maskedPhone: "+256 ••• 412" },
  { id: "pc-2", recipientId: "u-brian", name: "Brian Lubwama", nickname: null, maskedPhone: "+256 ••• 819" },
  { id: "pc-3", recipientId: "u-joan", name: "Joan Akello", nickname: null, maskedPhone: "+256 ••• 205" },
  { id: "pc-4", recipientId: "u-peter", name: "Peter Kato", nickname: null, maskedPhone: "+256 ••• 671" },
];

const INITIAL_REMINDERS: BirthdayReminderItem[] = [
  { event_id: "rem-amina", title: "Amina’s birthday", starts_at: new Date().toISOString(), today: 1 },
  { event_id: "rem-sarah", title: "Sarah’s 35th birthday", starts_at: new Date(Date.now() + 4 * 86_400_000).toISOString(), today: 0 },
];

type PracticeSub =
  | "detail"
  | "pass"
  | "gift_checkout"
  | "gift_sent"
  | "guestbook"
  | "updates"
  | HostSub;

type PracticeState = {
  verified?: boolean;
  rsvp?: "yes" | "no";
  plusOnes?: number;
  admitted?: boolean;
  liked?: boolean;
  wishes?: { id: string; name: string; text: string; hidden?: boolean }[];
  gifts?: GiftRecordVM[];
  comments?: { id: string; name: string; text: string; isHost?: boolean; hidden?: boolean }[];
  updates?: { id: string; text: string; author?: string; hidden?: boolean }[];
  guests?: GuestVM[];
  staff?: { id: string; name: string }[];
  role?: "guest" | "organizer";
  status?: "draft" | "published" | "cancelled";
  giftsEnabled?: boolean;
  birthdayRemindersEnabled?: boolean;
  notifyRsvp?: boolean;
  venueVisibility?: VenueVisibility;
};

type CustomCelebration = CelebrationPracticeFixture & { status: "draft" | "published" | "cancelled" };

export function ClarionPracticeCelebrationsEntry() {
  const featured = CELEBRATION_PRACTICE_FIXTURES.filter((item) =>
    ["birthday-public", "birthday-private", "wedding-public", "anniversary-public", "graduation-public"].includes(item.id),
  );
  return (
    <section aria-label="Celebrations" className="cc-sec">
      <div className="clr-sec">
        <h2><Cake aria-hidden />Celebrations</h2>
        <Link href={practiceHref()}>See all {CELEBRATION_PRACTICE_FIXTURES.length} <span aria-hidden>›</span></Link>
      </div>
      <div className="clr-rail clr-rail--wide">
        {featured.map((item) => (
          <Link key={item.id} href={practiceHref(item.id)} style={{ textDecoration: "none", display: "block", width: 268, flex: "none" }}>
            <CelebrationHeroCover
              title={item.title}
              sub={item.schedule}
              occasion={item.occasion}
              cover={item.image}
              visibility={item.visibility}
              height={166}
            />
          </Link>
        ))}
      </div>
    </section>
  );
}

export function ClarionCelebrationsUnavailable() {
  return (
    <div className="cc cc-root">
      <CelebrationEmptyState
        title="Celebrate the moments that matter"
        sub="Explore birthdays, weddings, graduations, anniversaries and more."
        onTryPractice={() =>
          openCustomerPractice(window.location.pathname.startsWith("/clarion-web") ? "/clarion-web/celebrations" : PATH)
        }
      />
    </div>
  );
}

export function ClarionCelebrationsPractice({ query, initialOpen }: { query: string; initialOpen?: string }) {
  const queryOpen = useSearchParams().get("open");
  const open = initialOpen ?? queryOpen;
  const router = useRouter();
  const web = useContext(ClarionWebSurface);

  const [customEvents, setCustomEvents] = useState<CustomCelebration[]>([]);
  const [results, setResults] = useState<Record<string, PracticeState>>(
    () => readClarionPracticeSlice<Record<string, PracticeState>>("celebrations") ?? {},
  );
  const [reminders, setReminders] = useState<BirthdayReminderItem[]>(INITIAL_REMINDERS);

  const [occasionFilter, setOccasionFilter] = useState<"all" | CelebrationOccasionKey>("all");
  const [creating, setCreating] = useState(false);
  const [inviteCardOpen, setInviteCardOpen] = useState(false);
  const [sub, setSub] = useState<PracticeSub>("detail");

  // Private invite verification (screens 03 & 04)
  const [verifyStep, setVerifyStep] = useState<"method" | "code">("method");
  const [verifyMethod, setVerifyMethod] = useState<"phone" | "email">("phone");
  const [verifyPhone, setVerifyPhone] = useState("+256 772 104 820");
  const [verifyEmail, setVerifyEmail] = useState("guest@peebee.online");
  const [codeInput, setCodeInput] = useState("");
  const [codeError, setCodeError] = useState("");

  // Sheets & drawers
  const [rsvpOpen, setRsvpOpen] = useState(false);
  const [rsvpDraft, setRsvpDraft] = useState<"yes" | "no" | "">("yes");
  const [plusOnesDraft, setPlusOnesDraft] = useState(1);

  const [giftSheetOpen, setGiftSheetOpen] = useState(false);
  const [giftAmount, setGiftAmount] = useState(35_000);
  const [giftNote, setGiftNote] = useState("");
  const [giftMethod, setGiftMethod] = useState<GiftPayMethod>("wallet");
  const [lastGiftRef, setLastGiftRef] = useState("");

  const [wishSheetOpen, setWishSheetOpen] = useState(false);
  const [wishDraft, setWishDraft] = useState("");
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [postUpdateOpen, setPostUpdateOpen] = useState(false);
  const [updateDraft, setUpdateDraft] = useState("");
  const [notifyGuests, setNotifyGuests] = useState(true);
  const [shareSheetOpen, setShareSheetOpen] = useState(false);

  const [inviteSheetOpen, setInviteSheetOpen] = useState(false);
  const [inviteReadyOpen, setInviteReadyOpen] = useState(false);
  const [lastInvitedName, setLastInvitedName] = useState("");
  const [lastInviteLink, setLastInviteLink] = useState("");
  const [staffOpen, setStaffOpen] = useState(false);
  const [staffId, setStaffId] = useState("");
  const [passText, setPassText] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    writeClarionPracticeSlice("celebrations", results);
  }, [results]);

  const allFixtures: Array<CelebrationPracticeFixture & { status?: string }> = [
    ...customEvents,
    ...CELEBRATION_PRACTICE_FIXTURES,
  ];
  const fixture = open
    ? (customEvents.find((c) => c.id === open) ?? findCelebrationPracticeFixture(open))
    : null;

  const [lastOpenId, setLastOpenId] = useState<string | null>(null);
  if ((fixture?.id ?? null) !== lastOpenId) {
    setLastOpenId(fixture?.id ?? null);
    setSub(fixture && customEvents.some((c) => c.id === fixture.id) ? "draft_created" : "detail");
    setVerifyStep("method");
    setCodeInput("");
    setCodeError("");
    setNotice("");
  }

  const state: PracticeState = fixture ? (results[fixture.id] ?? {}) : {};
  const save = (update: (prior: PracticeState) => PracticeState) => {
    if (!fixture) return;
    setResults((prior) => ({ ...prior, [fixture.id]: update(prior[fixture.id] ?? {}) }));
  };

  const role = state.role ?? (fixture && customEvents.some((c) => c.id === fixture.id) ? "organizer" : "guest");
  const isPrivateLocked = Boolean(fixture && fixture.visibility === "private" && role !== "organizer" && !state.verified);
  const expectedCode = (fixture?.inviteCode ?? "482910").slice(0, 6).toUpperCase();

  const guests: GuestVM[] = state.guests ?? (fixture?.guests.map((g) => ({
    id: g.id,
    name: g.name,
    status: g.status === "confirmed" ? "yes" : g.status === "declined" ? "no" : "invited",
    checkedIn: !!g.checkedIn,
  })) ?? []);

  const wishes = [
    ...(state.wishes ?? []),
    ...(fixture?.wishes.map((w, i) => ({ id: `fw-${i}`, name: w.name, text: w.text })) ?? []),
  ];
  const updates = [
    ...(state.updates ?? []),
    ...(fixture ? [{ id: "fu-0", text: fixture.update, author: fixture.host }] : []),
  ];
  const comments = state.comments ?? (fixture ? [{ id: "fc-0", name: fixture.host, text: fixture.initialComment, isHost: true }] : []);
  const giftsList: GiftRecordVM[] = state.gifts ?? [
    { id: "fg-1", name: "Grace Atim", amountUgx: 50_000, date: "Yesterday", note: "Happy birthday!" },
    { id: "fg-2", name: "Brian Lubwama", amountUgx: 35_000, date: "Yesterday", note: "Cake & flowers" },
    { id: "fg-3", name: "Joan Akello", amountUgx: 60_000, date: "2 days ago" },
  ];
  const giftsTotal = giftsList.reduce((s, g) => s + g.amountUgx, 0);
  const status = state.status ?? (fixture && customEvents.some((c) => c.id === fixture.id) ? "draft" : "published");

  function verifyCode(submitted: string) {
    const clean = submitted.trim().toUpperCase();
    if (!clean) {
      setCodeError("Enter the 6-character code.");
      return;
    }
    if (clean !== expectedCode && clean !== "123456") {
      setCodeError(`Invalid code. Try ${expectedCode}.`);
      return;
    }
    setCodeError("");
    save((p) => ({ ...p, verified: true }));
    setVerifyStep("method");
  }

  function handleBack() {
    if (inviteCardOpen) { setInviteCardOpen(false); return; }
    if (rsvpOpen) { setRsvpOpen(false); return; }
    if (giftSheetOpen) { setGiftSheetOpen(false); return; }
    if (wishSheetOpen) { setWishSheetOpen(false); return; }
    if (commentsOpen) { setCommentsOpen(false); return; }
    if (postUpdateOpen) { setPostUpdateOpen(false); return; }
    if (shareSheetOpen) { setShareSheetOpen(false); return; }
    if (inviteSheetOpen) { setInviteSheetOpen(false); return; }
    if (inviteReadyOpen) { setInviteReadyOpen(false); return; }
    if (staffOpen) { setStaffOpen(false); return; }
    if (isPrivateLocked && verifyStep === "code") { setVerifyStep("method"); return; }
    if (sub !== "detail" && sub !== "hub") {
      setSub(role === "organizer" ? "hub" : "detail");
      scrollToTop();
      return;
    }
    router.push(practiceHref());
  }

  useClarionSingleView(!!fixture || creating);
  useRegisterNavBack(!!fixture && !creating, handleBack, 3);

  const shareUrl = fixture && typeof window !== "undefined"
    ? new URL(practiceHref(fixture.id), window.location.origin).href
    : "https://app.peebee.online/clarion/celebrations";

  async function doShare(url = shareUrl) {
    const r = await shareClarionLink({ url, title: fixture?.title ?? "Celebration", text: "You're invited on Peebee Clarion." });
    setNotice(r === "copied" ? "Link copied." : r === "shared" ? "Shared." : "");
  }

  // Register bottom-nav primary CTA for every screen & sheet
  useRegisterClarionHeader(!web && !fixture && !creating && !inviteCardOpen ? {
    tabs: [
      { id: "all", label: "All" },
      ...OCCASION_LIST.map((o) => ({ id: o.key, label: o.label, icon: <o.icon size={16} aria-hidden /> })),
    ],
    activeTab: occasionFilter,
    onSelectTab: (id) => setOccasionFilter(id as OccasionKey | "all"),
    createAction: { label: "Create celebration", onClick: () => setCreating(true) },
  } : null);

  let navAction: NavPrimaryAction | null = null;
  if (!creating) {
    if (!fixture) {
      if (inviteCardOpen) {
        navAction = {
          tone: "gold",
          label: "Open invite",
          onClick: () => {
            setInviteCardOpen(false);
            router.push(practiceHref("birthday-private"));
          },
          companion: { label: "Decline", onClick: () => setInviteCardOpen(false) },
        };
      }
    } else if (isPrivateLocked) {
      navAction = verifyStep === "method"
        ? {
            tone: "gold",
            label: "Send code",
            icon: KeyRound,
            onClick: () => { setVerifyStep("code"); setCodeError(""); },
          }
        : {
            tone: "gold",
            label: "Verify & open",
            icon: Check,
            onClick: () => verifyCode(codeInput || expectedCode),
          };
    } else if (rsvpOpen) {
      navAction = {
        tone: "gold",
        label: "Save RSVP",
        icon: Check,
        disabled: !rsvpDraft,
        onClick: () => {
          if (!rsvpDraft) return;
          save((p) => ({
            ...p,
            rsvp: rsvpDraft,
            plusOnes: rsvpDraft === "yes" ? plusOnesDraft : 0,
            admitted: rsvpDraft === "no" ? false : p.admitted,
          }));
          setRsvpOpen(false);
          setNotice(rsvpDraft === "yes" ? "RSVP saved — see you there!" : "Response saved.");
        },
      };
    } else if (giftSheetOpen) {
      navAction = {
        tone: "gold",
        label: "Continue",
        detail: ugx(giftAmount),
        disabled: giftAmount < 1_000,
        onClick: () => {
          setGiftSheetOpen(false);
          setSub("gift_checkout");
          scrollToTop();
        },
      };
    } else if (wishSheetOpen) {
      navAction = {
        tone: "gold",
        label: "Post wish",
        icon: Heart,
        disabled: !wishDraft.trim(),
        onClick: () => {
          const text = wishDraft.trim();
          if (!text) return;
          save((p) => ({ ...p, wishes: [{ id: `w-${Date.now()}`, name: "You", text }, ...(p.wishes ?? [])] }));
          setWishDraft("");
          setWishSheetOpen(false);
          setNotice("Wish added to the guestbook.");
        },
      };
    } else if (postUpdateOpen) {
      navAction = {
        tone: "gold",
        label: "Post update",
        icon: ScrollText,
        disabled: !updateDraft.trim(),
        onClick: () => {
          const text = updateDraft.trim();
          if (!text) return;
          save((p) => ({ ...p, updates: [{ id: `u-${Date.now()}`, text, author: fixture.host }, ...(p.updates ?? [])] }));
          setUpdateDraft("");
          setPostUpdateOpen(false);
          setNotice("Update posted.");
        },
      };
    } else if (shareSheetOpen || inviteReadyOpen) {
      const targetUrl = inviteReadyOpen ? lastInviteLink : shareUrl;
      navAction = {
        tone: "gold",
        label: "Share",
        icon: Share2,
        onClick: () => void doShare(targetUrl),
        companion: {
          label: "Copy link",
          onClick: () => {
            void navigator.clipboard?.writeText(targetUrl).catch(() => undefined);
            setNotice("Link copied.");
          },
        },
      };
    } else if (staffOpen) {
      navAction = {
        tone: "gold",
        label: "Grant access",
        icon: Check,
        disabled: !staffId,
        onClick: () => {
          const person = PRACTICE_CONTACTS.find((c) => c.recipientId === staffId);
          if (!person) return;
          save((p) => ({ ...p, staff: [...(p.staff ?? []), { id: person.recipientId, name: person.name }] }));
          setStaffId("");
          setStaffOpen(false);
          setNotice(`${person.name} added as check-in staff.`);
        },
      };
    } else if (sub === "gift_checkout") {
      navAction = {
        tone: "gold",
        label: "Pay",
        detail: ugx(giftAmount),
        sublabel: giftMethod === "wallet" ? "Wallet" : "MoMo",
        confirmation: true,
        confirmationLabel: "Slide to pay",
        onClick: () => {
          const ref = "CG-" + Math.random().toString(36).slice(2, 8).toUpperCase();
          setLastGiftRef(ref);
          save((p) => ({
            ...p,
            gifts: [
              { id: ref, name: "You", amountUgx: giftAmount, date: "Just now", note: giftNote || undefined },
              ...(p.gifts ?? giftsList),
            ],
          }));
          setSub("gift_sent");
          scrollToTop();
        },
      };
    } else if (sub === "gift_sent") {
      navAction = {
        tone: "gold",
        label: "Done",
        icon: Check,
        onClick: () => { setSub("detail"); scrollToTop(); },
      };
    } else if (sub === "pass") {
      navAction = {
        tone: "gold",
        label: state.admitted ? "Done" : "Simulate check-in",
        icon: Check,
        onClick: () => {
          if (state.admitted) setSub("detail");
          else save((p) => ({ ...p, admitted: true }));
        },
        companion: { label: "Done", onClick: () => setSub("detail") },
      };
    } else if (sub === "guestbook") {
      navAction = { tone: "gold", label: "Write a wish", icon: Heart, onClick: () => setWishSheetOpen(true) };
    } else if (sub === "updates" && role === "organizer") {
      navAction = { tone: "gold", label: "Post update", icon: ScrollText, onClick: () => setPostUpdateOpen(true) };
    } else if (sub === "draft_created") {
      navAction = {
        tone: "gold",
        label: "Publish privately",
        icon: Heart,
        onClick: () => {
          save((p) => ({ ...p, status: "published" }));
          setSub("hub");
          setNotice("Published privately.");
        },
        companion: { label: "Invite guests", onClick: () => setInviteSheetOpen(true) },
      };
    } else if (sub === "hub" || (sub === "detail" && role === "organizer")) {
      navAction = status === "draft"
        ? {
            tone: "gold",
            label: "Publish privately",
            icon: Heart,
            onClick: () => { save((p) => ({ ...p, status: "published" })); setNotice("Published privately."); },
          }
        : {
            tone: "gold",
            label: "Invite guests",
            icon: UserPlus,
            onClick: () => setInviteSheetOpen(true),
            companion: { label: "Check-in", onClick: () => setSub("checkin") },
          };
    } else if (sub === "guests") {
      navAction = { tone: "gold", label: "Invite guests", icon: UserPlus, onClick: () => setInviteSheetOpen(true) };
    } else if (sub === "checkin") {
      navAction = {
        tone: "gold",
        label: "Check pass",
        icon: QrCode,
        disabled: !passText.trim(),
        onClick: () => {
          setNotice("Guest admitted.");
          setPassText("");
        },
        companion: { label: "Roster", onClick: () => setSub("roster") },
      };
    } else if (sub === "roster") {
      navAction = { tone: "gold", label: "Scan pass", icon: QrCode, onClick: () => setSub("checkin") };
    } else if (sub === "settings") {
      navAction = { tone: "gold", label: "Save", icon: Check, onClick: () => { setSub("hub"); setNotice("Settings saved."); } };
    } else if (sub === "detail") {
      navAction = {
        tone: "gold",
        label: state.rsvp === "yes" ? "Guest pass" : "RSVP",
        icon: state.rsvp === "yes" ? QrCode : CalendarDays,
        onClick: () => {
          if (state.rsvp === "yes") setSub("pass");
          else {
            setRsvpDraft(state.rsvp ?? "yes");
            setPlusOnesDraft(state.plusOnes ?? 0);
            setRsvpOpen(true);
          }
        },
        companion: {
          label: "Gift",
          onClick: () => setGiftSheetOpen(true),
        },
      };
    }
  }
  useRegisterNavPrimaryAction(navAction, 2);

  if (creating) {
    return (
      <div data-clarion-immersive="">
        <CreateCelebrationWizard
          allowAllOccasions
          allowStory
          allowVisibilityChoice
          onCancel={() => setCreating(false)}
          onSubmit={(input: NewCelebrationInput) => {
            const id = "custom-" + Date.now();
            const created: CustomCelebration = {
              id,
              occasion: input.occasion,
              visibility: input.visibility,
              title: input.title,
              host: "You",
              image: input.cover,
              alt: input.title,
              invitation: input.story || "Join us to celebrate together.",
              schedule: input.startsAt.toLocaleString("en-UG", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }),
              venue: input.venue,
              update: "Draft created. Add guests and publish when ready.",
              initialComment: "Welcome! Feel free to ask any questions here.",
              wishes: [],
              guests: [],
              status: "draft",
            };
            setCustomEvents((prev) => [created, ...prev]);
            setResults((prev) => ({
              ...prev,
              [id]: {
                role: "organizer",
                status: "draft",
                giftsEnabled: input.acceptGifts,
                birthdayRemindersEnabled: input.birthdayReminders,
              },
            }));
            setCreating(false);
            router.push(practiceHref(id));
          }}
        />
      </div>
    );
  }

  // 01: Home
  if (!fixture) {
    const q = query.trim().toLowerCase();
    const filtered = allFixtures.filter((item) => {
      if (occasionFilter !== "all" && item.occasion !== occasionFilter) return false;
      if (!q) return true;
      return `${item.occasion} ${CELEBRATION_OCCASION_LABELS[item.occasion]} ${item.title} ${item.host}`
        .toLowerCase()
        .includes(q);
    });

    const cards: CelebrationCardVM[] = filtered.map((item) => ({
      id: item.id,
      title: item.title,
      occasion: item.occasion,
      schedule: item.schedule,
      host: item.host,
      visibility: item.visibility,
      status: item.status,
      cover: item.image,
      guestsCount: item.guests.length,
      goingCount: item.guests.filter((g) => g.status === "confirmed").length,
      admittedCount: item.guests.filter((g) => g.checkedIn).length,
    }));

    const featuredCard: CelebrationCardVM | null =
      occasionFilter === "all" && !q && cards[0]
        ? { ...cards[0], giftsTotalUgx: 145_000 }
        : null;

    const privateFixture = CELEBRATION_PRACTICE_FIXTURES.find((f) => f.id === "birthday-private");

    return (
      <div className="cc cc-root">
        <CelebrationsHomeScreen
          featured={featuredCard}
          items={featuredCard ? cards.slice(1) : cards}
          pendingInvite={
            privateFixture
              ? { title: privateFixture.title, host: privateFixture.host, schedule: privateFixture.schedule, count: 1 }
              : null
          }
          onOpenInvite={() => setInviteCardOpen(true)}
          onOpen={(id) => router.push(practiceHref(id))}
          showFilterChips={web}
          occasionFilter={occasionFilter}
          onOccasionFilter={setOccasionFilter}
          remindersSlot={
            <BirthdayRemindersRail
              reminders={reminders}
              onSendWish={async () => { /* saved in practice */ }}
              onMute={async (eventId) => setReminders((prev) => prev.filter((r) => r.event_id !== eventId))}
            />
          }
          emptySlot={
            <CelebrationEmptyState
              title="No matching celebrations"
              sub="Try another occasion or create a new celebration."
              onCreate={() => setCreating(true)}
            />
          }
        />

        {privateFixture && (
          <InvitationReceivedSheet
            open={inviteCardOpen}
            onClose={() => setInviteCardOpen(false)}
            title={privateFixture.title}
            host={privateFixture.host}
            occasion={privateFixture.occasion}
            schedule={privateFixture.schedule}
            cover={privateFixture.image}
            guestCount={privateFixture.guests.length}
            message={privateFixture.invitation}
            onAccept={() => {
              setInviteCardOpen(false);
              router.push(practiceHref(privateFixture.id));
            }}
            onDecline={() => setInviteCardOpen(false)}
          />
        )}
      </div>
    );
  }

  // 03 & 04: Private verification flow
  if (isPrivateLocked) {
    return (
      <div data-clarion-immersive="">
        {verifyStep === "method" ? (
          <VerifyInviteScreen
            title={fixture.title}
            cover={fixture.image}
            occasion={fixture.occasion}
            addressType={verifyMethod}
            onAddressType={setVerifyMethod}
            phone={verifyPhone}
            onPhone={setVerifyPhone}
            email={verifyEmail}
            onEmail={setVerifyEmail}
            onSubmit={() => { setVerifyStep("code"); setCodeError(""); }}
          />
        ) : (
          <EnterCodeScreen
            code={codeInput}
            onChange={setCodeInput}
            hint={`Enter the 6-character code (${expectedCode}).`}
            error={codeError}
            onSubmit={() => verifyCode(codeInput)}
            onQuickFill={() => { setCodeInput(expectedCode); verifyCode(expectedCode); }}
            quickFillLabel={`Use ${expectedCode}`}
            onTestInvalid={() => { setCodeInput("WRONG9"); verifyCode("WRONG9"); }}
          />
        )}
      </div>
    );
  }

  const effectiveSub: PracticeSub = sub === "detail" && role === "organizer" ? "hub" : sub;

  return (
    <article className="cc cc-root" aria-label={fixture.title} data-clarion-immersive="">
      {(effectiveSub === "detail" || effectiveSub === "hub") && (
        <CcSegmented
          label="View mode"
          value={role}
          onChange={(next) => {
            save((p) => ({ ...p, role: next }));
            setSub(next === "organizer" ? "hub" : "detail");
          }}
          options={[
            { value: "guest", label: "Guest view" },
            { value: "organizer", label: "Host view" },
          ]}
        />
      )}

      {effectiveSub === "draft_created" && (
        <DraftCreatedScreen
          title={fixture.title}
          occasion={fixture.occasion}
          schedule={fixture.schedule}
          cover={fixture.image}
          onInvite={() => setInviteSheetOpen(true)}
          onPublish={() => {
            save((p) => ({ ...p, status: "published" }));
            setSub("hub");
          }}
        />
      )}

      {effectiveSub === "detail" && (
        <CelebrationGuestDetail
          title={fixture.title}
          host={fixture.host}
          occasion={fixture.occasion}
          cover={fixture.image}
          visibility={fixture.visibility}
          story={fixture.invitation}
          schedule={fixture.schedule}
          venue={state.rsvp === "yes" ? fixture.venue : null}
          dressCode={fixture.dressCode}
          rsvpStatus={state.rsvp ?? "invited"}
          admitted={state.admitted}
          guestFaces={guests.map((g) => ({ name: g.name }))}
          guestCount={guests.length}
          liked={!!state.liked}
          likesCount={state.liked ? 9 : 8}
          commentsCount={comments.length}
          latestUpdate={updates[0] ?? null}
          wishes={wishes}
          giftsEnabled={state.giftsEnabled ?? true}
          giftsSentUgx={state.gifts?.find((g) => g.name === "You")?.amountUgx}
          hasPass={state.rsvp === "yes"}
          onToggleLike={() => save((p) => ({ ...p, liked: !p.liked }))}
          onOpenComments={() => setCommentsOpen(true)}
          onShare={() => setShareSheetOpen(true)}
          onOpenGuestbook={() => { setSub("guestbook"); scrollToTop(); }}
          onOpenUpdates={() => { setSub("updates"); scrollToTop(); }}
          onOpenGift={() => setGiftSheetOpen(true)}
          onOpenPass={() => { setSub("pass"); scrollToTop(); }}
          onOpenRsvp={() => {
            setRsvpDraft(state.rsvp ?? "yes");
            setPlusOnesDraft(state.plusOnes ?? 0);
            setRsvpOpen(true);
          }}
          extraSlot={
            <>
              {fixture.attachedCampaign && (
                <div className="cc-card cc-col g8">
                  <div className="cc-row">
                    <span className="cc-ico sm" aria-hidden><Heart size={18} /></span>
                    <div className="cc-sp">
                      <div className="cc-t">{fixture.attachedCampaign.title}</div>
                      <div className="cc-s">{fixture.attachedCampaign.metric}</div>
                    </div>
                  </div>
                  <Link href={fixture.attachedCampaign.href} className="cc-btn sm gold" style={{ textDecoration: "none" }}>
                    Open campaign <ArrowRight size={16} aria-hidden />
                  </Link>
                </div>
              )}
              {fixture.linkedProjectHref && (
                <div className="cc-card cc-col g8">
                  <div className="cc-row">
                    <span className="cc-ico sm" aria-hidden><ClipboardList size={18} /></span>
                    <div className="cc-sp">
                      <div className="cc-t">{fixture.linkedProjectLabel ?? "Wedding Ceremony Project Plan"}</div>
                      <div className="cc-s">Venue, catering, décor and milestone plan</div>
                    </div>
                  </div>
                  <Link href={fixture.linkedProjectHref} className="cc-btn sm gold" style={{ textDecoration: "none" }}>
                    Open project plan <ArrowRight size={16} aria-hidden />
                  </Link>
                </div>
              )}
            </>
          }
        />
      )}

      {effectiveSub === "pass" && (
        <GuestPassScreen
          title={fixture.title}
          guestName="Invited Guest"
          schedule={fixture.schedule}
          venue={fixture.venue}
          passCode={`PASS-${fixture.id.toUpperCase()}-001`}
          passSeconds={90}
          admitted={state.admitted}
          onRefresh={() => setNotice("Fresh QR pass generated.")}
        />
      )}

      {effectiveSub === "gift_checkout" && (
        <GiftCheckoutScreen
          recipientName={fixture.host}
          celebrationTitle={fixture.title}
          amount={giftAmount}
          method={giftMethod}
          onMethod={setGiftMethod}
          walletBalance={86_500}
          note={giftNote}
          onChangeAmount={() => { setSub("detail"); setGiftSheetOpen(true); }}
        />
      )}

      {effectiveSub === "gift_sent" && (
        <GiftSentScreen
          amount={giftAmount}
          recipientName={fixture.host}
          celebrationTitle={fixture.title}
          methodLabel={giftMethod === "wallet" ? "Peebee Wallet" : "Mobile Money"}
          reference={lastGiftRef || "CG-2026A"}
          onSendAnother={() => { setSub("detail"); setGiftSheetOpen(true); }}
          onDone={() => setSub("detail")}
        />
      )}

      {effectiveSub === "guestbook" && (
        <GuestbookScreen
          wishes={wishes}
          canModerate={role === "organizer"}
          onModerate={(id, hidden) =>
            save((p) => ({
              ...p,
              wishes: wishes.map((w) => (w.id === id ? { ...w, hidden } : w)),
            }))
          }
          onWriteWish={() => setWishSheetOpen(true)}
        />
      )}

      {effectiveSub === "updates" && (
        <UpdatesScreen
          updates={updates}
          canPost={role === "organizer"}
          canModerate={role === "organizer"}
          onOpenPost={() => setPostUpdateOpen(true)}
          onModerate={(id, hidden) =>
            save((p) => ({
              ...p,
              updates: updates.map((u) => (u.id === id ? { ...u, hidden } : u)),
            }))
          }
        />
      )}

      {effectiveSub === "hub" && (
        <ManageCelebrationHub
          title={fixture.title}
          occasion={fixture.occasion}
          status={status}
          schedule={fixture.schedule}
          venue={fixture.venue}
          story={fixture.invitation}
          cover={fixture.image}
          guests={guests}
          giftsTotalUgx={giftsTotal}
          giftsCount={giftsList.length}
          wishesCount={wishes.length}
          updatesCount={updates.length}
          commentsCount={comments.length}
          isOwner
          onNavigate={(next) => { setSub(next); scrollToTop(); }}
          onInvite={() => setInviteSheetOpen(true)}
          onComments={() => setCommentsOpen(true)}
          onStaff={() => setStaffOpen(true)}
          onPublish={() => save((p) => ({ ...p, status: "published" }))}
        />
      )}

      {effectiveSub === "guests" && (
        <GuestListScreen
          guests={guests}
          isOwner
          canAdmit={status === "published"}
          canManage={status !== "cancelled"}
          onAdmit={(g) =>
            save((p) => ({
              ...p,
              guests: guests.map((row) => (row.id === g.id ? { ...row, status: "yes", checkedIn: true } : row)),
            }))
          }
          onReissue={(g) => {
            setLastInvitedName(g.name);
            setLastInviteLink(`${shareUrl}&guest=${encodeURIComponent(g.id)}`);
            setInviteReadyOpen(true);
          }}
          onRevoke={(g) =>
            save((p) => ({
              ...p,
              guests: guests.map((row) => (row.id === g.id ? { ...row, status: "revoked", checkedIn: false } : row)),
            }))
          }
          onInvite={() => setInviteSheetOpen(true)}
        />
      )}

      {effectiveSub === "checkin" && (
        <CheckInScanScreen
          passText={passText}
          onPassText={setPassText}
          admittedCount={guests.filter((g) => g.checkedIn).length}
          expectedCount={guests.filter((g) => g.status === "yes").length}
          lastResult={notice}
          onCheckPass={() => { setNotice("Guest admitted."); setPassText(""); }}
          onOpenRoster={() => setSub("roster")}
        />
      )}

      {effectiveSub === "roster" && (
        <CheckInRosterScreen
          guests={guests}
          onAdmit={(g) => {
            save((p) => ({
              ...p,
              guests: guests.map((row) => (row.id === g.id ? { ...row, checkedIn: true } : row)),
            }));
            setNotice(`${g.name} admitted.`);
          }}
          onOpenScan={() => setSub("checkin")}
        />
      )}

      {effectiveSub === "gifts" && (
        <GiftsReceivedScreen
          gifts={giftsList}
          giftsEnabled={state.giftsEnabled ?? true}
          onToggleGifts={(enabled) => save((p) => ({ ...p, giftsEnabled: enabled }))}
        />
      )}

      {effectiveSub === "settings" && (
        <CelebrationSettingsScreen
          giftsEnabled={state.giftsEnabled ?? true}
          giftsAvailable
          onToggleGifts={(enabled) => save((p) => ({ ...p, giftsEnabled: enabled }))}
          birthdayRemindersEnabled={state.birthdayRemindersEnabled ?? true}
          birthdayRemindersAvailable={fixture.occasion === "birthday"}
          onToggleBirthdayReminders={(enabled) => save((p) => ({ ...p, birthdayRemindersEnabled: enabled }))}
          notifyRsvp={state.notifyRsvp ?? true}
          onToggleNotifyRsvp={(enabled) => save((p) => ({ ...p, notifyRsvp: enabled }))}
          venueVisibility={state.venueVisibility ?? "after_rsvp"}
          onVenueVisibility={(v) => save((p) => ({ ...p, venueVisibility: v }))}
          previewTitle={fixture.title}
          canCancel={status !== "cancelled"}
          onOpenStaff={() => setStaffOpen(true)}
          onCancelCelebration={() => {
            save((p) => ({ ...p, status: "cancelled" }));
            setSub("hub");
            setNotice("Celebration cancelled.");
          }}
          notice={notice}
        />
      )}

      {notice && effectiveSub !== "settings" && effectiveSub !== "checkin" && (
        <div className="cc-ok" role="status">{notice}</div>
      )}

      {/* Sheets & Drawers */}
      <RsvpSheet
        open={rsvpOpen}
        onClose={() => setRsvpOpen(false)}
        title={fixture.title}
        schedule={fixture.schedule}
        cover={fixture.image}
        answer={rsvpDraft}
        onAnswer={setRsvpDraft}
        plusOnes={plusOnesDraft}
        onPlusOnes={setPlusOnesDraft}
        onSave={() => {
          if (!rsvpDraft) return;
          save((p) => ({ ...p, rsvp: rsvpDraft, plusOnes: rsvpDraft === "yes" ? plusOnesDraft : 0 }));
          setRsvpOpen(false);
        }}
      />

      <GiftAmountSheet
        open={giftSheetOpen}
        onClose={() => setGiftSheetOpen(false)}
        recipientName={fixture.host}
        celebrationTitle={fixture.title}
        amount={giftAmount}
        onAmount={setGiftAmount}
        note={giftNote}
        onNote={setGiftNote}
        ideas={fixture.giftOptions ? [...fixture.giftOptions] : DEFAULT_GIFT_IDEAS}
        onContinue={() => { setGiftSheetOpen(false); setSub("gift_checkout"); }}
      />

      <WriteWishSheet
        open={wishSheetOpen}
        onClose={() => setWishSheetOpen(false)}
        sub={fixture.title}
        value={wishDraft}
        onChange={setWishDraft}
        onSubmit={() => {
          const text = wishDraft.trim();
          if (!text) return;
          save((p) => ({ ...p, wishes: [{ id: `w-${Date.now()}`, name: "You", text }, ...(p.wishes ?? [])] }));
          setWishDraft("");
          setWishSheetOpen(false);
        }}
      />

      <CommentsSideDrawer
        open={commentsOpen}
        onClose={() => setCommentsOpen(false)}
        title={fixture.title}
        likesCount={state.liked ? 9 : 8}
        comments={comments}
        canPost
        canModerate={role === "organizer"}
        onPost={(text) =>
          save((p) => ({
            ...p,
            comments: [{ id: `c-${Date.now()}`, name: "You", text, isHost: role === "organizer" }, ...comments],
          }))
        }
        onModerate={(id, hidden) =>
          save((p) => ({
            ...p,
            comments: comments.map((c) => (c.id === id ? { ...c, hidden } : c)),
          }))
        }
      />

      <PostUpdateSheet
        open={postUpdateOpen}
        onClose={() => setPostUpdateOpen(false)}
        value={updateDraft}
        onChange={setUpdateDraft}
        notifyGuests={notifyGuests}
        onNotifyGuests={setNotifyGuests}
        onSubmit={() => {
          const text = updateDraft.trim();
          if (!text) return;
          save((p) => ({ ...p, updates: [{ id: `u-${Date.now()}`, text, author: fixture.host }, ...(p.updates ?? [])] }));
          setUpdateDraft("");
          setPostUpdateOpen(false);
        }}
      />

      <ShareInviteSheet
        open={shareSheetOpen}
        onClose={() => setShareSheetOpen(false)}
        title={fixture.title}
        link={shareUrl}
        notice={notice}
        onCopy={() => { void navigator.clipboard?.writeText(shareUrl).catch(() => undefined); setNotice("Link copied."); }}
        onShare={() => void doShare(shareUrl)}
      />

      <InviteGuestsSheet
        open={inviteSheetOpen}
        onClose={() => setInviteSheetOpen(false)}
        contacts={PRACTICE_CONTACTS}
        showInlineSubmit
        onCreateInvite={(payload: InviteGuestPayload) => {
          const id = `g-${Date.now()}`;
          save((p) => ({
            ...p,
            guests: [{ id, name: payload.name, status: "invited", checkedIn: false }, ...guests],
          }));
          setLastInvitedName(payload.name);
          setLastInviteLink(`${shareUrl}&guest=${id}`);
          setInviteSheetOpen(false);
          setInviteReadyOpen(true);
        }}
      />

      <InviteReadySheet
        open={inviteReadyOpen && !!lastInviteLink}
        onClose={() => setInviteReadyOpen(false)}
        guestName={lastInvitedName}
        link={lastInviteLink}
        notice={notice}
        onCopy={() => { void navigator.clipboard?.writeText(lastInviteLink).catch(() => undefined); setNotice("Link copied."); }}
        onShare={() => void doShare(lastInviteLink)}
      />

      <CheckInStaffSheet
        open={staffOpen}
        onClose={() => setStaffOpen(false)}
        contacts={PRACTICE_CONTACTS}
        staff={state.staff ?? []}
        selectedId={staffId}
        onSelect={setStaffId}
        onGrant={() => {
          const person = PRACTICE_CONTACTS.find((c) => c.recipientId === staffId);
          if (!person) return;
          save((p) => ({ ...p, staff: [...(p.staff ?? []), { id: person.recipientId, name: person.name }] }));
          setStaffId("");
          setStaffOpen(false);
        }}
        onRemove={(id) =>
          save((p) => ({ ...p, staff: (p.staff ?? []).filter((s) => s.id !== id) }))
        }
      />
    </article>
  );
}
