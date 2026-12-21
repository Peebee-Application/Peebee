"use client";
import { useEffect, useState } from "react";
import { Cake, Heart } from "lucide-react";
import dynamic from "next/dynamic";
import { errorMessage } from "../../lib/api";
import { call, Form, Share, type Run, type Party } from "./shared";
import "./celebrations.css";
const Door = dynamic(() => import("./Door"));
const Host = dynamic(() => import("./Host"));
type List = {
  account: string;
  cards: {
    id: string;
    name: string;
    template: string;
    mine: number;
    claimed: number;
  }[];
  organizing: { id: string }[];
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
  minimum: number;
  maximum: number;
  choices?: { id: string; label: string }[];
  proposal?: { id: string; label: string; approved: boolean };
  pledge?: {
    id: string;
    balance: number;
    remind: boolean;
    cancelled?: boolean;
  };
  outstanding?: number;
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
  template: string;
  approved: boolean;
  organizers: string[];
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
type Draft = {
  template: string;
  partner?: string;
  day: string;
  message: string;
  nominee?: string;
  photo?: string;
};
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
    <img alt="Celebration photo" src={src} />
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
  template,
  name,
  day,
  message,
  photo,
  age,
}: {
  name: string;
  day: string;
  message: string;
  template: string;
  photo?: React.ReactNode;
  age?: number;
}) {
  return (
    <article className="paper">
      {template === "wedding" ? (
        <Heart className="mx-auto" size={36} aria-hidden />
      ) : (
        <Cake className="mx-auto" size={36} aria-hidden />
      )}
      <h2>
        {template === "wedding"
          ? "Celebrating " + name
          : "Happy birthday, " + name + "!"}
      </h2>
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
  wedding,
  friend,
  done,
}: {
  wedding: boolean;
  friend: boolean;
  done: (id: string) => void;
}) {
  const [draft, preview] = useState<Draft>();
  return (
    <section>
      <h2>
        {wedding
          ? "Our wedding"
          : friend
            ? "Someone else’s birthday"
            : "My birthday"}
      </h2>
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
              template: wedding ? "wedding" : "birthday",
              partner: String(f.get("partner") || "").trim() || undefined,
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
          {wedding && (
            <label>
              Partner’s Peebee account ID (optional)
              <input name="partner" />
              Both named hosts must approve the page and recipient.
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
            name={wedding ? "our wedding" : draft.nominee || "to you"}
            photo={draft.photo && <img src={draft.photo} alt="Cover preview" />}
          />
          <p>Private · Wishes only</p>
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
export default function Celebrations({ query }: { query: string }) {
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
    <main className="celebrations">
      <p>Sandbox · Practice with fictional guests only</p>
      {mode && <button onClick={() => open("")}>All celebrations</button>}
      {mode === "wedding" || mode === "mine" || mode === "friend" ? (
        <Create
          wedding={mode === "wedding"}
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
            <button onClick={() => open("wedding")}>
              <Heart aria-hidden />
              Wedding
            </button>
            <button className="primary" onClick={() => open("mine")}>
              My birthday
            </button>
            <button onClick={() => open("friend")}>
              Someone else’s birthday
            </button>
          </div>
          <p>
            Children’s celebrations are unavailable until guardian verification
            is ready.
          </p>
          {error && <p role="status">{error}</p>}
          {list && (
            <>
              <h2>Celebration cards</h2>
              {list.cards
                .filter((c) =>
                  c.name.toLowerCase().includes(query.toLowerCase()),
                )
                .map((c) => (
                  <button key={c.id} onClick={() => open(c.id)}>
                    {c.template === "wedding" ? "Wedding" : "Birthday"} ·{" "}
                    {c.name}
                    {c.mine
                      ? c.claimed
                        ? " · My card"
                        : " · Review draft"
                      : ""}
                  </button>
                ))}
              {list.organizing.map(({ id }) => (
                <details key={id}>
                  <summary>Organize invitations · {id.slice(-6)}</summary>
                  <Form
                    reset
                    label="Invite guest"
                    save={async (f) => {
                      await call("invite", id, Object.fromEntries(f));
                      warn("Guest invited.");
                    }}
                  >
                    <label>
                      Name
                      <input required name="name" />
                    </label>
                    <label>
                      Invited number
                      <input required type="tel" name="phone" />
                    </label>
                  </Form>
                  <Share id={id} party />
                </details>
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
        v.approved ? (
          <p>Waiting for your partner to approve the page.</p>
        ) : (
          <Form
            label={
              v.template === "wedding"
                ? "Approve wedding page"
                : "Claim and approve my birthday"
            }
            save={() => run("claim")}
          />
        )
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
                  {v.template === "birthday" && (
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
                  )}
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
          {!v.archived &&
            (v.template === "wedding" ? (
              <Wedding view={v} run={run} />
            ) : (
              <Gifts view={v} run={run} />
            ))}
          {manage && v.published && scan && (
            <Host
              id={id}
              party={v.party}
              organizers={v.organizers}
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
  const [request, renew] = useState(() => crypto.randomUUID());
  const [uncertain, hold] = useState(false);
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
          {uncertain || g.status === "pending" ? (
            <Form
              label="Check gift status"
              save={async () => {
                await run("view");
                hold(false);
              }}
            >
              <strong role="status">Pending · Please don’t pay again.</strong>
            </Form>
          ) : g.status && g.status !== "failed" ? (
            <p>Gift {g.status}</p>
          ) : (
            !v.mine &&
            v.signed &&
            g.recipient &&
            !g.ended && (
              <Form
                label={"Simulate gift to " + g.recipient}
                save={async (f) => {
                  try {
                    await run("give", {
                      request,
                      expected: g.expected,
                      amount: Number(f.get("amount")),
                    });
                    renew(crypto.randomUUID());
                  } catch {
                    hold(true);
                  }
                }}
              >
                <label>
                  UGX
                  <input
                    required
                    type="number"
                    name="amount"
                    min={g.minimum}
                    max={g.maximum}
                  />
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

function Wedding({ view: v, run }: { view: View; run: Run }) {
  const g = v.giving,
    p = g.pledge,
    q = g.proposal;
  const format = (n: number) => "UGX " + n.toLocaleString("en-UG");
  const close =
    g.end &&
    new Date(g.end).toLocaleString("en-GB", {
      timeZone: "Africa/Kampala",
      dateStyle: "long",
      timeStyle: "short",
    });
  const [request, renew] = useState(() => crypto.randomUUID());
  const [uncertain, hold] = useState(false);
  const pending = uncertain || g.status === "pending";
  const active = !!g.recipient && !g.ended;
  if (!v.mine && !g.recipient && !g.locked && !g.paused) return null;
  return (
    <section>
      <h2>Optional wedding gifts</h2>
      <p>
        Attendance is free. A pledge is a private promise. You can change it and
        you will never be charged automatically.
      </p>
      {v.mine && !g.locked && !g.ended && (
        <>
          {g.choices?.length ? (
            <details>
              <summary>{q ? "Change proposal" : "Propose a recipient"}</summary>
              <Form
                label="Propose fundraiser"
                save={(f) =>
                  run("propose", {
                    payee: f.get("payee"),
                    target: Number(f.get("target")) || undefined,
                    closes: f.get("closes"),
                  })
                }
              >
                <label>
                  One verified recipient
                  <select name="payee" required>
                    {g.choices.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Optional goal in UGX
                  <input type="number" min={1} name="target" />
                </label>
                <label>
                  Close giving at (Kampala time)
                  <input type="datetime-local" required name="closes" />
                </label>
                <p>
                  Each named host must approve this exact proposal. The first
                  pledge or gift locks it.
                </p>
              </Form>
            </details>
          ) : (
            <p>Giving is off until a host has a verified, active wallet.</p>
          )}
        </>
      )}
      {(g.recipient || q) && (
        <strong>
          {g.recipient ? "Recipient" : "Proposed recipient"} ·{" "}
          {g.recipient || q?.label}
        </strong>
      )}
      {g.target && <p>Goal · {format(g.target)}</p>}
      {close && (
        <p>
          Giving {g.ended ? "closed" : "closes"} {close} Kampala time
        </p>
      )}
      {v.mine && q && !g.locked && !g.ended && (
        <>
          {!q.approved ? (
            <Form
              label="Approve this recipient and deadline"
              save={() => run("approve", { proposal: q.id })}
            />
          ) : (
            !g.recipient &&
            !g.paused && <p>Waiting for your partner’s approval.</p>
          )}
          <Form label="Turn off fundraising" save={() => run("disable")} />
        </>
      )}
      {g.paused && (
        <p role="status">
          Giving paused. The verified recipient is unavailable.
        </p>
      )}
      {v.mine && (
        <>
          <strong>Received · {format(g.total)}</strong>
          <p>Outstanding pledges · {format(g.outstanding || 0)}</p>
        </>
      )}
      {p && (
        <article>
          <strong>
            {p.cancelled
              ? "Unpaid pledge cancelled"
              : g.ended
                ? "Expired unpaid balance · " + format(p.balance)
                : "Your open pledge · " + format(p.balance)}
          </strong>
          {!!p.balance && !g.ended && (
            <>
              <details>
                <summary>Change pledge</summary>
                <Form
                  label="Reduce unpaid balance"
                  save={(f) =>
                    run("reduce", {
                      pledge: p.id,
                      balance: Number(f.get("balance")),
                    })
                  }
                >
                  <label>
                    New unpaid balance in UGX
                    <input
                      name="balance"
                      type="number"
                      required
                      min={0}
                      max={p.balance}
                    />
                  </label>
                </Form>
              </details>
              <Form
                label="Cancel unpaid balance"
                save={() => run("reduce", { pledge: p.id, balance: 0 })}
              />
              {p.remind && (
                <Form
                  label="Stop reminders"
                  save={() => run("stop", { pledge: p.id })}
                />
              )}
            </>
          )}
        </article>
      )}
      {pending ? (
        <Form
          label="Check payment status"
          save={async () => {
            await run("view");
            hold(false);
          }}
        >
          <strong role="status">Pending · Please don’t pay again.</strong>
        </Form>
      ) : (
        <>
          {g.status && <p role="status">Last payment · {g.status}</p>}
          {!v.mine && v.signed && active && (
            <>
              <Form
                reset
                label={
                  p?.balance
                    ? "Pay installment · Sandbox"
                    : "Give now · Sandbox"
                }
                save={async (f) => {
                  try {
                    await run("give", {
                      amount: Number(f.get("amount")),
                      request,
                      expected: g.expected,
                      pledge: p?.balance ? p.id : undefined,
                    });
                    renew(crypto.randomUUID());
                  } catch {
                    hold(true);
                  }
                }}
              >
                <label>
                  Payment in UGX
                  <input
                    type="number"
                    name="amount"
                    min={g.minimum}
                    max={Math.min(p?.balance || g.maximum, g.maximum)}
                    required
                  />
                </label>
              </Form>
              {!p && (
                <details>
                  <summary>Pledge now, pay later</summary>
                  <Form
                    label="Make private pledge"
                    save={(f) =>
                      run("pledge", {
                        amount: Number(f.get("amount")),
                        expected: g.expected,
                        remind: f.has("remind"),
                      })
                    }
                  >
                    <label>
                      Pledge in UGX
                      <input type="number" name="amount" required min={1} />
                    </label>
                    <label>
                      <input name="remind" type="checkbox" />
                      Send me one reminder before closing
                    </label>
                  </Form>
                </details>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
