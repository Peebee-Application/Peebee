"use client";
import { useEffect, useState } from "react";
import { spacesDefaults, reviewFields, type Space, type Values } from "@peebee/shared";
import { SpaceFields } from "@peebee/shared/space-fields";
import { api, errorMessage } from "../lib/api";
import { Fold } from "./Fold";

export function SpacesReview() {
  const [config, setConfig] = useState<typeof spacesDefaults>();
  const [rows, setRows] = useState<Space[]>([]);
  const [message, set] = useState("");
  const [tickets, setTickets] = useState<Values[]>([]);
  const load = () => {
    void api
      .spaces<Values[]>("/support")
      .then(setTickets)
      .catch((e) => set(errorMessage(e)));
    return api
      .spaces<Space[]>("/admin")
      .then(setRows)
      .catch((e) => set(errorMessage(e)));
  };
  useEffect(() => {
    api
      .getSettings()
      .then(({ settings }) => {
        setConfig(settings.spaces ?? spacesDefaults);
        if (settings.spaces?.enabled) void load();
      })
      .catch((e) => set(errorMessage(e)));
  }, []);
  async function decide(row: Space, decision: string, evidence: Values = {}) {
    try {
      const result = await api.spaces<{ status: string }>("/admin/" + row.id, {
        revision: row.revision,
        decision,
        evidence,
      });
      set(result.status);
      await load();
    } catch (e) {
      set(errorMessage(e));
    }
  }
  return (
    <Fold head={<h2 className="font-bold">Spaces · Verification and booking</h2>}>
      <div className="space-y-4">
        {config && (
          <form
            className="grid gap-3"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await api.adminUpdateSettings({ spaces: config });
                set("Settings saved");
                if (config.enabled) await load();
                else setRows([]);
              } catch (err) {
                set(errorMessage(err));
              }
            }}
          >
            <p className="text-sm">
              Use active Marketplace product IDs for starter kits and the Work service ID for storage pickups.
              Provider approval must be enabled. Blank IDs disable the corresponding option. Set UGX per USD to
              convert new USD requests at the quoted rate. Zero disables conversion.
            </p>
            {Object.entries(config).map(([k, v]) => (
              <label className="flex items-center justify-between" key={k}>
                {k.replace(/[A-Z]/g, (m) => " " + m.toLowerCase())}
                {typeof v === "string" ? (
                  <input
                    className="min-w-0 w-1/2 rounded-xl p-2"
                    value={v}
                    placeholder="Unassigned"
                    onChange={(e) => setConfig({ ...config, [k]: e.target.value })}
                  />
                ) : typeof v === "boolean" ? (
                  <input
                    type="checkbox"
                    checked={v}
                    onChange={(e) => setConfig({ ...config, [k]: e.target.checked })}
                  />
                ) : (
                  <input
                    className="w-24 rounded-xl p-2"
                    required
                    type="number"
                    value={v}
                    onChange={(e) => setConfig({ ...config, [k]: Number(e.target.value) })}
                  />
                )}
              </label>
            ))}
            <button className="rounded-full bg-gold p-3 text-ink-gold">Save Spaces settings</button>
          </form>
        )}
        <p role="status">{message}</p>
        {config?.enabled && <button onClick={load}>Refresh verification queue</button>}
        {tickets.map((t) => (
          <form
            key={t.id}
            className="space-y-2"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await api.spaces("/support/" + t.id, { message: new FormData(e.currentTarget).get("message") });
                await load();
              } catch (err) {
                set(errorMessage(err));
              }
            }}
          >
            <p>
              {t.kind} · {t.recorded_at} UTC · {t.message}
            </p>
            <textarea required name="message" className="w-full rounded-xl p-3" placeholder="Private reply" />
            <button>Reply and close</button>
          </form>
        ))}
        {rows.map((row) => (
          <details key={row.id + row.revision} className="rounded-xl border p-3">
            <summary>
              {row.cluster} · {row.data.title} · {row.status}
            </summary>
            <dl>
              {Object.entries({ ...row.data, ...row.privateData }).map(([k, v]) => (
                <div key={k} className="my-2 break-words text-sm">
                  <dt className="font-bold">{k.replaceAll("_", " ")}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            {[
              ...row.data.photos.split("\n"),
              ...Object.entries(row.privateData ?? {})
                .filter(([k]) =>
                  ["identity_reference", "ownership_proof", "ursb_document", "representative_proof"].includes(k),
                )
                .map(([k, v]) => k + ":" + v),
            ].map((line) => (
              <button
                key={line}
                onClick={async (e) => {
                  const target = e.currentTarget;
                  try {
                    const image = await api.spaces<string>("/media/" + line.split(":")[1] + "/admin");
                    const img = new Image();
                    img.src = image;
                    target.replaceChildren(img);
                  } catch (err) {
                    set(errorMessage(err));
                  }
                }}
              >
                Inspect {line.split(":")[0]}
              </button>
            ))}
            <details>
              <summary>Call and decision history</summary>
              {row.history?.map((h, i) => (
                <p className="break-all text-sm" key={i}>
                  {Object.values(h).join(" · ")}
                </p>
              ))}
            </details>
            {row.status === "verification_in_progress" ? (
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void decide(row, "approve", Object.fromEntries(new FormData(e.currentTarget)) as Values);
                }}
              >
                <h3>Direct owner call</h3>
                <SpaceFields fields={reviewFields} />
                <button className="rounded-full bg-gold p-3 text-ink-gold">
                  Record call and evaluate approval
                </button>
              </form>
            ) : (
              <button onClick={() => decide(row, "review")}>Start verification</button>
            )}
            <div className="flex gap-4 py-3">
              {["flag", "reject", "blacklist"].map((d) => (
                <button key={d} onClick={() => decide(row, d)}>
                  {d}
                </button>
              ))}
            </div>
          </details>
        ))}
      </div>
    </Fold>
  );
}
