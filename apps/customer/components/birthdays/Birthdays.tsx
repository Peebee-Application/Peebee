"use client";
import { useEffect, useState } from "react";
import { Cake } from "lucide-react";
import dynamic from "next/dynamic";
import { errorMessage } from "../../lib/api";
import { call, Form, Share, type Run, type Party } from "./shared";
import "./birthday.css";
const Door = dynamic(() => import("./Door"));
const Host = dynamic(() => import("./Host"));
type List = {
  account: string;
  cards: { id: string; name: string; mine: number; claimed: number }[];
  doors: { id: string }[];
};
type Wish = {
  id: string;
  name: string;
  text: string;
  photo?: string;
  parent?: string;
  mine: boolean;
};
type Giving = {
  end: number;
  ended: boolean;
  recipient?: string;
  expected?: string;
  choice?: string;
  slug?: string;
  paused: boolean;
  locked: boolean;
  total: number;
  target?: number;
  status?: string;
  sameDay?: boolean;
  canSet: boolean;
  projects: { id: string; title: string }[];
};
type View = {
  name: string;
  day: string;
  message: string;
  cover?: string;
  age?: number;
  archived: boolean;
  closed: boolean;
  discover: boolean;
  mine: boolean;
  signed: boolean;
  claimed: boolean;
  published: boolean;
  readers: string[];
  staff: string[];
  wishes: Wish[];
  party?: Party;
  giving: Giving;
};
type Draft = { day: string; message: string; nominee?: string; photo?: string };
async function jpeg(f: FormData) {
  const file = f.get("photo") as File;
  if (!file?.size) return;
  // Always re-encode, including small photos, to strip location metadata.
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 860 / Math.max(bitmap.width, bitmap.height));
  canvas.width = bitmap.width * scale;
  canvas.height = bitmap.height * scale;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const data = canvas.toDataURL("image/jpeg", 0.68);
  if (data.length > 400000) throw new Error("Choose a smaller photo.");
  return data;
}
function Photo({ id, item }: { id: string; item: string }) {
  const [src, show] = useState("");
  return src ? (
    <img alt="Birthday photo" src={src} />
  ) : (
    <Form
      label="View photo"
      save={async () =>
        show((await call<{ jpeg: string }>("photo", id, { item })).jpeg)
      }
    />
  );
}
function Paper({
  name,
  day,
  message,
  photo,
  age,
}: {
  name: string;
  day: string;
  message: string;
  photo?: React.ReactNode;
  age?: number;
}) {
  return (
    <article className="paper">
      <Cake className="mx-auto" size={36} aria-hidden />
      <h2>Happy birthday, {name}!</h2>
      <strong>
        {new Date(day + "T12:00:00Z").toLocaleDateString("en-GB", {
          day: "numeric",
          month: "long",
          timeZone: "UTC",
        })}
        {age ? " · Turning " + age : ""}
      </strong>
      {photo}
      <p>{message}</p>
    </article>
  );
}
function Create({
  friend,
  done,
}: {
  friend: boolean;
  done: (id: string) => void;
}) {
  const [draft, preview] = useState<Draft>();
  return (
    <section>
      <h2>{friend ? "Someone else’s birthday" : "My birthday"}</h2>
      {friend && (
        <p>
          Only the person you nominate can approve, publish and manage the card.
        </p>
      )}
      <div hidden={!!draft}>
        <Form
          label="Preview card"
          save={async (f) =>
            preview({
              day: String(f.get("day")),
              message: String(f.get("message")),
              nominee: friend ? String(f.get("nominee")) : undefined,
              photo: await jpeg(f),
            })
          }
        >
          {friend && (
            <label>
              Their Peebee account ID
              <input name="nominee" required />
            </label>
          )}
          <label>
            Celebration day
            <input name="day" type="date" required />
          </label>
          <label>
            Cover photo (optional)
            <input type="file" accept="image/*" name="photo" />
          </label>
          <label>
            Short message
            <textarea name="message" required maxLength={360} />
          </label>
        </Form>
      </div>
      {draft && (
        <>
          <Paper
            {...draft}
            name={draft.nominee || "to you"}
            photo={draft.photo && <img src={draft.photo} alt="Cover preview" />}
          />
          <p>Private · Age hidden · Wishes only</p>
          <button onClick={() => preview(undefined)}>Edit</button>
          <Form
            label={friend ? "Send draft for approval" : "Save private draft"}
            save={async () => {
              const result = await call<{ id: string; mine: boolean }>(
                "create",
                undefined,
                draft,
              );
              done(result.mine ? result.id : "");
            }}
          />
        </>
      )}
    </section>
  );
}
export default function Birthdays({ query }: { query: string }) {
  const [list, set] = useState<List>(),
    [mode, open] = useState(""),
    [error, warn] = useState("");
  useEffect(() => {
    if (!mode)
      void call<List>("list")
        .then(set)
        .catch((e) => warn(errorMessage(e)));
  }, [mode]);
  return (
    <main className="birthdays">
      <p>Sandbox · Practice with fictional guests only</p>
      {mode && <button onClick={() => open("")}>All birthdays</button>}
      {mode === "mine" || mode === "friend" ? (
        <Create
          friend={mode === "friend"}
          done={(id) => {
            open(id);
            if (!id) warn("Draft sent for approval.");
          }}
        />
      ) : mode.startsWith("door:") ? (
        <Door id={mode.slice(5)} />
      ) : mode ? (
        <Card id={mode} scan={() => open("door:" + mode)} />
      ) : (
        <>
          <div className="actions">
            <button className="primary" onClick={() => open("mine")}>
              My birthday
            </button>
            <button onClick={() => open("friend")}>
              Someone else’s birthday
            </button>
          </div>
          <p>
            Children’s birthdays are unavailable until guardian verification is
            ready.
          </p>
          {error && <p role="status">{error}</p>}
          {list && (
            <>
              <h2>Birthday cards</h2>
              {list.cards
                .filter((c) =>
                  c.name.toLowerCase().includes(query.toLowerCase()),
                )
                .map((c) => (
                  <button key={c.id} onClick={() => open(c.id)}>
                    {c.name}
                    {c.mine
                      ? c.claimed
                        ? " · My card"
                        : " · Review draft"
                      : ""}
                  </button>
                ))}
              {list.doors.map((d) => (
                <button key={d.id} onClick={() => open("door:" + d.id)}>
                  Scan invites · {d.id.slice(-6)}
                </button>
              ))}
              <p>
                My account ID for invitations
                <br />
                {list.account}
              </p>
            </>
          )}
        </>
      )}
    </main>
  );
}
export function Card({ id, scan }: { id: string; scan?: () => void }) {
  const [v, set] = useState<View>(),
    [note, say] = useState(""),
    [reply, to] = useState<Wish>();
  useEffect(() => {
    void call<View>("view", id)
      .then(set)
      .catch(() => say("Card unavailable. Sign in with the invited account."));
  }, [id]);
  const run: Run = async (action, data) => {
    if (action !== "view") await call(action, id, data);
    try {
      set(await call<View>("view", id));
      say(action === "report" ? "Reported for review." : "Updated.");
    } catch {
      set(undefined);
      say("Card unavailable.");
    }
  };
  if (!v)
    return (
      <p role="status">
        {note || "Opening card…"} {note && <a href="/login">Sign in</a>}
      </p>
    );
  const manage = v.mine && !v.archived;
  return (
    <>
      <Paper
        {...v}
        photo={v.cover && <Photo key={v.cover} item={v.cover} id={id} />}
      />
      <p role="status">
        {v.archived
          ? "Keepsake"
          : v.discover
            ? "Public"
            : "Private · Invite only"}{" "}
        {note}
      </p>
      {manage && v.cover && (
        <Form
          label="Remove cover"
          save={() => run("remove", { item: "cover" })}
        />
      )}
      {!v.claimed ? (
        <Form label="Claim and approve my birthday" save={() => run("claim")} />
      ) : (
        <>
          {manage && (
            <>
              <details>
                <summary>Privacy and guestbook</summary>
                <Form
                  label="Save settings"
                  save={(f) =>
                    run("settings", {
                      public: f.has("public"),
                      closed: f.has("closed"),
                      age: f.get("age") ? Number(f.get("age")) : undefined,
                    })
                  }
                >
                  <label>
                    <input
                      type="checkbox"
                      name="public"
                      defaultChecked={v.discover}
                    />
                    Allow public discovery
                  </label>
                  <label>
                    Show age (leave blank to hide)
                    <input
                      type="number"
                      name="age"
                      min={18}
                      max={125}
                      defaultValue={v.age}
                    />
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      name="closed"
                      defaultChecked={v.closed}
                    />
                    Close guestbook
                  </label>
                </Form>
                <Form
                  label="Archive as a private keepsake"
                  save={async () => {
                    if (confirm("End card and party access permanently?"))
                      await run("archive");
                  }}
                />
              </details>
              {!v.published ? (
                <Form label="Publish card" save={() => run("publish")} />
              ) : (
                <details>
                  <summary>Invite people to the card</summary>
                  <Form
                    label="Add reader"
                    reset
                    save={(f) =>
                      run("reader", { account: f.get("account"), allow: true })
                    }
                  >
                    <label>
                      Peebee account ID
                      <input name="account" required />
                    </label>
                  </Form>
                  {v.readers.map((account) => (
                    <Form
                      key={account}
                      label={"Remove " + account}
                      save={() => run("reader", { account, allow: false })}
                    />
                  ))}
                  <Share id={id} />
                </details>
              )}
            </>
          )}
          {v.published && (
            <>
              <h2>Guestbook</h2>
              {v.closed ? (
                <p>Guestbook closed</p>
              ) : !v.signed ? (
                <a href="/login">Sign in to leave a wish</a>
              ) : (
                <Form
                  reset
                  label={
                    reply
                      ? "Send reply"
                      : v.giving.ended
                        ? "Leave a belated wish"
                        : "Leave a wish"
                  }
                  save={async (f) => {
                    await run("wish", {
                      text: f.get("text"),
                      parent: reply?.id,
                      photo: await jpeg(f),
                    });
                    to(undefined);
                  }}
                >
                  {reply && (
                    <button type="button" onClick={() => to(undefined)}>
                      Cancel reply to {reply.name}
                    </button>
                  )}
                  <label>
                    Write a message
                    <textarea id="wish" name="text" maxLength={800} />
                  </label>
                  <label>
                    Add a photo
                    <input type="file" accept="image/*" name="photo" />
                  </label>
                </Form>
              )}
              {v.wishes.map((w) => (
                <article key={w.id}>
                  <strong>{w.name}</strong>
                  {w.parent && (
                    <blockquote>
                      {v.wishes.find((p) => p.id === w.parent)?.text ||
                        "Earlier wish"}
                    </blockquote>
                  )}
                  <p>{w.text}</p>
                  {w.photo && <Photo id={id} item={w.photo} />}
                  {v.signed && !v.archived && (
                    <div className="actions">
                      {!v.closed && (
                        <button
                          onClick={() => {
                            to(w);
                            document.getElementById("wish")?.focus();
                          }}
                        >
                          Reply
                        </button>
                      )}
                      {(manage || w.mine) && (
                        <Form
                          label="Remove"
                          save={() => run("remove", { item: w.id })}
                        />
                      )}
                      {!w.mine && <Safety item={w.id} run={run} />}
                    </div>
                  )}
                </article>
              ))}
            </>
          )}
          {!v.archived && <Gifts view={v} run={run} />}
          {manage && v.published && scan && (
            <Host
              id={id}
              party={v.party}
              staff={v.staff}
              run={run}
              scan={scan}
            />
          )}
          {!v.mine && v.signed && <Safety item="card" run={run} />}
        </>
      )}
    </>
  );
}
function Safety({ item, run }: { item: string; run: Run }) {
  return (
    <details>
      <summary>Safety</summary>
      <Form label="Report" save={() => run("report", { item })} />
      <Form label="Block on this card" save={() => run("block", { item })} />
    </details>
  );
}
function Gifts({ view: v, run }: { view: View; run: Run }) {
  const g = v.giving;
  const [request] = useState(() => crypto.randomUUID());
  const end = new Date(g.end - 1000).toLocaleString("en-GB", {
    timeZone: "Africa/Kampala",
    dateStyle: "long",
    timeStyle: "medium",
  });
  return (
    <>
      {v.mine && !g.locked && !g.ended && (
        <details>
          <summary>Optional gifts</summary>
          {!g.canSet && (
            <p>
              Wishes only. Giving requires verified adult status and sandbox
              gift approval.
            </p>
          )}
          <Form
            label="Save gift settings"
            save={(f) => {
              const choice = String(f.get("choice"));
              const project = !["personal", "wishes"].includes(choice);
              return run("configure", {
                mode: project ? "project" : choice,
                project: project ? choice : undefined,
                target: Number(f.get("target")) || undefined,
                sameDay: f.has("sameDay"),
              });
            }}
          >
            <label>
              Recipient
              <select name="choice" defaultValue={g.choice || "wishes"}>
                <option value="wishes">Wishes only</option>
                {g.canSet && (
                  <>
                    <option value="personal">My verified Peebee wallet</option>
                    {g.projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        Project · {p.title}
                      </option>
                    ))}
                  </>
                )}
              </select>
            </label>
            <label>
              Optional milestone in UGX
              <input
                type="number"
                min={1}
                name="target"
                defaultValue={g.target}
              />
            </label>
            <label>
              <input
                type="checkbox"
                name="sameDay"
                defaultChecked={g.sameDay}
              />
              Close at the end of my birthday
            </label>
          </Form>
        </details>
      )}
      {g.paused && <p role="status">Gifts paused. Recipient unavailable.</p>}
      {(g.recipient || g.locked || v.mine) && (
        <section>
          <h2>
            {g.recipient ? "Optional gifts · " + g.recipient : "Wishes only"}
          </h2>
          <p>
            Giving {g.ended ? "closed" : "closes"} {end} Kampala time.
          </p>
          {(g.recipient || g.locked) && (
            <p>
              UGX {g.total.toLocaleString()} received
              {g.target
                ? " · Milestone UGX " +
                  g.target.toLocaleString() +
                  " · Every gift counts"
                : ""}
            </p>
          )}
          {g.status === "pending" ? (
            <Form label="Check gift status" save={() => run("view")}>
              <strong role="status">Pending · Please don’t pay again.</strong>
            </Form>
          ) : g.status ? (
            <p>Gift {g.status}</p>
          ) : (
            !v.mine &&
            v.signed &&
            g.recipient &&
            !g.ended && (
              <Form
                label={"Simulate gift to " + g.recipient}
                save={(f) =>
                  run("give", {
                    request,
                    expected: g.expected,
                    amount: Number(f.get("amount")),
                  })
                }
              >
                <label>
                  UGX
                  <input required type="number" name="amount" min={1} />
                </label>
              </Form>
            )
          )}
          {g.ended && g.slug && (
            <a href={"/give/" + encodeURIComponent(g.slug)}>
              Support the project separately
            </a>
          )}
        </section>
      )}
    </>
  );
}
