"use client";
import { StoragePickup, MoveInKit } from "./Fulfilment";
import Link from "next/link";
import { useState, useEffect } from "react";
import { type Reservation, type Cluster, type Values, methods } from "@peebee/shared";
import { SpaceFields } from "@peebee/shared/space-fields";
import { api, errorMessage } from "../../lib/api";
import { SpacePhoto, upload } from "./SpaceMedia";
const button = "rounded-full border border-[var(--border-faint)] px-4 py-2 font-semibold";
function lines(values: Values) {
  return Object.entries(values).map(([k, v]) => (
    <p className="break-words text-sm" key={k}>
      {k.replaceAll("_", " ")} · {v}
    </p>
  ));
}
const date = (n: number) => new Date(n).toLocaleString("en-GB", { timeZone: "Africa/Kampala" });
export function Reservations({ cluster, low }: { cluster: Cluster; low: boolean }) {
  const [rows, set] = useState<Reservation[]>([]),
    [msg, show] = useState("");
  const load = () =>
    api
      .spaces<Reservation[]>("/bookings")
      .then(set)
      .catch((e) => show(errorMessage(e)));
  useEffect(() => {
    void load();
  }, []);
  return (
    <div className="space-y-4">
      <button className={button} onClick={load}>
        Refresh bookings
      </button>
      <p role="status">{msg}</p>
      {(["UGX", "USD"] as const).map((currency) => {
        const owned = rows.filter(
          (r) =>
            r.role === "owner" &&
            r.status === "confirmed" &&
            r.cluster === cluster &&
            r.detail.currency === currency,
        );
        if (owned[0]?.detail.environment === "live") {
          const events = owned.flatMap((r) => r.events);
          const credits = events.filter((e) => e.kind === "owner_credit");
          const escrow = events
            .filter(
              (e) => ["receipt", "payment"].includes(e.kind) && !events.some((x) => x.id === "settle_" + e.id),
            )
            .reduce((n, e) => n + Number(e.payload.amount) - Number(e.payload.deposit), 0);
          return (
            <details key={currency}>
              <summary>Owner summary · {currency}</summary>
              <p>Held excluding deposits · {escrow}</p>
              <p>Fees on releases · {credits.reduce((n, e) => n + Number(e.payload.fee), 0)}</p>
              <p>Wallet credits · {credits.reduce((n, e) => n + Number(e.payload.amount), 0)}</p>
              <Link className="underline" href="/wallet">
                Open wallet
              </Link>
            </details>
          );
        }
        const gross = owned.reduce(
          (n, r) =>
            n +
            Number(r.detail.total) -
            Number(r.detail.deposit) +
            r.events.filter((e) => e.kind === "receipt").reduce((m, e) => m + Number(e.payload.amount), 0),
          0,
        );
        const fees = owned.reduce((n, r) => n + Number(r.detail.included_platform_fee), 0);
        return owned.length ? (
          <details key={currency}>
            <summary>Owner summary · {currency}</summary>
            <p>Receipts excluding deposits · {gross}</p>
            <p>Initial platform fees · {fees}</p>
            <p>Owner share estimate · {gross - fees}</p>
          </details>
        ) : null;
      })}
      {rows
        .filter((r) => r.cluster === cluster)
        .map((r) => {
          const client = r.role === "customer",
            manager = r.role === "manager",
            paid = r.status === "confirmed",
            storage = cluster === "storage";
          const intake = r.events.find((e) => e.kind === "intake");
          async function act(kind: string, payload: Values = {}) {
            try {
              show("");
              await api.spaces("/bookings/" + r.id, { kind, payload });
              await load();
            } catch (e) {
              show(errorMessage(e));
            }
          }
          async function resolve(receipt: string, action: string) {
            try {
              show("");
              await api.spaces("/checkout/" + r.id + "/resolve", { receipt, action });
              await load();
            } catch (e) {
              show(errorMessage(e));
            }
          }
          return (
            <section key={r.id} className="space-y-4 rounded-2xl border p-4">
              <h3 className="text-lg font-bold">
                {r.title} · {r.status}
              </h3>
              <p>
                {date(r.starts)} – {date(r.ends)} EAT · {r.role}
              </p>
              <details>
                <summary>
                  {manager
                    ? "Schedule details"
                    : paid
                      ? r.detail.environment === "live"
                        ? "Receipt"
                        : "Sandbox receipt"
                      : "Invoice"}{" "}
                  · {r.id}
                </summary>
                {lines(r.detail)}
              </details>
              {r.access && <div>{lines(r.access)}</div>}
              {r.status !== "cancelled" && (
                <>
                  {!paid && cluster !== "stay" && (
                    <button className={button} onClick={() => act("cancel")}>
                      Cancel
                    </button>
                  )}
                  {r.status === "requested" && !client && (
                    <button className={button} onClick={() => act("accept")}>
                      Accept request
                    </button>
                  )}
                  {client &&
                    r.status === "accepted" &&
                    (r.detail.sandbox === "yes" ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void act("pay", { method: String(new FormData(e.currentTarget).get("method")) });
                        }}
                      >
                        <SpaceFields fields={{ method: methods }} />
                        <button className={button}>
                          Simulate payment · {r.detail.currency} {r.detail.total}
                        </button>
                      </form>
                    ) : r.detail.environment === "live" && r.detail.currency === "UGX" ? (
                      <Link className={button} href={"/orders/" + r.id + "/pay"}>
                        Review payment
                      </Link>
                    ) : (
                      <p>Payments are currently unavailable for this invoice.</p>
                    ))}
                  {r.events.map((e) => (
                    <div className="space-y-2 rounded-xl border p-3" key={e.id}>
                      <p className="text-xs">
                        {e.mine ? "You" : "Partner"} · {e.kind} · {e.recorded_at} UTC
                      </p>
                      {lines(e.payload)}
                      {paid &&
                        r.detail.environment === "live" &&
                        ["payment", "receipt"].includes(e.kind) &&
                        e.payload.method === "Wallet" && (
                          <>
                            {+e.payload.amount > +e.payload.deposit &&
                              !r.events.some((x) => x.id === "settle_" + e.id) &&
                              (client ? (
                                Date.now() >= r.starts && (
                                  <button
                                    className={button}
                                    onClick={() => {
                                      if (window.confirm("Release this payment to the verified owner?"))
                                        void resolve(e.id, "release");
                                    }}
                                  >
                                    Release escrow
                                  </button>
                                )
                              ) : (
                                <button
                                  className={button}
                                  onClick={() => {
                                    if (window.confirm("Refund this payment to the customer?"))
                                      void resolve(e.id, "refund");
                                  }}
                                >
                                  Refund payment
                                </button>
                              ))}
                            {!client &&
                              +e.payload.deposit > 0 &&
                              !r.events.some((x) => x.id === "deposit_" + e.id) && (
                                <button
                                  className={button}
                                  onClick={() => {
                                    if (window.confirm("Return the full security deposit?"))
                                      void resolve(e.id, "return_deposit");
                                  }}
                                >
                                  Return deposit
                                </button>
                              )}
                          </>
                        )}
                      {e.kind === "extension" && r.role === "owner" && !e.confirmed_at && (
                        <button className={button} onClick={() => act("approve_extension", { event: e.id })}>
                          Approve extension
                        </button>
                      )}
                      {client &&
                        (e.kind === "rent_invoice" || (e.kind === "extension" && e.confirmed_at)) &&
                        !r.events.some((x) => x.kind === "receipt" && x.payload.event === e.id) &&
                        (r.detail.environment === "live" ? (
                          <Link
                            href={"/orders/" + r.id + "/pay?item=" + encodeURIComponent(e.id)}
                            className={button}
                          >
                            Review payment
                          </Link>
                        ) : (
                          <form
                            onSubmit={(f) => {
                              f.preventDefault();
                              void act("settle", {
                                event: e.id,
                                method: String(new FormData(f.currentTarget).get("method")),
                              });
                            }}
                          >
                            <SpaceFields fields={{ method: methods }} />
                            <button className={button}>Simulate payment · {e.payload.amount}</button>
                          </form>
                        ))}
                      {e.payload.photo && !low && <SpacePhoto line={"Handover:" + e.payload.photo} privatePhoto />}
                      {["intake", "release"].includes(e.kind) &&
                        (e.confirmed_at ? (
                          <p>Confirmed {e.confirmed_at} UTC</p>
                        ) : (
                          !e.mine && (
                            <button className={button} onClick={() => act("confirm", { event: e.id })}>
                              Confirm handover
                            </button>
                          )
                        ))}
                    </div>
                  ))}
                  {!manager && (
                    <form
                      className="space-y-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const form = new FormData(e.currentTarget);
                        void act(String(form.get("kind")), { message: String(form.get("message")) });
                        e.currentTarget.reset();
                      }}
                    >
                      <select className="w-full rounded-xl p-3" name="kind">
                        <option value="chat">Message</option>
                        <option value="support">Request support</option>
                        {client && <option value="report">Report discrepancy and suspend listing</option>}
                        {paid && (
                          <>
                            <option value="maintenance">Log maintenance</option>
                          </>
                        )}
                      </select>
                      <textarea
                        className="w-full rounded-xl p-3"
                        required
                        name="message"
                        placeholder="Keep contact and payment inside Pbee"
                      />
                      <button className={button}>Send</button>
                    </form>
                  )}
                  {paid && client && cluster !== "stay" && r.detail.kind !== "viewing" && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void act("extension", { units: String(new FormData(e.currentTarget).get("units")) });
                      }}
                    >
                      <input
                        type="number"
                        min="1"
                        required
                        name="units"
                        className="w-full rounded-xl p-3"
                        placeholder={"Additional periods · " + r.detail.unit}
                      />
                      <button className={button}>Request extension</button>
                    </form>
                  )}
                  {paid && client && r.detail.kit && <MoveInKit booking={r} />}
                  {paid &&
                    client &&
                    storage &&
                    intake?.confirmed_at &&
                    (r.detail.pickup_job || !r.events.some((e) => e.kind === "release")) && (
                      <StoragePickup booking={r} />
                    )}
                  {paid &&
                    cluster !== "offices" &&
                    r.detail.kind !== "viewing" &&
                    (!intake || intake.confirmed_at) &&
                    !r.events.some((e) => e.kind === "release") && (
                      <form
                        key={intake?.id ?? "start"}
                        className="space-y-2"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const f = new FormData(e.currentTarget);
                          try {
                            const photo = await upload(f.get("photo") as File, r.id);
                            f.delete("photo");
                            await act(intake ? "release" : "intake", {
                              ...(Object.fromEntries(f) as Values),
                              photo,
                            });
                          } catch (err) {
                            show(errorMessage(err));
                          }
                        }}
                      >
                        <h4>{storage ? (intake ? "Pick-up" : "Drop-off") : intake ? "Move out" : "Move in"}</h4>
                        <SpaceFields
                          fields={
                            storage
                              ? {
                                  count: "positive",
                                  condition: "Hygiene and condition",
                                  temperature: "Temperature at handover",
                                }
                              : { inventory: "textarea", yaka: "number", water: "number" }
                          }
                        />
                        <input type="file" accept="image/*" name="photo" required className="w-full p-2" />
                        <button className={button}>Record handover</button>
                      </form>
                    )}
                </>
              )}
            </section>
          );
        })}
    </div>
  );
}
