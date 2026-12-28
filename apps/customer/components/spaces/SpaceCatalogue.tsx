"use client";

import { Building2, ChevronDown, ChevronRight, ChevronUp, MapPin, Navigation, Plus, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { DateTimePicker } from "@peebee/shared/date-time-picker";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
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
import { Select } from "@peebee/shared/select";
import { SpaceFields } from "@peebee/shared/space-fields";
import { FilterSearchBar, FilterSearchDock } from "../FilterSearchBar";
import { api, errorMessage, getStoredToken } from "../../lib/api";
import { useRegisterNavBack } from "../../lib/nav-primary-action";
import { homeLeaseEstimate } from "../../lib/home-lease-estimate";
import { isSpacePriceFilter, matchesSpaceDiscoveryFilters } from "../../lib/space-discovery-filters";
import { SpacePhoto, upload } from "./SpaceMedia";
import { Reservations } from "./Reservations";
import "./spaces.css";

function formatFieldTitle(key: string): string {
  return key.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function listingTerm(key: string, value: string, currency: string) {
  const priceTerms: Record<string, string> = {
    deposit: "Refundable deposit",
    move_out_cleaning: "Move-out cleaning fee",
    projector: "Projector add-on",
    refreshments: "Refreshments add-on",
    extra_hour: "Extra hour",
  };
  const amount = Number(value);
  if (priceTerms[key] && value.trim() && Number.isFinite(amount)) {
    return { label: priceTerms[key], value: `${currency} ${amount.toLocaleString("en-UG")}${key === "deposit" ? " · due with first rent" : key === "move_out_cleaning" ? " · at move-out" : ""}` };
  }
  return { label: key.replaceAll("_", " "), value: value.replaceAll("_", " ") };
}

function formatOptionLabel(value: string): string {
  const spaced = value.replaceAll("_", " ");
  return spaced.length ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : spaced;
}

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
  const [busy, pending] = useState(false);
  const [message, show] = useState("");
  const [stays, setStays] = useState<{ id: string; title: string }[]>([]);

  useRegisterNavBack(true, done);

  useEffect(() => {
    if (cluster === "stay")
      api
        .stayHostListings()
        .then((r) => setStays(r.listings))
        .catch((e) => show(errorMessage(e)));
  }, [cluster]);

  return (
    <form
      className="sp-stack"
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
      <div className="sp-card sp-card--pad sp-stack-sm">
        <h3 className="text-xl font-bold">List a space</h3>
        <p className="text-sm text-ink-500">
          Share only the neighbourhood. Keep addresses and contact details in the private section.
        </p>
        <p className="text-xs text-ink-500">{labels[cluster]} in whole currency units. Enter zero for free extras.</p>
        <SpaceFields fields={general} initial={row?.data} />
        <label className="sp-file-box">
          <span>Photos</span>
          <input name="images" required={!row} type="file" multiple accept="image/*" />
        </label>
        <label className="sp-label">
          Photo labels
          <input
            className="sp-field"
            aria-label="Photo categories"
            name="categories"
            placeholder="One label per photo, e.g. Kitchen, Bedroom"
            required={!row}
          />
        </label>
        {cluster === "stay" ? (
          <label className="sp-label">
            Stay draft
            <Select
              sizing="stretch"
              className="sp-field"
              name="stay_id"
              required
              defaultValue={row?.id ?? ""}
              aria-label="Stay draft"
            >
              <option value="">Choose your Stay draft</option>
              {stays.map((s) => (
                <option value={s.id} key={s.id}>
                  {s.title}
                </option>
              ))}
            </Select>
          </label>
        ) : (
          <SpaceFields fields={formats[cluster]} initial={row?.data} />
        )}
      </div>

      <div className="sp-card sp-card--pad sp-stack-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-bold">Private verification</h3>
          <button
            type="button"
            className="sp-btn-sm"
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
            <Navigation size={14} aria-hidden /> Use current GPS pin
          </button>
        </div>
        <p className="text-sm text-ink-500">
          Upload readable photos of your NIN or passport and supporting documents. Assigning a manager authorizes
          operational access once approved. Changes require a fresh review.
        </p>
        <SpaceFields
          fields={textFields(privateFields)}
          initial={row?.privateData}
          change={(k, v) => {
            if (k === "owner_type") set(v === "company");
          }}
        />
        {company && <SpaceFields fields={textFields(companyFields)} initial={row?.privateData} />}
        <div className="grid gap-3 sm:grid-cols-2">
          {documents.slice(0, company ? 4 : 2).map((k) => (
            <label key={k} className="sp-file-box capitalize">
              <span>{k === "identity_reference" ? "NIN or passport" : k.replaceAll("_", " ")}</span>
              <input type="file" accept="image/*" name={k} required={!row?.privateData?.[k]} />
            </label>
          ))}
        </div>
      </div>

      {message && (
        <div role="status" className="sp-banner sp-banner--gold">
          {message}
        </div>
      )}

      <div className="sp-stack-sm">
        <button disabled={busy} className="ph-primary">
          {busy ? "Submitting…" : "Submit for verification"}
        </button>
        <button value="draft" disabled={busy} className="ph-secondary">
          Save as private draft
        </button>
      </div>
    </form>
  );
}

function Request({ row, done }: { row: Space; done: () => void }) {
  const [view, set] = useState(false);
  const [message, show] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const intent = useRef<{ body: string; key: string } | null>(null);
  const d = row.data;
  const home = row.cluster === "homes";
  const [units, setUnits] = useState(d.minimum_months ?? "1");
  const lease = home && !view ? homeLeaseEstimate(d, units) : null;
  const money = (value: number) => lease ? `${lease.currency} ${value.toLocaleString("en-UG")}` : "";

  return (
    <form
      className="sp-stack-sm pt-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (inFlight.current) return;
        const payload = {
          ...Object.fromEntries([...new FormData(e.currentTarget)].filter(([, v]) => v)),
          space: row.id, kind: view ? "viewing" : "booking",
        };
        const body = JSON.stringify(payload);
        if (intent.current?.body !== body) intent.current = { body, key: crypto.randomUUID() };
        inFlight.current = true;
        setBusy(true);
        show("");
        try {
          await api.spaces("/bookings", { ...payload, requestKey: intent.current.key });
          done();
        } catch (err) {
          show(errorMessage(err));
        } finally {
          inFlight.current = false;
          setBusy(false);
        }
      }}
    >
      {home && (
        <>
          <div className="filter-bar">
            <button type="button" aria-pressed={!view} onClick={() => set(false)}>
              Book home
            </button>
            <button type="button" aria-pressed={view} onClick={() => set(true)}>
              Schedule a viewing
            </button>
          </div>
          <p className="text-xs text-ink-500">
            Tenants replace consumables. Report structural, plumbing or electrical faults to the owner here.
          </p>
        </>
      )}
      <label className="sp-label">
        Start in Uganda (EAT)
        <DateTimePicker aria-label="Start in Uganda (EAT)" name="start" required className="sp-field" />
      </label>
      {view ? (
        <input name="units" type="hidden" value="1" />
      ) : (
        <label className="sp-label">
          {home ? "Months in your lease" : `Number of ${(d.unit ?? "month").replaceAll("_", " ")} periods`}
          <input
            required
            name="units"
            type="number"
            className="sp-field"
            min={d.minimum_months ?? 1}
            value={units}
            onChange={(e) => setUnits(e.target.value)}
          />
        </label>
      )}
      {home && !view && (
        <div className="sp-card sp-card--pad sp-stack-sm" aria-live="polite">
          <h3 className="text-sm font-bold">Estimated rent for your requested term</h3>
          {lease ? (
            <>
              <dl className="sp-kv-list">
                <div className="sp-kv-row"><dt>Monthly rent</dt><dd>{money(lease.monthlyRent)}</dd></div>
                <div className="sp-kv-row"><dt>Refundable security deposit</dt><dd>{money(lease.deposit)}</dd></div>
                <div className="sp-kv-row"><dt>First rent + deposit</dt><dd>{money(lease.firstPayment)}</dd></div>
                <div className="sp-kv-row"><dt>Remaining rent ({lease.months - 1} {lease.months === 2 ? "month" : "months"})</dt><dd>{money(lease.remainingRent)}</dd></div>
                <div className="sp-kv-row font-bold"><dt>Total rent + deposit for {lease.months} {lease.months === 1 ? "month" : "months"}</dt><dd>{money(lease.totalRentAndDeposit)}</dd></div>
              </dl>
              <p className="text-xs text-ink-500">
                Only the first month’s rent and refundable deposit are included in the initial rent payment. Later rent is paid separately.
                The total above includes the deposit, not any separately listed move-out fees, utilities or optional kit purchases.
                {lease.currency === "USD" && " The final checkout amount uses the configured conversion rate for live bookings."}
              </p>
            </>
          ) : (
            <p className="text-xs text-ink-500">A lease estimate is unavailable. Check the number of months and listing terms before requesting.</p>
          )}
          <p className="text-xs text-ink-500">This is a listing estimate, not a confirmed booking or final invoice. Review the accepted terms in Bookings before paying.</p>
        </div>
      )}
      {home && !view && d.furnishing !== "furnished" && (
        <label className="sp-label">
          Optional move-in kit
          <Select sizing="stretch" name="kit" className="sp-field" aria-label="Optional move-in kit">
            <option value="">No move-in kit</option>
            {kits.map((k) => (
              <option key={k} value={k}>
                Request {k} from Marketplace
              </option>
            ))}
          </Select>
        </label>
      )}
      {row.cluster === "offices" && (
        <>
          <SpaceFields
            fields={{ company: "?Company or NGO", tin: "?Corporate TIN", extra: "number" }}
            initial={{ extra: "0" }}
          />
          <div className="flex flex-wrap gap-3 text-sm">
            {["projector", "refreshments"].map((k) => (
              <label className="inline-flex items-center gap-2 font-medium capitalize" key={k}>
                <input name={k} type="checkbox" value="yes" /> Add {k}
              </label>
            ))}
          </div>
        </>
      )}
      {row.cluster === "storage" && (
        <>
          <SpaceFields fields={{ quantity: "positive", category: goods }} />
          <label className="flex items-start gap-2.5 text-xs text-ink-500">
            <input name="permitted" type="checkbox" value="yes" required className="mt-0.5" />
            <span>
              I declare only permitted goods. No hazardous, flammable, illegal or unlicensed items.
            </span>
          </label>
        </>
      )}
      {message && (
        <div role="alert" className="sp-banner sp-banner--danger">
          {message}
        </div>
      )}
      <p className="text-xs text-ink-500">
        {view ? "The host will receive a viewing request. The time isn’t confirmed yet, and there’s no payment."
          : "The host will receive a booking request. You can review the amount in Bookings before paying once the host accepts."}
      </p>
      <button className="ph-primary" disabled={busy}>{busy ? "Sending…" : view ? "Send viewing request" : "Send booking request"}</button>
    </form>
  );
}

export function SpaceCatalogue({ cluster, initialHost = false }: { cluster: Cluster; initialHost?: boolean }) {
  const [tab, select] = useState(() =>
    typeof window !== "undefined" && new URLSearchParams(window.location.search).has("bookings")
      ? "Bookings"
      : cluster === "stay" || initialHost
        ? "Host"
        : "Explore",
  );
  const [rows, setRows] = useState<Space[]>([]);
  const [message, show] = useState("");
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [edit, setEdit] = useState<Space | null>();
  const [low, toggle] = useState(true);
  const [q, search] = useState("");
  const [filters, filter] = useState<Values>({});
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    toggle(localStorage.getItem("spaces.low") === "yes");
  }, []);

  useEffect(() => {
    let live = true;
    setRows([]);
    show("");
    setLoading(tab !== "Bookings");
    if (tab !== "Bookings")
      api
        .spaces<Space[]>(tab === "Host" ? "/mine" : "?cluster=" + cluster)
        .then((data) => {
          if (live) setRows(data.filter((r) => r.cluster === cluster));
        })
        .catch((e) => {
          if (live) show(errorMessage(e));
        })
        .finally(() => { if (live) setLoading(false); });
    return () => {
      live = false;
    };
  }, [cluster, tab, edit, retry]);

  const tabOptions = useMemo(
    () =>
      (cluster === "stay" ? ["Bookings", "Host"] : ["Explore", "Bookings", "Host"]).map((t) => ({
        id: t,
        label: cluster === "stay" && t === "Host" ? "Verify Stay ownership" : t,
      })),
    [cluster],
  );

  const filterFields = { pricing_currency: commonFields.pricing_currency, power_tier: commonFields.power_tier, ...formats[cluster] };
  const visible = rows.filter(
    ({ data: d }) =>
      Object.values(d).join(" ").toLowerCase().includes(q.toLowerCase()) &&
      matchesSpaceDiscoveryFilters(d, filters, filterFields),
  );

  const activeFilterCount = Object.values(filters).filter(Boolean).length;

  return (
    <div className="sp-stack">
      {tab === "Explore" && cluster !== "stay" ? (
        <FilterSearchDock>
          <FilterSearchBar
            tabs={tabOptions}
            activeId={tab}
            onSelect={(next) => {
              select(next);
              setEdit(undefined);
            }}
            query={q}
            onQueryChange={search}
            placeholder="Search neighbourhood or amenity"
            ariaLabel="Spaces sections"
            searchAriaLabel="Search spaces"
            trailingActions={
              <button
                type="button"
                aria-label="Filters"
                aria-pressed={filtersOpen}
                onClick={() => setFiltersOpen((v) => !v)}
                className="filter-search-action"
              >
                <SlidersHorizontal size={18} aria-hidden />
              </button>
            }
          />
        </FilterSearchDock>
      ) : (
        <div className="filter-bar" role="tablist" aria-label="Spaces sections">
          {tabOptions.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => {
                select(t.id);
                setEdit(undefined);
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {message && (
        <div role="alert" className="sp-banner sp-banner--danger">
          {message} <button type="button" className="font-semibold underline" onClick={() => setRetry(n => n + 1)}>Retry</button>
        </div>
      )}

      {tab !== "Explore" && !getStoredToken() ? (
        <div className="ph-empty">
          <span className="ph-icon-chip">
            <Building2 size={22} aria-hidden />
          </span>
          <p className="text-sm text-ink-500">Sign in to view your bookings or manage listings.</p>
          <Link className="ph-primary" href="/login">
            Sign in to continue
          </Link>
        </div>
      ) : tab === "Host" ? (
        edit !== undefined ? (
          <div className="sp-stack-sm">
            <div className="sp-subbar">
              <button type="button" className="sp-btn-sm" onClick={() => setEdit(undefined)}>
                Back to listings
              </button>
            </div>
            <Editor cluster={cluster} row={edit ?? undefined} done={() => setEdit(undefined)} />
          </div>
        ) : (
          <div className="sp-stack-sm">
            <button type="button" className="ph-primary" onClick={() => setEdit(null)}>
              <Plus size={18} aria-hidden /> Add listing
            </button>
            {rows.length > 0 ? (
              <ul className="ph-list-rows">
                {rows.map((r) => (
                  <li key={r.id}>
                    <button type="button" onClick={() => setEdit(r)}>
                      <span className="ph-icon-chip">
                        <Building2 size={20} aria-hidden />
                      </span>
                      <span>
                        <strong>{r.data.title}</strong>
                        <small className="capitalize">{r.status.replaceAll("_", " ")} · Tap to edit</small>
                      </span>
                      <ChevronRight size={18} className="text-ink-500" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            ) : !message ? (
              <div className="ph-empty">
                <p role="status" className="text-sm text-ink-500">{loading ? "Loading listings…" : "No listings in this category yet."}</p>
              </div>
            ) : null}
          </div>
        )
      ) : tab === "Bookings" ? (
        <Reservations cluster={cluster} low={low} />
      ) : (
        <>
          <div className="sp-subbar">
            <button
              type="button"
              className="sp-btn-sm"
              aria-expanded={filtersOpen}
              onClick={() => setFiltersOpen((v) => !v)}
            >
              <SlidersHorizontal size={15} aria-hidden />
              Filters
              {activeFilterCount > 0 && <span className="sp-pill sp-pill--gold">{activeFilterCount}</span>}
            </button>
            <label className="inline-flex cursor-pointer items-center gap-2 font-semibold">
              <input
                type="checkbox"
                checked={low}
                onChange={(e) => {
                  toggle(e.target.checked);
                  localStorage.setItem("spaces.low", e.target.checked ? "yes" : "no");
                }}
              />
              Low-data mode · hide photos
            </label>
          </div>

          {filtersOpen && (
            <div className="sp-card sp-card--pad sp-stack-sm">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold">Filter listings</h2>
                {activeFilterCount > 0 && (
                  <button type="button" className="text-xs font-bold underline" onClick={() => filter({})}>
                    Clear all
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                {Object.entries(filterFields)
                  .filter(([, v]) => Array.isArray(v) || v === "positive" || v === "number")
                  .map(([k, v]) => {
                    const title = formatFieldTitle(k);
                    const priceFilter = isSpacePriceFilter(k);
                    return (
                      <label key={k} className="sp-label capitalize">
                        {priceFilter ? `Maximum ${title}` : typeof v === "string" ? `Minimum ${title}` : title}
                        {typeof v === "string" ? (
                          <input
                            className="sp-field"
                            type="number"
                            min={0}
                            aria-label={priceFilter ? `Maximum ${title}` : `Minimum ${title}`}
                            disabled={priceFilter && !filters.pricing_currency}
                            placeholder={priceFilter ? (filters.pricing_currency || "Select currency first") : "Minimum"}
                            value={filters[k] ?? ""}
                            onChange={(e) => filter({ ...filters, [k]: e.target.value })}
                          />
                        ) : (
                          <Select
                            sizing="stretch"
                            className="sp-field font-normal normal-case"
                            aria-label={title}
                            value={filters[k] ?? ""}
                            onValueChange={(next) => filter((previous) => {
                              const updated = { ...previous, [k]: next };
                              if (k === "pricing_currency" && next !== previous.pricing_currency) {
                                for (const key of Object.keys(updated)) if (isSpacePriceFilter(key)) delete updated[key];
                              }
                              return updated;
                            })}
                          >
                            <option value="">Any</option>
                            {v.map((x) => (
                              <option key={x} value={x}>
                                {formatOptionLabel(x)}
                              </option>
                            ))}
                          </Select>
                        )}
                      </label>
                    );
                  })}
              </div>
            </div>
          )}

          {!visible.length && !message && (
            <div className="ph-empty">
              <span className="ph-icon-chip">
                <Building2 size={22} aria-hidden />
              </span>
              <p role="status" className="text-sm text-ink-500">{loading ? "Loading verified spaces…" : "No verified spaces match your search."}</p>
            </div>
          )}

          <div className="sp-stack">
            {visible.map((r) => {
              const isOpen = expandedId === r.id;
              const photoLines = (r.data.photos ?? "").split("\n").filter(Boolean);
              const highlights = [r.data.furnishing, r.data.power_tier, r.data.bedrooms ? `${r.data.bedrooms} beds` : ""]
                .filter(Boolean)
                .map((h) => h.replaceAll("_", " "));

              return (
                <article key={r.id} className="sp-card sp-card--flush">
                  <div className={`sp-photo-banner sp-photo-banner--${cluster}`}>
                    {!low && photoLines[0] && <SpacePhoto line={photoLines[0]} cover />}
                    <div className="sp-photo-scrim" />
                    <div className="sp-photo-top">
                      <span className="sp-photo-chip">
                        <ShieldCheck size={13} aria-hidden /> Verified
                      </span>
                      {photoLines.length > 1 && !low && (
                        <span className="sp-photo-chip">{photoLines.length} photos</span>
                      )}
                    </div>
                    <div className="sp-photo-bottom">
                      <span className="sp-photo-loc">
                        <MapPin size={14} aria-hidden /> {r.data.zone} · {r.data.district} · Within{" "}
                        {r.data.public_radius_meters} m
                      </span>
                    </div>
                  </div>

                  <div className="sp-stack-sm p-4">
                    <h2 className="text-lg font-bold leading-snug">{r.data.title}</h2>

                    {highlights.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {highlights.map((h) => (
                          <span key={h} className="sp-pill sp-pill--muted capitalize">
                            {h}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="sp-divider flex flex-wrap items-center justify-between gap-2 pt-2.5">
                      <p className="text-base font-bold">
                        {r.data.pricing_currency} {Number(r.data.rate).toLocaleString()}{" "}
                        <small className="text-xs font-normal text-ink-500">
                          / {r.data.capacity_unit ? `${r.data.capacity_unit} ` : ""}
                          {(r.data.unit ?? "month").replaceAll("_", " ")}
                        </small>
                      </p>
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        className="sp-btn-sm"
                        onClick={() => setExpandedId(isOpen ? null : r.id)}
                      >
                        Details and availability
                        {isOpen ? <ChevronUp size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />}
                      </button>
                    </div>

                    {isOpen && (
                      <div className="sp-divider sp-stack-sm pt-3">
                        {!low && photoLines.length > 1 && (
                          <div className="grid gap-2.5 sm:grid-cols-2">
                            {photoLines.slice(1).map((line) => (
                              <SpacePhoto key={line} line={line} />
                            ))}
                          </div>
                        )}
                        <dl className="sp-kv-list">
                          {Object.entries(r.data)
                            .filter(([k]) => !["photos", "title", "rate"].includes(k))
                            .map(([k, v]) => {
                              const term = listingTerm(k, v, r.data.pricing_currency || "UGX");
                              return <div className="sp-kv-row" key={k}><dt>{term.label}</dt><dd>{term.value}</dd></div>;
                            })}
                        </dl>
                        {getStoredToken() ? (
                          <Request row={r} done={() => select("Bookings")} />
                        ) : (
                          <Link className="ph-primary" href="/login">
                            Sign in to request
                          </Link>
                        )}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
