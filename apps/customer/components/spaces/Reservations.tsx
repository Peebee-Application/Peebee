"use client";

import { CalendarCheck, ChevronDown, ChevronUp, RefreshCw, Wallet } from "lucide-react";
import Link from "next/link";
import { useState, useEffect, useCallback } from "react";
import { type Reservation, type Cluster, type Values, methods } from "@peebee/shared";
import { Select } from "@peebee/shared/select";
import { SpaceFields } from "@peebee/shared/space-fields";
import { api, errorMessage } from "../../lib/api";
import { StoragePickup, MoveInKit } from "./Fulfilment";
import { SpacePhoto, upload } from "./SpaceMedia";
import "./spaces.css";

function KeyValueLines({ values }: { values: Values }) {
  const entries = Object.entries(values);
  if (!entries.length) return null;
  return (
    <dl className="sp-kv-list">
      {entries.map(([k, v]) => (
        <div className="sp-kv-row" key={k}>
          <dt>{k.replaceAll("_", " ")}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const date = (n: number) => new Date(n).toLocaleString("en-GB", { timeZone: "Africa/Kampala" });

function statusPillClass(status: string) {
  if (status === "confirmed") return "sp-pill sp-pill--green";
  if (status === "cancelled") return "sp-pill sp-pill--danger";
  return "sp-pill sp-pill--gold";
}

export function Reservations({ cluster, low, paused = false }: { cluster?: Cluster; low: boolean; paused?: boolean }) {
  const [rows, set] = useState<Reservation[]>([]);
  const [msg, show] = useState("");
  const [filter, setFilter] = useState<"all" | "active" | "pending" | "owner">("all");
  const [openReceipts, setOpenReceipts] = useState<Record<string, boolean>>({});
  const [messageKinds, setMessageKinds] = useState<Record<string, string>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const data = await api.spaces<Reservation[]>("/bookings");
      set(data);
    } catch (e) {
      show(errorMessage(e));
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const clusterRows = rows.filter((r) => !cluster || r.cluster === cluster);
  const visibleRows = clusterRows.filter((r) => {
    if (filter === "active") return r.status === "confirmed";
    if (filter === "pending") return r.status === "requested" || r.status === "accepted";
    if (filter === "owner") return r.role === "owner" || r.role === "manager";
    return true;
  });

  return (
    <div className="sp-stack">
      <div className="sp-subbar">
        <div className="filter-bar flex-1" role="tablist" aria-label="Filter bookings">
          {(
            [
              ["all", "All"],
              ["active", "Confirmed"],
              ["pending", "Pending"],
              ["owner", "Owner"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={filter === id} onClick={() => setFilter(id)}>
              {label}
            </button>
          ))}
        </div>
        <button type="button" className="sp-btn-sm" onClick={() => void load()} disabled={refreshing}>
          <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} aria-hidden /> Refresh bookings
        </button>
      </div>

      {msg && (
        <div role="status" className="sp-banner sp-banner--gold">
          {msg}
        </div>
      )}

      {(["UGX", "USD"] as const).map((currency) => {
        const owned = rows.filter(
          (r) =>
            r.role === "owner" &&
            r.status === "confirmed" &&
            (!cluster || r.cluster === cluster) &&
            r.detail.currency === currency,
        );
        if (!owned.length) return null;

        if (owned[0]?.detail.environment === "live") {
          const events = owned.flatMap((r) => r.events);
          const credits = events.filter((e) => e.kind === "owner_credit");
          const escrow = events
            .filter(
              (e) => ["receipt", "payment"].includes(e.kind) && !events.some((x) => x.id === "settle_" + e.id),
            )
            .reduce((n, e) => n + Number(e.payload.amount) - Number(e.payload.deposit), 0);
          return (
            <div key={currency} className="sp-card sp-card--pad sp-stack-sm">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold">Owner summary · {currency}</h3>
                <Link className="sp-btn-sm" href="/wallet">
                  <Wallet size={14} aria-hidden /> Open wallet
                </Link>
              </div>
              <dl className="sp-kv-list">
                <div className="sp-kv-row">
                  <dt>Held excluding deposits</dt>
                  <dd>
                    {currency} {escrow.toLocaleString()}
                  </dd>
                </div>
                <div className="sp-kv-row">
                  <dt>Fees on releases</dt>
                  <dd>
                    {currency} {credits.reduce((n, e) => n + Number(e.payload.fee), 0).toLocaleString()}
                  </dd>
                </div>
                <div className="sp-kv-row">
                  <dt>Wallet credits</dt>
                  <dd>
                    {currency} {credits.reduce((n, e) => n + Number(e.payload.amount), 0).toLocaleString()}
                  </dd>
                </div>
              </dl>
            </div>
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
        return (
          <div key={currency} className="sp-card sp-card--pad sp-stack-sm">
            <h3 className="text-base font-bold">Owner summary · {currency}</h3>
            <dl className="sp-kv-list">
              <div className="sp-kv-row">
                <dt>Receipts excluding deposits</dt>
                <dd>
                  {currency} {gross.toLocaleString()}
                </dd>
              </div>
              <div className="sp-kv-row">
                <dt>Initial platform fees</dt>
                <dd>
                  {currency} {fees.toLocaleString()}
                </dd>
              </div>
              <div className="sp-kv-row">
                <dt>Owner share estimate</dt>
                <dd>
                  {currency} {(gross - fees).toLocaleString()}
                </dd>
              </div>
            </dl>
          </div>
        );
      })}

      {visibleRows.length === 0 ? (
        <div className="ph-empty">
          <span className="ph-icon-chip">
            <CalendarCheck size={22} aria-hidden />
          </span>
          <p className="text-sm text-ink-500">No bookings in this view yet.</p>
        </div>
      ) : (
        visibleRows.map((r) => {
          const client = r.role === "customer";
          const manager = r.role === "manager";
          const paid = r.status === "confirmed";
          const storage = r.cluster === "storage";
          const intake = r.events.find((e) => e.kind === "intake");
          const release = r.events.find(e => e.kind === "release" && e.confirmed_at);
          const financialRecord = paid || r.status === "closed";
          const receiptOpen = Boolean(openReceipts[r.id]);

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
            <section key={r.id} className="sp-card sp-card--pad sp-stack-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-lg font-bold leading-snug">{r.title}</h3>
                  <p className="mt-1 text-xs text-ink-500">
                    {date(r.starts)} – {date(r.ends)} EAT
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <span className={`${statusPillClass(r.status)} capitalize`}>{r.status}</span>
                  <span className="sp-pill sp-pill--muted capitalize">{r.role}</span>
                  {!cluster && <span className="sp-pill sp-pill--muted capitalize">{r.cluster}</span>}
                </div>
              </div>

              <button
                type="button"
                aria-expanded={receiptOpen}
                className="sp-btn-sm self-start"
                onClick={() => setOpenReceipts((cur) => ({ ...cur, [r.id]: !cur[r.id] }))}
              >
                {manager
                  ? "Schedule details"
                  : paid
                    ? r.detail.environment === "live"
                      ? "Receipt"
                      : "Sandbox receipt"
                    : "Invoice"}{" "}
                · {r.id}
                {receiptOpen ? <ChevronUp size={15} aria-hidden /> : <ChevronDown size={15} aria-hidden />}
              </button>

              {receiptOpen && <KeyValueLines values={r.detail} />}
              {r.status === "accepted" && <p className="text-xs text-ink-500">Accepted request. Availability is confirmed only after verified payment.</p>}
              {r.occupancyStatus && <span className="text-xs text-ink-500">Occupancy: {r.occupancyStatus.replaceAll("_", " ")}</span>}
              {r.initialPaymentRefunded && paid && <div className="sp-banner sp-banner--gold">Initial payment refunded. This does not end your reservation or possession; complete the confirmed handover and closure.</div>}
              {r.access && (
                <div className="sp-stack-sm">
                  <span className="text-xs font-bold text-ink-500">Private access details</span>
                  <KeyValueLines values={r.access} />
                </div>
              )}

              {(
                <div className="sp-stack-sm">
                  {!paused && r.status === "requested" && !client && (
                    <button type="button" className="ph-primary" onClick={() => void act("accept")}>
                      Accept request
                    </button>
                  )}

                  {!paused && client &&
                    r.status === "accepted" &&
                    (r.detail.sandbox === "yes" ? (
                      <form
                        className="sp-stack-sm"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void act("pay", { method: String(new FormData(e.currentTarget).get("method")) });
                        }}
                      >
                        <SpaceFields fields={{ method: methods }} />
                        <button className="ph-primary">
                          Simulate payment · {r.detail.currency} {r.detail.total}
                        </button>
                      </form>
                    ) : r.detail.environment === "live" && r.detail.currency === "UGX" ? (
                      <Link className="ph-primary" href={"/orders/" + r.id + "/pay"}>
                        Review payment
                      </Link>
                    ) : (
                      <div className="sp-banner sp-banner--gold">
                        Payments are currently unavailable for this invoice.
                      </div>
                    ))}

                  {["accepted","requested"].includes(r.status) && r.cluster !== "stay" && (
                    <button type="button" className="ph-secondary" onClick={() => void act("cancel")}>
                      Cancel
                    </button>
                  )}

                  {r.events.length > 0 && (
                    <div className="sp-stack-sm pt-1">
                      <span className="text-xs font-bold text-ink-500">Activity timeline</span>
                      {r.events.map((e) => (
                        <div className="sp-card sp-card--pad sp-stack-sm" key={e.id}>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-500">
                            <span className="font-bold text-ink">
                              {e.mine ? "You" : "Partner"} · {e.kind.replaceAll("_", " ")}
                            </span>
                            <span>{e.recorded_at} UTC</span>
                          </div>
                          <KeyValueLines values={e.payload} />
                          <div className="flex flex-wrap gap-2">
                            {financialRecord &&
                              !manager && r.detail.environment === "live" &&
                              ["payment", "receipt"].includes(e.kind) &&
                              e.payload.method === "Wallet" && (
                                <>
                                  {+e.payload.amount > +e.payload.deposit &&
                                    !r.events.some((x) => x.id === "settle_" + e.id) &&
                                    (client ? (
                                      now >= r.starts && intake?.confirmed_at && (
                                        <button
                                          type="button"
                                          className="sp-btn-sm sp-btn-sm--gold"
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
                                        type="button"
                                        className="sp-btn-sm"
                                        onClick={() => {
                                          if (window.confirm(Date.now() < r.starts ? "Refund this payment? Refunding the initial payment before arrival cancels the booking." : "Refund this payment as a financial adjustment only? It does not end the reservation or return property/goods."))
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
                                        type="button"
                                        className="sp-btn-sm"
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
                            {!paused && e.kind === "extension" && r.role === "owner" && !e.confirmed_at && (
                              <button
                                type="button"
                                className="sp-btn-sm sp-btn-sm--gold"
                                onClick={() => void act("approve_extension", { event: e.id })}
                              >
                                Approve extension
                              </button>
                            )}
                            {!paused && paid && client &&
                              (e.kind === "rent_invoice" || (e.kind === "extension" && e.confirmed_at)) &&
                              !r.events.some((x) => x.kind === "receipt" && x.payload.event === e.id) &&
                              (r.detail.environment === "live" ? (
                                <Link
                                  href={"/orders/" + r.id + "/pay?item=" + encodeURIComponent(e.id)}
                                  className="sp-btn-sm sp-btn-sm--gold"
                                >
                                  Review payment
                                </Link>
                              ) : (
                                <form
                                  className="sp-stack-sm w-full"
                                  onSubmit={(f) => {
                                    f.preventDefault();
                                    void act("settle", {
                                      event: e.id,
                                      method: String(new FormData(f.currentTarget).get("method")),
                                    });
                                  }}
                                >
                                  <SpaceFields fields={{ method: methods }} />
                                  <button className="sp-btn-sm sp-btn-sm--gold">
                                    Simulate payment · {e.payload.amount}
                                  </button>
                                </form>
                              ))}
                          </div>
                          {e.payload.photo && !low && <SpacePhoto line={"Handover:" + e.payload.photo} privatePhoto />}
                          {["intake", "release"].includes(e.kind) &&
                            (e.confirmed_at ? (
                              <span className="sp-pill sp-pill--green self-start">Confirmed {e.confirmed_at} UTC</span>
                            ) : (
                              !e.mine && (
                                <button
                                  type="button"
                                  className="sp-btn-sm sp-btn-sm--gold self-start"
                                  onClick={() => void act("confirm", { event: e.id })}
                                >
                                  Confirm handover
                                </button>
                              )
                            ))}
                        </div>
                      ))}
                    </div>
                  )}

                  {paid && release && r.occupancyStatus && !manager && <button type="button" className="sp-btn-sm sp-btn-sm--gold self-start" onClick={() => {
                    if (window.confirm("Both sides have confirmed return. Close this reservation and remove private access?")) void act("close");
                  }}>Close reservation</button>}
                  {!paused && paid && client && r.detail.kit && <MoveInKit booking={r} />}
                  {paid &&
                    client &&
                    storage &&
                    intake?.confirmed_at &&
                    (r.detail.pickup_job || (!paused && !r.events.some((e) => e.kind === "release"))) && (
                      <StoragePickup booking={r} />
                    )}

                  {!manager && (
                    <form
                      className="sp-divider sp-stack-sm pt-3"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const form = new FormData(e.currentTarget);
                        void act(messageKinds[r.id] ?? "chat", { message: String(form.get("message")) });
                        setMessageKinds((prev) => ({ ...prev, [r.id]: "chat" }));
                        e.currentTarget.reset();
                      }}
                    >
                      <Select
                        sizing="stretch"
                        className="sp-field"
                        name="kind"
                        aria-label="Message type"
                        value={messageKinds[r.id] ?? "chat"}
                        onValueChange={(next) => setMessageKinds((prev) => ({ ...prev, [r.id]: next }))}
                      >
                        <option value="chat">Message</option>
                        <option value="support">Request support</option>
                        {client && <option value="report">Report discrepancy and suspend listing</option>}
                        {paid && <option value="maintenance">Log maintenance</option>}
                      </Select>
                      <textarea
                        className="sp-field"
                        required
                        name="message"
                        rows={2}
                        placeholder="Keep contact and payment inside Peebee"
                      />
                      <button className="sp-btn-sm self-start">Send</button>
                    </form>
                  )}

                  {!paused && paid && client && r.cluster !== "stay" && r.detail.kind !== "viewing" && (
                    <form
                      className="sp-divider sp-stack-sm pt-3"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void act("extension", { units: String(new FormData(e.currentTarget).get("units")) });
                      }}
                    >
                      <label className="sp-label">
                        Additional periods ({(r.detail.unit ?? "month").replaceAll("_", " ")})
                        <input type="number" min="1" required name="units" className="sp-field" placeholder="1" />
                      </label>
                      <button className="sp-btn-sm self-start">Request extension</button>
                    </form>
                  )}

                  {paid &&
                    (!!intake || (now >= r.starts && now < r.ends)) &&
                    r.detail.kind !== "viewing" &&
                    (!intake || intake.confirmed_at) &&
                    !r.events.some((e) => e.kind === "release") && (
                      <form
                        key={intake?.id ?? "start"}
                        className="sp-divider sp-stack-sm pt-3"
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
                        <h4 className="text-base font-bold">
                          {storage ? (intake ? "Pick-up" : "Drop-off") : intake ? "Move out" : "Move in"}
                        </h4>
                        <SpaceFields
                          fields={
                            storage
                              ? {
                                  count: "positive",
                                  condition: "Hygiene and condition",
                                  temperature: "Temperature at handover",
                                }
                              : r.cluster === "homes" ? { inventory: "textarea", yaka: "number", water: "number" } : { condition: "Condition at handover" }
                          }
                        />
                        <label className="sp-file-box">
                          <span>Handover photo</span>
                          <input type="file" accept="image/*" name="photo" required />
                        </label>
                        <button className="sp-btn-sm sp-btn-sm--gold self-start">Record handover</button>
                      </form>
                    )}
                </div>
              )}
            </section>
          );
        })
      )}
    </div>
  );
}
