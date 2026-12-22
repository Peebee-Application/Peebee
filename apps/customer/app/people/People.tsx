"use client";

import { isPracticeMode } from "@peebee/shared";
import { isCustomerUiPractice } from "../../lib/practice/mode";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { DiscoverableProfile, DiscoverySettings, PeopleMessage } from "@peebee/shared/account-username";
import { api, errorMessage } from "../../lib/api";

const button = "inline-flex rounded-full bg-gold px-4 py-2 text-sm font-semibold text-ink disabled:opacity-50";
const field = "w-full rounded-xl px-3 py-2.5";
type Group = { id: string; name: string; admission: string; my_role: string; my_status: string };
const groups = () => api.clarionGroups<{ groups: Group[] }>();

export function Privacy() {
  if (isCustomerUiPractice() || isPracticeMode()) return null;
  return <LivePrivacy />;
}

function LivePrivacy() {
  const [settings, set] = useState<DiscoverySettings>();
  const [busy, lock] = useState(false);
  const [error, report] = useState("");
  useEffect(() => {
    api
      .discoverySettings()
      .then(set)
      .catch(() => report("Discovery settings unavailable."));
  }, []);
  async function save(next: DiscoverySettings) {
    lock(true);
    report("");
    try {
      set(await api.discoverySettings(next));
    } catch (e) {
      report(errorMessage(e));
    } finally {
      lock(false);
    }
  }
  return (
    <fieldset className="home-card space-y-3 text-sm" disabled={busy}>
      <h2 className="font-semibold">Profile visibility</h2>
      {settings && (
        <>
          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              checked={settings.discoverable}
              onChange={(e) => save({ discoverable: e.target.checked, showPhoto: false })}
            />
            Let people find me by username
          </label>
          <p>
            Signed-in members can see your name and username, send funds and invite you to groups. Discoverable
            members can also chat and share campaigns. Your email and phone stay private.
          </p>
          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              disabled={!settings.discoverable}
              checked={settings.showPhoto}
              onChange={(e) => save({ ...settings, showPhoto: e.target.checked })}
            />
            Show my photo in search and on my profile
          </label>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}

export function Avatar({ profile }: { profile: DiscoverableProfile }) {
  const [url, set] = useState("");
  useEffect(() => {
    if (!profile.hasPhoto) return;
    let active = true,
      src = "";
    api
      .discoveryPhoto(profile.id)
      .then((blob) => {
        if (active) {
          src = URL.createObjectURL(blob);
          set(src);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      if (src) URL.revokeObjectURL(src);
    };
  }, [profile.id, profile.hasPhoto]);
  return profile.hasPhoto && url ? (
    <Image unoptimized width={48} height={48} src={url} alt="" className="h-12 w-12 shrink-0 rounded-full object-cover" onError={() => set("")} />
  ) : (
    <span
      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gold/15 font-semibold"
      aria-hidden
    >
      {(profile.displayName || profile.username).slice(0, 1).toUpperCase()}
    </span>
  );
}

export function Inbox() {
  if (isCustomerUiPractice() || isPracticeMode()) return null;
  return <LiveInbox />;
}

function LiveInbox() {
  const [messages, set] = useState<PeopleMessage[]>([]);
  const [pending, update] = useState<Group[]>([]);
  const [error, report] = useState("");
  function refresh() {
    api
      .peopleMessages()
      .then((r) => set(r.messages))
      .catch(() => set([]));
    groups()
      .then((r) => update(r.groups.filter((g) => g.admission === "private" && g.my_status === "pending")))
      .catch(() => update([]));
  }
  useEffect(refresh, []);
  return (
    <section className="home-card space-y-3 text-sm">
      <div className="flex justify-between">
        <h2 className="font-semibold">Recent chats and invitations</h2>
        <button onClick={refresh} className="underline">
          Refresh
        </button>
      </div>
      {pending.map((g) => (
        <div key={g.id} className="flex items-center justify-between gap-2">
          {g.name}
          <button
            className={button}
            onClick={() =>
              api
                .clarionGroups("/" + encodeURIComponent(g.id) + "/join", "POST", {})
                .then(refresh)
                .catch((e) => report(errorMessage(e)))
            }
          >
            Join group
          </button>
        </div>
      ))}
      {messages
        .filter((m, i) => messages.findIndex((x) => x.username === m.username) === i)
        .map((m) => (
          <Link className="block truncate" key={m.username} href={"/people/@" + m.username + "#chat"}>
            <strong>@{m.username}</strong> · {m.mine ? "You · " : ""}
            {m.body}
          </Link>
        ))}
      {!pending.length && !messages.length && <p>No recent conversations or invitations.</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

export function Actions({ profile }: { profile: DiscoverableProfile }) {
  const [thread, set] = useState<PeopleMessage[]>([]);
  const [choices, setGroups] = useState<Group[]>();
  const [campaigns, list] = useState<{ slug: string; title: string }[]>([]);
  const [draft, write] = useState("");
  const [notice, report] = useState("");
  const [busy, lock] = useState(false);
  function refresh() {
    api
      .peopleMessages(profile.id)
      .then((r) => set(r.messages.reverse()))
      .catch(() => set([]));
  }
  useEffect(refresh, [profile.id]);
  async function run(task: () => Promise<unknown>, success: string) {
    lock(true);
    report("");
    try {
      await task();
      report(success);
    } catch (e) {
      report(errorMessage(e));
    } finally {
      lock(false);
    }
  }
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Link
          className={button}
          href={"/wallet?to=" + profile.username + "&peer=" + encodeURIComponent(profile.id)}
        >
          Send funds
        </Link>
        <button
          className={button}
          disabled={busy}
          onClick={() =>
            run(async () => {
              const result = await groups();
              setGroups(
                result.groups.filter(
                  (g) => g.admission === "private" && g.my_role === "owner" && g.my_status === "active",
                ),
              );
            }, "")
          }
        >
          Invite to group
        </button>
        <button
          className={button}
          disabled={busy}
          onClick={() =>
            run(async () => {
              const live = (await api.publicCauses()).causes.filter((c) => c.status === "live");
              list(live);
              if (!live.length) throw new Error("No live campaigns available.");
            }, "")
          }
        >
          Invite to campaign
        </button>
      </div>
      {choices && (
        <section className="home-card space-y-2">
          {!choices.length && <p>You can invite people to private groups you own.</p>}
          {choices.map((g) => (
            <button
              key={g.id}
              disabled={busy}
              className="block text-left underline"
              onClick={() =>
                run(async () => {
                  const current = await api.accountProfileByUsername(profile.username);
                  if (current.profile.id !== profile.id) throw new Error("This profile has changed.");
                  await api.clarionGroups(
                    "/" + encodeURIComponent(g.id) + "/members/" + encodeURIComponent(profile.id),
                    "POST",
                    { action: "add_private" },
                  );
                  setGroups(undefined);
                }, "Group invitation sent.")
              }
            >
              Invite to {g.name}
            </button>
          ))}
        </section>
      )}
      {!!campaigns.length && (
        <section className="home-card space-y-2">
          {campaigns.map((c) => (
            <button
              key={c.slug}
              disabled={busy}
              className="block text-left underline"
              onClick={() =>
                run(async () => {
                  await api.sendPeopleMessage(profile.id, "Join me in supporting " + c.title, c.slug);
                  list([]);
                  refresh();
                }, "Campaign shared in chat.")
              }
            >
              Share {c.title}
            </button>
          ))}
        </section>
      )}
      {notice && <p role="status">{notice}</p>}
      <form
        id="chat"
        className="home-card space-y-3 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await api.sendPeopleMessage(profile.id, draft);
            write("");
            refresh();
          }, "Message sent.");
        }}
      >
        <div className="flex justify-between">
          <h2 className="font-semibold">Chat</h2>
          <button type="button" className="underline" onClick={refresh}>
            Refresh
          </button>
        </div>
        {thread.map((m) => (
          <div
            className={m.mine ? "ml-8 rounded-xl bg-gold/15 p-3" : "mr-8 rounded-xl bg-surface-100 p-3"}
            key={m.id}
          >
            <strong>{m.mine ? "You" : "@" + m.username}</strong>
            <p className="whitespace-pre-wrap break-words">{m.body}</p>
            {m.campaign && (
              <Link className="underline" href={"/clarion-web/campaigns/" + encodeURIComponent(m.campaign)}>
                View campaign
              </Link>
            )}
          </div>
        ))}
        <p className="text-ink-500">Both people must be discoverable to chat or share campaigns. <Link className="underline" href="/account">Profile visibility</Link></p>
      <textarea
          className={field}
          aria-label="Message"
          placeholder="Write a message"
          maxLength={2000}
          value={draft}
          onChange={(e) => write(e.target.value)}
        />
        <button disabled={busy || !draft.trim()} className={button}>
          Send message
        </button>
      </form>
    </>
  );
}
