import { useState } from "react";
import { HOME_CITY_LIMIT, type HomeCity } from "@peebee/shared";
import { MapPin, Plus, Trash2 } from "lucide-react";

type Point = Pick<HomeCity, "lat" | "lng">;
const rad = Math.PI / 180;
const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, n));
function project(p: Point, size: number) {
  return {
    x: ((p.lng + 180) * size) / 360,
    y: (size * (1 - Math.asinh(Math.tan(p.lat * rad)) / Math.PI)) / 2,
  };
}
function unproject(x: number, y: number, size: number): Point {
  return {
    lng: +((((((x / size) * 360) % 360) + 360) % 360) - 180).toFixed(6),
    lat: +clamp(
      Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / size))) / rad,
      -85,
      85,
    ).toFixed(6),
  };
}
function fitZoom(c: HomeCity) {
  return clamp(
    Math.floor(
      Math.log2((116 * 40030 * Math.cos(c.lat * rad)) / (256 * c.radius)),
    ),
    2,
    18,
  );
}
function CoverageMap({
  city,
  cities,
  onPick,
}: {
  city: HomeCity;
  cities: HomeCity[];
  onPick: (p: Point) => void;
}) {
  const [manual, setManual] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const z = manual ?? fitZoom(city),
    n = 2 ** z,
    size = 256 * n;
  const center = project(city, size);
  const tiles = [];
  for (
    let y = Math.floor((center.y - 150) / 256);
    y <= Math.floor((center.y + 150) / 256);
    y++
  ) {
    if (y < 0 || y >= n) continue;
    for (
      let x = Math.floor((center.x - 384) / 256);
      x <= Math.floor((center.x + 384) / 256);
      x++
    ) {
      const url =
        "https://tile.openstreetmap.org/" +
        z +
        "/" +
        ((x + n) % n) +
        "/" +
        y +
        ".png";
      tiles.push(
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={url}
          src={url}
          alt=""
          draggable={false}
          loading="lazy"
          onError={() => setFailed(true)}
          className="absolute max-w-none"
          style={{
            left: "calc(50% + " + (x * 256 - center.x) + "px)",
            top: y * 256 - center.y + 150,
            width: 256,
            height: 256,
          }}
        />,
      );
    }
  }
  return (
    <div className="space-y-2">
      <div
        className="relative mx-auto w-full max-w-3xl overflow-hidden rounded-2xl border border-[var(--border-faint)]"
        style={{ height: 300 }}
      >
        <button
          type="button"
          aria-label="Pick city centre on map. Use arrow keys to move the pin."
          className="absolute inset-0 w-full cursor-crosshair overflow-hidden"
          onClick={(e) => {
            if (!e.detail) return;
            const box = e.currentTarget.getBoundingClientRect();
            onPick(
              unproject(
                center.x + e.clientX - box.left - box.width / 2,
                center.y + e.clientY - box.top - box.height / 2,
                size,
              ),
            );
          }}
          onKeyDown={(e) => {
            const delta: Record<string, number[]> = {
              ArrowUp: [0, -1],
              ArrowDown: [0, 1],
              ArrowLeft: [-1, 0],
              ArrowRight: [1, 0],
            };
            const d = delta[e.key];
            if (!d) return;
            e.preventDefault();
            onPick(unproject(center.x + d[0] * 16, center.y + d[1] * 16, size));
          }}
        >
          {tiles}
          <svg
            aria-hidden
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            {[...cities.filter((c) => c !== city), city].map((c, i) => {
              const p = project(c, size);
              const dx = p.x - center.x;
              const x =
                  "calc(50% + " + (dx - size * Math.round(dx / size)) + "px)",
                y = 150 + p.y - center.y;
              return (
                <g
                  key={i}
                  className={c === city ? "text-gold" : "text-ink"}
                  opacity={c === city ? 1 : 0.45}
                >
                  <circle
                    cx={x}
                    cy={y}
                    r={c.radius / ((40030 * Math.cos(c.lat * rad)) / size)}
                    stroke="currentColor"
                    strokeWidth={2}
                    fill="currentColor"
                    fillOpacity={0.16}
                  />
                  <circle cx={x} cy={y} r={5} fill="currentColor" />
                </g>
              );
            })}
          </svg>
          <MapPin
            aria-hidden
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-full fill-gold text-ink"
            size={31}
          />
        </button>
        <div className="absolute left-2 top-2 grid overflow-hidden rounded-xl bg-cream text-ink shadow">
          {([1, -1] as const).map((d) => (
            <button
              type="button"
              className="h-11 w-11 text-xl"
              key={d}
              aria-label={d === 1 ? "Zoom in" : "Zoom out"}
              onClick={() => setManual(clamp(z + d, 2, 18))}
            >
              {d === 1 ? "+" : "−"}
            </button>
          ))}
        </div>
        <a
          className="absolute bottom-0 right-0 bg-cream px-2 py-1 text-xs text-ink underline"
          target="_blank"
          rel="noreferrer"
          href="https://www.openstreetmap.org/copyright"
        >
          © OpenStreetMap contributors
        </a>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span>
          Radius {city.radius} km · Diameter{" "}
          {Number((2 * city.radius).toFixed(3))} km
        </span>
        <button
          type="button"
          className="min-h-11 font-bold underline"
          onClick={() => setManual(null)}
        >
          Fit coverage
        </button>
      </div>
      {failed && (
        <p role="status">
          Some map tiles couldn’t load. You can still enter coordinates below.
        </p>
      )}
    </div>
  );
}
const field =
  "mt-1 block min-h-11 w-full rounded-xl border border-[var(--border-faint)] px-3 py-2 text-sm";
export function CityCoverage({
  cities,
  onChange,
}: {
  cities: HomeCity[];
  onChange: (next: HomeCity[]) => void;
}) {
  const [selected, select] = useState(0);
  const [confirm, ask] = useState(false);
  const index = Math.min(selected, cities.length - 1);
  const city = cities[index];
  function choose(i: number) {
    select(i);
    ask(false);
  }
  function update(patch: Partial<HomeCity>) {
    ask(false);
    onChange(cities.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  }
  const duplicate =
    city &&
    cities.some(
      (c, i) =>
        i !== index &&
        c.name.trim().normalize().toLowerCase() ===
          city.name.trim().normalize().toLowerCase(),
    );
  const validPoint =
    city &&
    Number.isFinite(city.lat) &&
    Math.abs(city.lat) <= 85 &&
    Number.isFinite(city.lng) &&
    Math.abs(city.lng) <= 180 &&
    city.radius > 0 &&
    city.radius <= 20000;
  return (
    <section id="cities" className="home-card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-bold">Cities &amp; coverage ({cities.length})</h2>
        <button
          type="button"
          className="admin-btn-gold inline-flex min-h-11 items-center gap-2 px-4"
          disabled={cities.length >= HOME_CITY_LIMIT}
          onClick={() => {
            onChange([
              ...cities,
              {
                name: "",
                lat: city?.lat || 0,
                lng: city?.lng || 0,
                radius: 10,
                art: "urban",
              },
            ]);
            choose(cities.length);
          }}
        >
          <Plus size={18} />
          Add city
        </button>
      </div>
      <p className="text-sm text-ink-500">
        Choose which skyline nearby areas see on Home. Exact city names take
        priority. Where circles overlap, the nearest centre wins. The customer’s
        location, weather and service availability stay unchanged.
      </p>
      {!city ? (
        <p>All areas use the generic skyline.</p>
      ) : (
        <>
          <label className="block text-sm font-bold">
            Edit city
            <select
              className={field}
              value={index}
              onChange={(e) => choose(Number(e.target.value))}
            >
              {cities.map((c, i) => (
                <option key={i} value={i}>
                  {c.name || "New city"} ·{" "}
                  {Number.isFinite(c.radius) ? c.radius : "—"} km
                </option>
              ))}
            </select>
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">
              City name
              <input
                className={field}
                required
                maxLength={80}
                value={city.name}
                onChange={(e) => update({ name: e.target.value })}
              />
            </label>
            <label className="text-sm">
              Home artwork
              <select
                className={field}
                value={city.art}
                onChange={(e) =>
                  update({ art: e.target.value as HomeCity["art"] })
                }
              >
                <option value="urban">Other cities – hillside</option>
                <option value="towers">Kampala towers</option>
                <option value="shore">Entebbe airport</option>
              </select>
            </label>
          </div>
          {duplicate && <p role="alert">This city name is already in use.</p>}
          <p className="text-sm text-ink-500">
            Tap the map to move the centre, or enter decimal coordinates. The
            gold circle shows approximate coverage. Save changes below to apply
            your edits.
          </p>
          {validPoint && (
            <CoverageMap
              key={index}
              city={city}
              cities={cities.filter(
                (c) =>
                  Number.isFinite(c.lat) &&
                  Number.isFinite(c.lng) &&
                  c.radius > 0,
              )}
              onPick={update}
            />
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            {(["lat", "lng", "radius"] as const).map((k) => (
              <label key={k} className="text-sm">
                {
                  {
                    lat: "Latitude",
                    lng: "Longitude",
                    radius: "Coverage radius (km)",
                  }[k]
                }
                <input
                  type="number"
                  required
                  step="any"
                  min={k === "lat" ? -85 : k === "lng" ? -180 : 0}
                  max={k === "lat" ? 85 : k === "lng" ? 180 : 20000}
                  className={field}
                  value={Number.isFinite(city[k]) ? city[k] : ""}
                  onChange={(e) =>
                    update({ [k]: e.currentTarget.valueAsNumber })
                  }
                />
              </label>
            ))}
          </div>
          {!validPoint && (
            <p role="alert">
              Enter latitude from −85 to 85, longitude from −180 to 180 and a
              radius above zero up to 20,000 km.
            </p>
          )}
          {confirm ? (
            <div className="flex flex-wrap items-center gap-4">
              <span>Remove {city.name || "this city"}?</span>
              <button
                type="button"
                className="min-h-11 font-bold"
                onClick={() => {
                  onChange(cities.filter((_, i) => i !== index));
                  choose(0);
                }}
              >
                Confirm removal
              </button>
              <button
                type="button"
                className="min-h-11"
                onClick={() => ask(false)}
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="inline-flex min-h-11 items-center gap-2 text-sm"
              onClick={() => ask(true)}
            >
              <Trash2 size={16} />
              Remove city
            </button>
          )}
        </>
      )}
    </section>
  );
}
