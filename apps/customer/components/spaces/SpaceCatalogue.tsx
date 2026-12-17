"use client";
import { useEffect, useState } from "react";
import {
  commonFields,
  formats,
  companyFields,
  privateFields,
  goods,
  kits,
  type Values,
  type Space,
  type Cluster,
  type Fields,
} from "@peebee/shared";
import { SpaceFields } from "@peebee/shared/space-fields";
import { api, errorMessage, getStoredToken } from "../../lib/api";
import { SpacePhoto, upload } from "./SpaceMedia";
import { Reservations } from "./Reservations";
const primary = "rounded-full bg-gold px-5 py-3 font-bold text-ink-gold disabled:opacity-50";
const panel = "space-y-4 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4";
const general = Object.fromEntries(Object.entries(commonFields).filter(([k]) => k !== "photos"));
const labels: Record<Cluster, string> = {
  homes: "Monthly rent",
  offices: "Rate per period",
  storage: "Rate per capacity unit per period",
  stay: "Base rate",
};
function Editor({ cluster, row, done }: { cluster: Cluster; row?: Space; done: () => void }) {
  const documents = ["identity_reference", "ownership_proof", "ursb_document", "representative_proof"];
  const textFields = (fields: Fields) =>
    Object.fromEntries(Object.entries(fields).filter(([k]) => !documents.includes(k)));
  const [company, set] = useState(row?.privateData?.owner_type === "company");
  const [busy, pending] = useState(false),
    [message, show] = useState("");
  const [stays, setStays] = useState<{ id: string; title: string }[]>([]);
  useEffect(() => {
    if (cluster === "stay")
      api
        .stayHostListings()
        .then((r) => setStays(r.listings))
        .catch((e) => show(errorMessage(e)));
  }, [cluster]);
  return (
    <form
      className={panel}
      onSubmit={async (e) => {
        e.preventDefault();
        const draft = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "draft";
        pending(true);
        try {
          const form = new FormData(e.currentTarget);
          function collect(fields: Fields) {
            return Object.fromEntries(Object.keys(fields).map((k) => [k, String(form.get(k) ?? "")]));
          }
          const files = (form.getAll("images") as File[]).filter((f) => f.size);
          if (
            files.length &&
            String(form.get("categories"))
              .split(",")
              .filter((s) => s.trim()).length !== files.length
          )
            throw Error("Provide one label per photo.");
          const photos = files.length
            ? (
                await Promise.all(
                  files.map(
                    async (file, i) =>
                      String(form.get("categories")).split(",")[i]?.trim() + ":" + (await upload(file)),
                  ),
                )
              ).join("\n")
            : row?.data.photos;
          const privateData = collect({ ...privateFields, ...(company ? companyFields : {}) });
          for (const key of documents.filter((k) => k in privateData)) {
            const file = form.get(key) as File;
            privateData[key] = file.size ? await upload(file, undefined, true) : (row?.privateData?.[key] ?? "");
          }
          await api.spaces("", {
            draft,
            id: row?.id,
            revision: row?.revision,
            cluster,
            data: { ...collect({ ...general, ...formats[cluster] }), photos },
            privateData,
          });
          done();
        } catch (err) {
          show(errorMessage(err));
        } finally {
          pending(false);
        }
      }}
    >
      <h3 className="text-xl font-bold">List a space</h3>
      <p>Share only the neighbourhood. Keep addresses and contact details in the private section.</p>
      <p>{labels[cluster]} in whole currency units. Enter zero for free extras.</p>
      <SpaceFields fields={general} initial={row?.data} />
      <label className="block">
        Photos
        <input className="block w-full p-3" name="images" required={!row} type="file" multiple accept="image/*" />
      </label>
      <input
        className="w-full rounded-xl p-3"
        aria-label="Photo categories"
        name="categories"
        placeholder="One label per photo, e.g. Kitchen, Bedroom"
        required={!row}
      />
      {cluster === "stay" ? (
        <select className="w-full rounded-xl p-3" name="stay_id" required defaultValue={row?.id ?? ""}>
          <option value="">Choose your Stay draft</option>
          {stays.map((s) => (
            <option value={s.id} key={s.id}>
              {s.title}
            </option>
          ))}
        </select>
      ) : (
        <SpaceFields fields={formats[cluster]} initial={row?.data} />
      )}
      <h3 className="text-lg font-bold">Private verification</h3>
      <p>
        Upload readable photos of your NIN or passport and supporting documents. Assigning a manager authorizes
        operational access once approved. Changes require a fresh review.
      </p>
      <button
        type="button"
        onClick={(e) => {
          const f = e.currentTarget.form!;
          navigator.geolocation.getCurrentPosition(
            ({ coords }) => {
              f.exact_lat.value = coords.latitude;
              f.exact_lng.value = coords.longitude;
            },
            () => show("Enter coordinates manually."),
            { enableHighAccuracy: true },
          );
        }}
      >
        Use current GPS pin
      </button>
      <SpaceFields
        fields={textFields(privateFields)}
        initial={row?.privateData}
        change={(k, v) => {
          if (k === "owner_type") set(v === "company");
        }}
      />
      {company && <SpaceFields fields={textFields(companyFields)} initial={row?.privateData} />}
      {documents.slice(0, company ? 4 : 2).map((k) => (
        <label key={k} className="block">
          {k === "identity_reference" ? "NIN or passport" : k.replaceAll("_", " ")}
          <input
            type="file"
            accept="image/*"
            className="block w-full p-2"
            name={k}
            required={!row?.privateData?.[k]}
          />
        </label>
      ))}
      <p role="status">{message}</p>
      <button disabled={busy} className={primary}>
        Submit for verification
      </button>
      <button value="draft" disabled={busy} className="block p-3">
        Save as private draft
      </button>
    </form>
  );
}
function Request({ row, done }: { row: Space; done: () => void }) {
  const [view, set] = useState(false),
    [message, show] = useState("");
  const d = row.data,
    home = row.cluster === "homes";
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await api.spaces("/bookings", {
            ...Object.fromEntries([...new FormData(e.currentTarget)].filter(([, v]) => v)),
            space: row.id,
            kind: view ? "viewing" : "booking",
          });
          done();
        } catch (err) {
          show(errorMessage(err));
        }
      }}
    >
      {home && (
        <>
          <p>Tenants replace consumables. Report structural, plumbing or electrical faults to the owner here.</p>
          <label>
            <input type="checkbox" checked={view} onChange={(e) => set(e.target.checked)} /> Schedule a viewing
          </label>
        </>
      )}
      <label className="block">
        Start in Uganda (EAT)
        <input type="datetime-local" name="start" required className="block w-full rounded-xl p-3" />
      </label>
      {view ? (
        <input name="units" type="hidden" value="1" />
      ) : (
        <label className="block">
          Number of {(d.unit ?? "month").replaceAll("_", " ")} periods
          <input
            required
            name="units"
            type="number"
            className="block w-full rounded-xl p-3"
            min={d.minimum_months ?? 1}
            defaultValue={d.minimum_months ?? 1}
          />
        </label>
      )}
      {home && !view && d.furnishing !== "furnished" && (
        <select name="kit" className="w-full rounded-xl p-3">
          <option value="">No move-in kit</option>
          {kits.map((k) => (
            <option key={k} value={k}>
              Request {k} from Marketplace
            </option>
          ))}
        </select>
      )}
      {row.cluster === "offices" && (
        <>
          <SpaceFields
            fields={{ company: "?Company or NGO", tin: "?Corporate TIN", extra: "number" }}
            initial={{ extra: "0" }}
          />
          {["projector", "refreshments"].map((k) => (
            <label className="block" key={k}>
              <input name={k} type="checkbox" value="yes" /> Add {k}
            </label>
          ))}
        </>
      )}
      {row.cluster === "storage" && (
        <>
          <SpaceFields fields={{ quantity: "positive", category: goods }} />
          <label className="block">
            <input name="permitted" type="checkbox" value="yes" required /> I declare only permitted goods. No
            hazardous, flammable, illegal or unlicensed items.
          </label>
        </>
      )}
      <p>{message}</p>
      <button className={primary}>Send request and review price</button>
    </form>
  );
}
export function SpaceCatalogue({ cluster }: { cluster: Cluster }) {
  const [tab, select] = useState(() =>
      typeof window !== "undefined" && new URLSearchParams(window.location.search).has("bookings")
        ? "Bookings"
        : cluster === "stay"
          ? "Host"
          : "Explore",
    ),
    [rows, setRows] = useState<Space[]>([]),
    [message, show] = useState("");
  const [edit, setEdit] = useState<Space | null>(),
    [low, toggle] = useState(true),
    [q, search] = useState(""),
    [filters, filter] = useState<Values>({});
  useEffect(() => {
    toggle(localStorage.getItem("spaces.low") === "yes");
  }, []);
  useEffect(() => {
    let live = true;
    setRows([]);
    show("");
    if (tab !== "Bookings")
      api
        .spaces<Space[]>(tab === "Host" ? "/mine" : "?cluster=" + cluster)
        .then((data) => {
          if (live) setRows(data.filter((r) => r.cluster === cluster));
        })
        .catch((e) => {
          if (live) show(errorMessage(e));
        });
    return () => {
      live = false;
    };
  }, [cluster, tab, edit]);
  const visible = rows.filter(
    ({ data: d }) =>
      Object.values(d).join(" ").toLowerCase().includes(q.toLowerCase()) &&
      Object.entries(filters).every(([k, v]) => !v || (Number.isFinite(+v) ? +d[k] >= +v : d[k] === v)),
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {(cluster === "stay" ? ["Bookings", "Host"] : ["Explore", "Bookings", "Host"]).map((t) => (
          <button
            key={t}
            onClick={() => {
              select(t);
              setEdit(undefined);
            }}
            className={tab === t ? primary : "rounded-full border px-4 py-2"}
          >
            {cluster === "stay" && t === "Host" ? "Verify Stay ownership" : t}
          </button>
        ))}
      </div>
      {message && <p role="alert">{message}</p>}
      {tab !== "Explore" && !getStoredToken() ? (
        <a href="/login">Sign in to continue</a>
      ) : tab === "Host" ? (
        edit !== undefined ? (
          <>
            <button onClick={() => setEdit(undefined)}>Back to listings</button>
            <Editor cluster={cluster} row={edit ?? undefined} done={() => setEdit(undefined)} />
          </>
        ) : (
          <>
            <button className={primary} onClick={() => setEdit(null)}>
              Add listing
            </button>
            {rows.map((r) => (
              <button
                key={r.id}
                className="block w-full rounded-xl border p-4 text-left"
                onClick={() => setEdit(r)}
              >
                {r.data.title} · {r.status.replaceAll("_", " ")} · Edit
              </button>
            ))}
          </>
        )
      ) : tab === "Bookings" ? (
        <Reservations cluster={cluster} low={low} />
      ) : (
        <>
          <input
            className="w-full rounded-2xl p-4"
            placeholder="Search neighbourhood or amenity"
            aria-label="Search spaces"
            value={q}
            onChange={(e) => search(e.target.value)}
          />
          <details className={panel}>
            <summary>Filters</summary>
            <div className="grid grid-cols-2 gap-3">
              {Object.entries({ power_tier: commonFields.power_tier, ...formats[cluster] })
                .filter(([, v]) => Array.isArray(v) || v === "positive" || v === "number")
                .map(([k, v]) => (
                  <label key={k} className="text-sm">
                    {k.replaceAll("_", " ")}
                    {typeof v === "string" ? (
                      <input
                        className="w-full rounded-xl p-2"
                        type="number"
                        placeholder="Minimum"
                        onChange={(e) => filter({ ...filters, [k]: e.target.value })}
                      />
                    ) : (
                      <select
                        className="w-full rounded-xl p-2"
                        onChange={(e) => filter({ ...filters, [k]: e.target.value })}
                      >
                        <option value="">Any</option>
                        {v.map((x) => (
                          <option key={x} value={x}>
                            {x.replaceAll("_", " ")}
                          </option>
                        ))}
                      </select>
                    )}
                  </label>
                ))}
            </div>
          </details>
          <label>
            <input
              type="checkbox"
              checked={low}
              onChange={(e) => {
                toggle(e.target.checked);
                localStorage.setItem("spaces.low", e.target.checked ? "yes" : "no");
              }}
            />{" "}
            Low-data mode · hide photos
          </label>
          {!visible.length && !message && <p>No verified spaces match your search.</p>}
          {visible.map((r) => (
            <article key={r.id} className={panel}>
              {!low && <SpacePhoto line={r.data.photos.split("\n")[0]} />}
              <h2 className="text-xl font-bold">{r.data.title}</h2>
              <p>
                {r.data.zone} · {r.data.district} · Within {r.data.public_radius_meters} m
              </p>
              <p className="font-bold">
                {r.data.pricing_currency} {Number(r.data.rate).toLocaleString()} / {r.data.capacity_unit ?? ""}{" "}
                {r.data.unit ?? "month"}
              </p>
              <details className="space-y-4">
                <summary>Details and availability</summary>
                {!low &&
                  r.data.photos
                    .split("\n")
                    .slice(1)
                    .map((line) => <SpacePhoto key={line} line={line} />)}
                <dl>
                  {Object.entries(r.data)
                    .filter(([k]) => !["photos", "title", "rate"].includes(k))
                    .map(([k, v]) => (
                      <div className="flex justify-between gap-3 border-b py-2 text-sm" key={k}>
                        <dt>{k.replaceAll("_", " ")}</dt>
                        <dd className="max-w-[60%] break-words text-right font-semibold">
                          {v.replaceAll("_", " ")}
                        </dd>
                      </div>
                    ))}
                </dl>
                {getStoredToken() ? (
                  <Request row={r} done={() => select("Bookings")} />
                ) : (
                  <a href="/login">Sign in to request</a>
                )}
              </details>
            </article>
          ))}
        </>
      )}
    </div>
  );
}
