"use client";
import { useState, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import { api } from "../../lib/api";
import { Form, call } from "./shared";
import "./celebrations.css";
const Card = dynamic(() => import("./Celebrations").then((m) => m.Card));
type Visit = {
  name: string;
  venue: string;
  time: string;
  rsvp: string;
  pass?: string;
  seconds: number;
  checked: boolean;
};
type Proof = { phone: string; proof: string };
export default function Invitation() {
  const params = useSearchParams(),
    card = params.get("card"),
    id = params.get("party");
  return (
    <main className="celebrations px-5">
      <h1 className="page-title">
        {id ? "Party invitation" : "Celebration card"}
      </h1>
      {id ? (
        <Party key={id} id={id} />
      ) : card ? (
        <Card key={card} id={card} />
      ) : (
        <p>Invitation unavailable</p>
      )}
    </main>
  );
}
function Party({ id }: { id: string }) {
  const [phone, set] = useState(""),
    [challenge, ask] = useState(""),
    [auth, verify] = useState<Proof>(),
    [visit, show] = useState<Visit>(),
    [pass, open] = useState(false),
    [qr, draw] = useState(""),
    [notice, say] = useState("");
  const load = async (a: Proof) => {
    const v = await call<Visit>("guest", id, a);
    show(v);
    verify(a);
  };
  useEffect(() => {
    if (!auth || !visit) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const v = await call<Visit>("guest", id, auth);
        if (!cancelled) show(v);
      } catch {
        if (!cancelled) {
          show(undefined);
          verify(undefined);
          ask("");
          say("Verify again to check invitation status.");
        }
      }
    }, visit.seconds * 650);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [auth, id, visit]);
  useEffect(() => {
    if (!pass || !visit?.pass) return;
    let stop = false;
    const token = visit.pass;
    void import("qrcode")
      .then((q) => q.toDataURL(token, { width: 320 }))
      .then((src) => {
        if (!stop) draw(src);
      })
      .catch(() => say("Ask the host to check your name."));
    return () => {
      stop = true;
    };
  }, [visit?.pass, pass]);
  return (
    <>
      <p>Free entry · No app needed · Sandbox</p>
      <p role="status">{notice}</p>
      {!auth || !visit ? (
        !challenge ? (
          <Form
            label="Request code"
            save={async (f) => {
              const phone = String(f.get("phone"));
              ask(
                (await call<{ challenge: string }>("code", id, { phone }))
                  .challenge,
              );
              set(phone);
            }}
          >
            <label>
              Invited phone number
              <input type="tel" name="phone" autoComplete="tel" required />
            </label>
            <p>Practice codes go to the staging inbox only.</p>
          </Form>
        ) : (
          <>
            <Form
              label="Verify number"
              save={async (f) => {
                const { proof } = await api.verifyCelebrationCode(
                  challenge,
                  String(f.get("code")),
                );
                await load({ proof, phone });
                say("");
              }}
            >
              <label>
                Six-digit code
                <input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  name="code"
                  pattern="[0-9]{6}"
                  required
                />
              </label>
            </Form>
            <button onClick={() => ask("")}>
              Use another number or request again
            </button>
          </>
        )
      ) : (
        <>
          <article>
            <h2>{visit.name}</h2>
            <p>
              {new Date(visit.time + ":00+03:00").toLocaleString("en-GB", {
                dateStyle: "long",
                timeStyle: "short",
                timeZone: "Africa/Kampala",
              })}{" "}
              Kampala
            </p>
            <strong>{visit.venue}</strong>
          </article>
          {visit.checked ? (
            <p>Already checked in</p>
          ) : (
            <>
              {(["yes", "no"] as const).map((answer) => (
                <Form
                  key={answer}
                  label={
                    (answer === "yes" ? "I’m coming" : "Can’t come") +
                    (visit.rsvp === answer ? " ✓" : "")
                  }
                  save={async () => {
                    await call("rsvp", id, { ...auth, answer });
                    open(false);
                    draw("");
                    await load(auth);
                  }}
                />
              ))}
              {visit.rsvp === "yes" && (
                <>
                  <button onClick={() => open(!pass)}>
                    {pass ? "Hide pass" : "Show my pass"}
                  </button>
                  {pass && (
                    <article>
                      {qr && <img src={qr} alt="Live invitation pass" />}
                      <p>
                        Refreshes automatically. If your phone fails, give your
                        name to the host.
                      </p>
                    </article>
                  )}
                  <details>
                    <summary>Request a plus-one</summary>
                    <Form
                      reset
                      label="Ask host to approve"
                      save={async (f) => {
                        await call("plus", id, {
                          ...auth,
                          extra: Object.fromEntries(f),
                        });
                        say("Requested. They’ll need their own verified pass.");
                      }}
                    >
                      <label>
                        Name
                        <input required name="name" />
                      </label>
                      <label>
                        Their phone
                        <input required name="phone" type="tel" />
                      </label>
                    </Form>
                  </details>
                </>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
