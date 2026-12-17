"use client";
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
            <summary>Owner summary · {currency} · Sandbox</summary>
            <p>Receipts excluding deposits · {gross}</p>
            <p>Initial platform fees · {fees}</p>
            <p>Bank payout estimate · {gross - fees}</p>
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
                  {manager ? "Schedule details" : paid ? "Sandbox receipt" : "Invoice"} · {r.id}
                </summary>
                {lines(r.detail)}
              </details>
              {r.access && <div>{lines(r.access)}</div>}
              {r.status !== "cancelled" && (
                <>
                  {!paid && (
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
                    ) : (
                      <p>Payments are currently unavailable.</p>
                    ))}
                  {r.events.map((e) => (
                    <div className="space-y-2 rounded-xl border p-3" key={e.id}>
                      <p className="text-xs">
                        {e.mine ? "You" : "Partner"} · {e.kind} · {e.recorded_at} UTC
                      </p>
                      {lines(e.payload)}
                      {e.kind === "extension" && r.role === "owner" && !e.confirmed_at && (
                        <button className={button} onClick={() => act("approve_extension", { event: e.id })}>
                          Approve extension
                        </button>
                      )}
                      {client &&
                        (e.kind === "rent_invoice" || (e.kind === "extension" && e.confirmed_at)) &&
                        !r.events.some((x) => x.kind === "receipt" && x.payload.event === e.id) && (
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
                        )}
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
                  {paid && client && r.detail.kind !== "viewing" && (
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
                  {paid &&
                    client &&
                    storage &&
                    intake?.confirmed_at &&
                    !r.events.some((e) => e.kind === "runner" || e.kind === "release") && (
                      <button className={button} onClick={() => act("runner")}>
                        Request a vetted pickup
                      </button>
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
