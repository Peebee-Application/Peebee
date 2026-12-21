import { useEffect, useRef, useState } from "react";
import { call, Form, type Guest } from "./shared";
type Detector = new (options: { formats: string[] }) => {
  detect: (video: HTMLVideoElement) => Promise<{ rawValue: string }[]>;
};
type Roster = { host: boolean; guests: Guest[] };
export default function Door({ id }: { id: string }) {
  const [list, set] = useState<Roster>(),
    [result, say] = useState(""),
    [scanning, start] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    void call<Roster>("roster", id)
      .then(set)
      .catch(() => say("Invalid/cancelled"));
  }, [id]);
  useEffect(() => {
    if (!scanning) return;
    let ended = false,
      stream: MediaStream | undefined,
      timer: number;
    const camera = async () => {
      try {
        const Reader = (window as Window & { BarcodeDetector?: Detector })
          .BarcodeDetector;
        if (!Reader) throw Error();
        const reader = new Reader({ formats: ["qr_code"] });
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
        });
        if (ended) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const el = video.current!;
        el.srcObject = stream;
        await el.play();
        const tick = async () => {
          if (ended) return;
          try {
            const [code] = await reader.detect(el);
            if (ended) return;
            if (!code) {
              timer = window.setTimeout(tick, 300);
              return;
            }
            stream?.getTracks().forEach((t) => t.stop());
            const r = await call<{ result: string; name?: string }>(
              "scan",
              id,
              { pass: code.rawValue },
            );
            say([r.result, r.name].filter(Boolean).join(" · "));
            start(false);
            void call<Roster>("roster", id)
              .then(set)
              .catch(() => set(undefined));
          } catch {
            say("Could not confirm entry. Check the host list.");
            start(false);
          }
        };
        await tick();
      } catch {
        if (!ended) {
          start(false);
          say("Camera unavailable. Use the host list.");
        }
      }
    };
    void camera();
    return () => {
      ended = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [scanning, id]);
  return (
    <>
      <h2>Scan invites</h2>
      <p>
        Ask for the invited name and watch the live pass refresh. A screenshot
        can be copied.
      </p>
      <strong role="status">{result}</strong>
      {list && (
        <>
          <button
            className="primary"
            onClick={() => {
              say("");
              start(!scanning);
            }}
          >
            {scanning ? "Stop camera" : "Scan live pass"}
          </button>
          {scanning && <video playsInline muted ref={video} />}
          <h3>Host-confirmed entry</h3>
          <p>
            Before losing signal, print one list. Use one offline desk only.
            Stop all other scanners, mark names once and reconcile here when
            online. Multiple offline lists cannot prevent repeat entry.
          </p>
          {list.host && (
            <button onClick={() => window.print()}>Print host list</button>
          )}
          {list.guests.map((g) => (
            <article key={g.id}>
              {g.name} · {g.checked ? "Checked in" : g.rsvp} · {g.id.slice(-6)}{" "}
              / {g.version}
              {list.host && !g.checked && g.rsvp === "yes" && (
                <Form
                  label="Confirm list entry"
                  save={async () => {
                    if (
                      !confirm(
                        "Confirm the name and match the list number and version?",
                      )
                    )
                      return;
                    const r = await call<{ result: string }>("manual", id, {
                      guest: g.id,
                      version: g.version,
                    });
                    say(r.result + " · " + g.name);
                    set(await call<Roster>("roster", id));
                  }}
                />
              )}
            </article>
          ))}
        </>
      )}
    </>
  );
}
