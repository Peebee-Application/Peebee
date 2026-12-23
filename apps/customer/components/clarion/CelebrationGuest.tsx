"use client";

import { BellRing, CalendarDays, Check, Heart, KeyRound, QrCode, RefreshCw } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { api, errorMessage, getStoredToken } from "../../lib/api";
import { useRegisterNavBack, useRegisterNavPrimaryAction, type NavPrimaryAction } from "../../lib/nav-primary-action";
import { CcToggle, scrollToTop } from "./circles/controls";
import { ugx } from "./circles/screens";
import {
  CommentsSideDrawer, GiftAmountSheet, GiftCheckoutScreen, GiftSentScreen, GuestbookScreen,
  UpdatesScreen, WriteWishSheet, type GiftPayMethod,
} from "./celebrations/gift-social";
import {
  CelebrationGuestDetail, EnterCodeScreen, GuestPassScreen, RsvpSheet, VerifyInviteScreen,
} from "./celebrations/home-detail";
import { formatKampalaDate, type OccasionKey } from "./celebrations/types";
import "./circles/cc.css";
import "./celebrations/cb.css";

type GuestContent = {
  entries: { id: string; kind: "update" | "comment"; text: string; name: string | null }[];
  wishes: { name: string; text: string; updated_at: string }[];
};

type GuestView = {
  birthdayReminderAvailable?: boolean;
  gift?: { recipientName: string } | null;
  occasion?: string;
  story?: string;
  template: "birthday" | "wedding";
  title: string;
  startsAt: string;
  venue: string | null;
  guestName: string;
  rsvp: "invited" | "yes" | "no";
  admitted: boolean;
  pass: string | null;
  passSeconds: number;
  wish: string | null;
};

type GuestSub = "detail" | "pass" | "guestbook" | "updates" | "gift_checkout" | "gift_sent";

async function send<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000"}/v1${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw new Error("This invitation could not be opened. Check the details and try again.");
  return response.json() as Promise<T>;
}

export function CelebrationGuest() {
  const params = useSearchParams();
  const eventId = params.get("event") ?? "";
  const invite = params.get("invite") ?? "";
  const path = `/guest/celebration/${encodeURIComponent(eventId)}`;
  const lock = useRef(false);

  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [addressType, setAddressType] = useState<"phone" | "email">("phone");
  const [challenge, setChallenge] = useState("");
  const [code, setCode] = useState("");
  const [proof, setProof] = useState("");
  const [view, setView] = useState<GuestView | null>(null);
  const [sub, setSub] = useState<GuestSub>("detail");

  const [content, setContent] = useState<GuestContent | null>(null);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [rsvpOpen, setRsvpOpen] = useState(false);
  const [rsvpDraft, setRsvpDraft] = useState<"yes" | "no" | "">("yes");
  const [wishOpen, setWishOpen] = useState(false);
  const [wishDraft, setWishDraft] = useState("");

  // Optional gift state (preserves idempotency key & sessionStorage persistence)
  const [giftOpen, setGiftOpen] = useState(false);
  const [giftAmount, setGiftAmount] = useState(20_000);
  const [giftReference, setGiftReference] = useState("");
  const [giftReceipt, setGiftReceipt] = useState<{ giftId: string; amountUgx: number } | null>(null);
  const [giftBalance, setGiftBalance] = useState<number | null>(null);
  const [giftStoreKey, setGiftStoreKey] = useState("");
  const [giftAttempted, setGiftAttempted] = useState(false);
  const [giftMethod, setGiftMethod] = useState<GiftPayMethod>("wallet");
  const [giftCardAvailable, setGiftCardAvailable] = useState(false);

  const [birthdayEnabled, setBirthdayEnabled] = useState(false);
  const [birthdayPush, setBirthdayPush] = useState(false);
  const [birthdayNotice, setBirthdayNotice] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const address = addressType === "email" ? { email } : { phone };
  const auth = { invite, ...address, proof };

  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function requestCode() {
    await run(async () => {
      const result = await send<{ challenge: string }>(path + "/code", { invite, ...address });
      setChallenge(result.challenge);
    });
  }

  async function verifyCode() {
    await run(async () => {
      const result = await send<{ proof: string }>("/public/phone-proof/verify", { challenge, code });
      const next = await send<GuestView>(path + "/view", { invite, ...address, proof: result.proof });
      setProof(result.proof);
      setView(next);
      setSub("detail");
    });
  }

  async function submitRsvp(answer: "yes" | "no") {
    await run(async () => {
      await send(path + "/rsvp", { ...auth, answer });
      setView(await send<GuestView>(path + "/view", auth));
      setRsvpOpen(false);
    });
  }

  async function saveWish() {
    await run(async () => {
      await send(path + "/wish", { ...auth, text: wishDraft });
      setView(await send<GuestView>(path + "/view", auth));
      if (sub === "guestbook") {
        setContent(await send<GuestContent>(path + "/content", auth));
      }
      setWishOpen(false);
    });
  }

  async function loadContent() {
    setContent(null);
    await run(async () => setContent(await send<GuestContent>(path + "/content", auth)));
  }

  async function subscribeBirthday(enabled: boolean, push = birthdayPush) {
    if (!getStoredToken()) {
      setBirthdayNotice("Sign in to Peebee in your browser, then return to this invitation.");
      return;
    }
    await run(async () => {
      await api.setCelebrationBirthdayReminder(eventId, { invite, phone, proof, enabled, push });
      setBirthdayEnabled(enabled);
      setBirthdayNotice(enabled ? "Birthday reminder saved." : "Birthday reminder turned off.");
    });
  }

  async function openGift() {
    setError("");
    const hashed = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(invite))))
      .map((x) => x.toString(16).padStart(2, "0"))
      .join("");
    const savedKey = "peebee-celebration-gift:" + eventId + ":" + hashed;
    setGiftStoreKey(savedKey);
    let restoredCheckout = false;
    try {
      const raw = sessionStorage.getItem(savedKey);
      if (raw) {
        const saved = JSON.parse(raw) as {
          amount: string;
          reference: string;
          attempted: boolean;
          receipt?: { giftId: string; amountUgx: number };
        };
        if (/^cgift_[a-zA-Z0-9_-]{12,64}$/.test(saved.reference) && Number.isSafeInteger(Number(saved.amount)) && Number(saved.amount) > 0) {
          setGiftAmount(Number(saved.amount));
          setGiftReference(saved.reference);
          setGiftAttempted(saved.attempted);
          setGiftReceipt(saved.receipt ?? null);
          restoredCheckout = true;
          setSub(saved.receipt ? "gift_sent" : "gift_checkout");
        }
      }
    } catch {
      setError("Your checkout could not be restored. Check Wallet activity before starting again.");
    }
    if (!restoredCheckout) setGiftOpen(true);
    if (!getStoredToken()) return;
    try {
      const [wallet, options] = await Promise.all([
        api.getWallet(),
        api.getPaymentOptions().catch(() => ({ card: { available: false } })),
      ]);
      setGiftBalance(wallet.balance);
      setGiftCardAvailable(!!options.card?.available);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  function continueToGiftCheckout() {
    if (!giftStoreKey || !Number.isSafeInteger(giftAmount) || giftAmount <= 0) return;
    const reference = "cgift_" + crypto.randomUUID().replace(/-/g, "");
    try {
      sessionStorage.setItem(giftStoreKey, JSON.stringify({ amount: String(giftAmount), reference, attempted: false }));
      setGiftReference(reference);
      setGiftOpen(false);
      setSub("gift_checkout");
      scrollToTop();
    } catch {
      setError("Checkout could not be saved securely. Please try again.");
    }
  }

  async function payGift() {
    if (!giftReference || !Number.isSafeInteger(giftAmount) || giftAmount <= 0) return;
    setBusy(true);
    setError("");
    try {
      sessionStorage.setItem(giftStoreKey, JSON.stringify({ amount: String(giftAmount), reference: giftReference, attempted: true }));
      setGiftAttempted(true);
      const result = await api.payCelebrationGift({
        amount: giftAmount,
        idempotencyKey: giftReference,
        celebrationGift: { eventId, invite, phone, proof },
      });
      setGiftReceipt(result);
      setSub("gift_sent");
      try {
        sessionStorage.setItem(
          giftStoreKey,
          JSON.stringify({ amount: String(giftAmount), reference: giftReference, attempted: true, receipt: result }),
        );
      } catch {
        /* Receipt is already displayed and remains in Wallet activity. */
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function reopen() {
    await run(async () => setView(await send<GuestView>(path + "/view", auth)));
  }

  function handleBack() {
    if (commentsOpen) { setCommentsOpen(false); return; }
    if (rsvpOpen) { setRsvpOpen(false); return; }
    if (wishOpen) { setWishOpen(false); return; }
    if (giftOpen) { setGiftOpen(false); return; }
    if (sub !== "detail") { setSub("detail"); scrollToTop(); return; }
    if (challenge && !view) { setChallenge(""); setCode(""); return; }
  }

  const canGoBack = commentsOpen || rsvpOpen || wishOpen || giftOpen || sub !== "detail" || (!!challenge && !view);
  useRegisterNavBack(canGoBack, handleBack, 3);

  let navAction: NavPrimaryAction | null = null;
  if (eventId && invite) {
    if (!view) {
      navAction = !challenge
        ? { tone: "gold", label: "Send verification code", icon: KeyRound, disabled: busy, busy, onClick: () => void requestCode() }
        : { tone: "gold", label: "Verify and open invitation", icon: Check, disabled: busy || code.length < 6, busy, onClick: () => void verifyCode() };
    } else if (wishOpen) {
      navAction = { tone: "gold", label: "Save wish", icon: Heart, disabled: busy || !wishDraft.trim(), busy, onClick: () => void saveWish() };
    } else if (rsvpOpen) {
      navAction = {
        tone: "gold",
        label: "Save RSVP",
        icon: Check,
        disabled: busy || !rsvpDraft || (rsvpDraft === "yes" && view.template === "birthday" && !view.wish),
        busy,
        onClick: () => { if (rsvpDraft) void submitRsvp(rsvpDraft); },
      };
    } else if (giftOpen && getStoredToken()) {
      navAction = {
        tone: "gold",
        label: "Continue to checkout",
        detail: ugx(giftAmount),
        disabled: busy || giftAmount < 1_000,
        onClick: continueToGiftCheckout,
      };
    } else if (sub === "gift_checkout") {
      const insufficient = !giftAttempted && (giftBalance === null || giftBalance < giftAmount);
      navAction = {
        tone: "gold",
        label: "Pay",
        detail: ugx(giftAmount),
        sublabel: giftMethod === "wallet" ? "Wallet" : giftMethod === "card" ? "Card" : "MoMo",
        confirmation: true,
        confirmationLabel: "Slide to pay",
        disabled: busy || insufficient,
        busy,
        onClick: () => void payGift(),
      };
    } else if (sub === "gift_sent") {
      navAction = { tone: "gold", label: "Done", icon: Check, onClick: () => setSub("detail") };
    } else if (sub === "pass") {
      navAction = {
        tone: "gold",
        label: "Refresh pass",
        icon: RefreshCw,
        disabled: busy,
        busy,
        onClick: () => void reopen(),
        companion: { label: "Done", onClick: () => setSub("detail") },
      };
    } else if (sub === "guestbook") {
      navAction = {
        tone: "gold",
        label: view.wish ? "Edit wish" : "Write a wish",
        icon: Heart,
        onClick: () => { setWishDraft(view.wish ?? ""); setWishOpen(true); },
      };
    } else if (sub === "detail" && !view.admitted) {
      const needsBirthdayWish = view.template === "birthday" && !view.wish;
      navAction = {
        tone: "gold",
        label: needsBirthdayWish ? "Write a birthday wish" : view.rsvp === "yes" && view.pass ? "Guest pass" : view.rsvp === "invited" ? "RSVP" : "Change RSVP",
        icon: needsBirthdayWish ? Heart : view.rsvp === "yes" && view.pass ? QrCode : CalendarDays,
        disabled: busy,
        onClick: () => {
          if (needsBirthdayWish) {
            setWishDraft("");
            setWishOpen(true);
          } else if (view.rsvp === "yes" && view.pass) {
            setSub("pass");
          } else {
            setRsvpDraft(view.rsvp === "no" ? "no" : "yes");
            setRsvpOpen(true);
          }
        },
        ...(view.gift ? { companion: { label: "Gift", disabled: busy, onClick: () => void openGift() } } : {}),
      };
    }
  }
  useRegisterNavPrimaryAction(navAction, 2);

  if (!eventId || !invite) {
    return (
      <main className="clr cc cc-root">
        <meta name="referrer" content="no-referrer" />
        <div className="cc-err" role="alert">This invitation link is incomplete.</div>
      </main>
    );
  }

  if (!view) {
    return (
      <main className="clr cc cc-root">
        <meta name="referrer" content="no-referrer" />
        {!challenge ? (
          <VerifyInviteScreen
            addressType={addressType}
            onAddressType={(type) => {
              setAddressType(type);
              setChallenge("");
              setCode("");
              setError("");
            }}
            phone={phone}
            onPhone={(v) => { setPhone(v); setChallenge(""); setCode(""); }}
            email={email}
            onEmail={(v) => { setEmail(v); setChallenge(""); setCode(""); }}
            busy={busy}
            error={error}
            showInlineSubmit
            onSubmit={() => void requestCode()}
          />
        ) : (
          <EnterCodeScreen
            code={code}
            onChange={(v) => setCode(v.replace(/[^0-9]/g, "").slice(0, 6))}
            busy={busy}
            error={error}
            showInlineSubmit
            onSubmit={() => void verifyCode()}
          />
        )}
      </main>
    );
  }

  const occasion = (view.occasion ?? view.template) as OccasionKey;
  const schedule = formatKampalaDate(view.startsAt);
  const wishes = content?.wishes.map((w, i) => ({ id: `gw-${i}`, name: w.name, text: w.text })) ?? (view.wish ? [{ id: "my-wish", name: view.guestName, text: view.wish }] : []);
  const updates = content?.entries.filter((e) => e.kind === "update").map((e) => ({ id: e.id, text: e.text, author: e.name ?? "Host" })) ?? [];
  const comments = content?.entries.filter((e) => e.kind === "comment").map((e) => ({ id: e.id, name: e.name ?? "Host", text: e.text, isHost: !e.name })) ?? [];

  return (
    <main className="clr cc cc-root" aria-label="Your invitation">
      <meta name="referrer" content="no-referrer" />

      {sub === "detail" && (
        <CelebrationGuestDetail
          title={view.title}
          host={`Invited guest: ${view.guestName}`}
          occasion={occasion}
          visibility="private"
          story={view.story}
          schedule={schedule}
          venue={view.venue}
          rsvpStatus={view.rsvp}
          admitted={view.admitted}
          guestFaces={[{ name: view.guestName }]}
          guestCount={1}
          liked={false}
          likesCount={0}
          commentsCount={comments.length}
          latestUpdate={updates[0] ?? null}
          wishes={wishes}
          giftsEnabled={!!view.gift}
          hasPass={!!view.pass && !view.admitted}
          onToggleLike={() => undefined}
          onOpenComments={() => { setCommentsOpen(true); void loadContent(); }}
          onShare={() => void reopen()}
          onOpenGuestbook={() => { setSub("guestbook"); void loadContent(); }}
          onOpenUpdates={() => { setSub("updates"); void loadContent(); }}
          onOpenGift={view.gift ? () => void openGift() : undefined}
          onOpenPass={view.pass ? () => setSub("pass") : undefined}
          onOpenRsvp={() => {
            if (view.template === "birthday" && !view.wish) {
              setWishDraft("");
              setWishOpen(true);
            } else {
              setRsvpDraft(view.rsvp === "no" ? "no" : "yes");
              setRsvpOpen(true);
            }
          }}
          extraSlot={
            <>
              {!view.admitted && (
                <div className="celebration-guest-dock cc-pair">
                  <button type="button" className="cc-btn" disabled={busy} onClick={() => void reopen()}>
                    Refresh
                  </button>
                  <button
                    type="button"
                    className="cc-btn gold"
                    disabled={busy}
                    onClick={() => {
                      if (view.template === "birthday" && !view.wish) {
                        setWishDraft("");
                        setWishOpen(true);
                      } else {
                        setRsvpDraft(view.rsvp === "no" ? "no" : "yes");
                        setRsvpOpen(true);
                      }
                    }}
                  >
                    {view.template === "birthday" && !view.wish
                      ? "Write a birthday wish"
                      : view.rsvp === "invited"
                        ? "RSVP"
                        : "Change RSVP"}
                  </button>
                </div>
              )}

              {view.birthdayReminderAvailable && (
                <ul className="cc-list cc-card">
                  <li>
                    <CcToggle
                      icon={BellRing}
                      label="Birthday reminder"
                      sub="Get a private reminder on this birthday"
                      checked={birthdayEnabled}
                      onChange={(on) => void subscribeBirthday(on)}
                      disabled={busy}
                    />
                  </li>
                  <li>
                    <CcToggle
                      label="Also notify my device"
                      checked={birthdayPush}
                      onChange={(on) => {
                        setBirthdayPush(on);
                        if (birthdayEnabled) void subscribeBirthday(true, on);
                      }}
                      disabled={busy}
                    />
                  </li>
                  {birthdayNotice && (
                    <li><span className="cc-s" role="status">{birthdayNotice}</span></li>
                  )}
                  {!getStoredToken() && (
                    <li>
                      <a href="/login" target="_blank" rel="noreferrer" className="cc-link">
                        Sign in to Peebee to enable reminders
                      </a>
                    </li>
                  )}
                </ul>
              )}
            </>
          }
        />
      )}

      {sub === "pass" && view.pass && (
        <GuestPassScreen
          title={view.title}
          guestName={view.guestName}
          schedule={schedule}
          venue={view.venue}
          passCode={view.pass}
          passSeconds={view.passSeconds}
          admitted={view.admitted}
          busy={busy}
          onRefresh={() => void reopen()}
        />
      )}

      {sub === "guestbook" && (
        <GuestbookScreen
          wishes={wishes}
          showInlineWrite
          onWriteWish={() => { setWishDraft(view.wish ?? ""); setWishOpen(true); }}
        />
      )}

      {sub === "updates" && <UpdatesScreen updates={updates} />}

      {sub === "gift_checkout" && view.gift && (
        <GiftCheckoutScreen
          recipientName={view.gift.recipientName}
          celebrationTitle={view.title}
          amount={giftAmount}
          method={giftMethod}
          onMethod={setGiftMethod}
          walletBalance={giftBalance}
          cardAvailable={giftCardAvailable}
          busy={busy}
          error={error}
          attempted={giftAttempted}
          showInlinePay
          onRefreshBalance={() => void openGift()}
          onPay={() => void payGift()}
          onChangeAmount={() => {
            try {
              sessionStorage.removeItem(giftStoreKey);
              setGiftReference("");
              setSub("detail");
              setGiftOpen(true);
            } catch {
              setError("Could not close this checkout securely.");
            }
          }}
        />
      )}

      {sub === "gift_sent" && giftReceipt && view.gift && (
        <GiftSentScreen
          amount={giftReceipt.amountUgx}
          recipientName={view.gift.recipientName}
          celebrationTitle={view.title}
          methodLabel="Peebee Wallet"
          reference={giftReceipt.giftId}
          showInlineDone
          onSendAnother={() => {
            try {
              sessionStorage.removeItem(giftStoreKey);
              setGiftReceipt(null);
              setGiftAttempted(false);
              setGiftReference("");
              setSub("detail");
              setGiftOpen(true);
            } catch {
              setError("Could not start another gift.");
            }
          }}
          onDone={() => setSub("detail")}
        />
      )}

      {error && (
        <div className="cc-col g8">
          <div className="cc-err" role="alert">{error}</div>
          <button
            type="button"
            className="cc-btn"
            disabled={busy}
            onClick={() => {
              setView(null);
              setProof("");
              setChallenge("");
              setCode("");
              setContent(null);
              setError("");
            }}
          >
            Verify invited number again
          </button>
        </div>
      )}

      <RsvpSheet
        open={rsvpOpen}
        onClose={() => setRsvpOpen(false)}
        title={view.title}
        schedule={schedule}
        answer={rsvpDraft}
        onAnswer={setRsvpDraft}
        showPlusOnes={false}
        requireBirthdayWish={view.template === "birthday"}
        hasWish={!!view.wish}
        onWriteWish={() => {
          setRsvpOpen(false);
          setWishDraft(view.wish ?? "");
          setWishOpen(true);
        }}
        busy={busy}
        error={error}
        showInlineSave
        onSave={() => { if (rsvpDraft) void submitRsvp(rsvpDraft); }}
      />

      <WriteWishSheet
        open={wishOpen}
        onClose={() => setWishOpen(false)}
        title={view.template === "birthday" ? "Write a birthday wish" : "Leave a wish"}
        sub={view.title}
        value={wishDraft}
        onChange={setWishDraft}
        busy={busy}
        error={error}
        showInlineSubmit
        onSubmit={() => void saveWish()}
      />

      {view.gift && (
        <GiftAmountSheet
          open={giftOpen}
          onClose={() => setGiftOpen(false)}
          recipientName={view.gift.recipientName}
          celebrationTitle={view.title}
          amount={giftAmount}
          onAmount={setGiftAmount}
          signedOut={!getStoredToken()}
          error={error}
          showInlineContinue
          onContinue={continueToGiftCheckout}
        />
      )}

      <CommentsSideDrawer
        open={commentsOpen}
        onClose={() => setCommentsOpen(false)}
        title={view.title}
        likesCount={0}
        comments={comments}
        canPost={!!content}
        busy={busy}
        error={error}
        onPost={async (text) => {
          await run(async () => {
            await send(path + "/comments", { ...auth, text });
            setContent(await send<GuestContent>(path + "/content", auth));
          });
        }}
      />
    </main>
  );
}
