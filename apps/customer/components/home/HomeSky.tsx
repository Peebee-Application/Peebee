"use client";
import {
  useEffect,
  useLayoutEffect,
  useSyncExternalStore,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  artwork,
  condition,
  forecast,
  skyMode,
  weatherCity,
  weatherCell,
  type Area,
  type Weather,
} from "../../lib/home-sky";
import { KAMPALA_DEFAULT_COORDINATES as defaultArea } from "../../lib/location";
import { isCustomerUiPractice } from "../../lib/practice/mode";
import {
  DEFAULT_HOME_CITIES,
  isPracticeMode,
  validHomeCities,
} from "@peebee/shared";
import {
  getCustomerSettingsSnapshot,
  subscribeCustomerSettings,
} from "../../lib/api";
import "./home-sky.css";

function stored(): Area | undefined {
  for (const key of ["peebee-location-label", "peebee-customer-coordinates"]) {
    try {
      const a = JSON.parse(localStorage.getItem(key) || "null");
      if (key === "peebee-location-label" && !(Date.now() - a.at < 1800000))
        continue;
      if (
        key === "peebee-customer-coordinates" &&
        a?.label === defaultArea.label
      )
        continue;
      if (Number.isFinite(a?.lat) && Number.isFinite(a?.lng))
        return {
          ...a,
          label:
            typeof a.label === "string" && a.label !== "Your area"
              ? a.label
              : "",
        };
    } catch {}
  }
}
/** Time-of-day scenery stays independent of the live forecast and theme. */
function SkyDetails({ mode, weather }: { mode: string; weather: Weather | undefined }) {
  const legacySky = !weather;
  const stars = mode === "night" && (!weather || weather === "clear" || weather === "hot");
  return (
    <>
      <span className="pb-orb" />
      <svg
        className="pb-atmosphere"
        viewBox="0 0 400 138"
        preserveAspectRatio="none"
        fill="currentColor"
      >
        {legacySky && mode === "morning" && (
          <>
            <path
              opacity=".65"
              d="M118 47Q133 39 148 41Q152 31 169 34C181 14 213 17 223 34Q240 30 248 43L270 47Z"
            />
            <path d="M203 69Q223 60 238 62Q241 49 258 55C268 43 284 48 289 57Q302 53 315 65L338 70Z" />
            <path
              opacity=".75"
              d="M295 52Q311 45 321 46Q328 34 344 39C361 22 389 27 395 39L410 41V54Z"
            />
            <path
              opacity=".55"
              d="M-10 88Q23 73 47 80Q68 64 90 79Q101 74 125 87L-10 95Z"
            />
          </>
        )}
        {legacySky && mode === "noon" && (
          <>
            <path d="M83 37C140 39 178 9 252 24C180 20 148 53 83 37Z" />
            <path d="M283 66C321 68 360 39 423 43C362 49 331 77 283 66Z" />
            <path opacity=".5" d="M139 45Q199 24 246 32Q211 32 139 45Z" />
          </>
        )}
        {legacySky && mode === "evening" && (
          <>
            <path d="M-8 29C63 23 109 36 182 29S291 31 355 27C282 37 251 30 183 36S55 27-8 35Z" />
            <path d="M130 58C207 47 239 61 308 51S381 48 426 47C376 51 365 47 309 58S201 52 130 58Z" />
            <path d="M25 87C126 75 188 88 257 78S340 77 423 69C357 82 312 74 260 85S108 79 25 87Z" />
          </>
        )}
        {stars && (
          <>
            {[
              [14, 14],
              [54, 51],
              [93, 9],
              [136, 40],
              [178, 17],
              [198, 48],
              [216, 28],
              [240, 9],
              [246, 62],
              [268, 23],
              [303, 8],
              [318, 43],
              [340, 60],
              [368, 44],
              [387, 13],
              [389, 65],
              [120, 82],
              [162, 71],
            ].map(([x, y], i) => (
              <circle
                key={x}
                cx={x}
                cy={y}
                r={i % 3 === 0 ? 1.1 : 0.7}
                opacity={i % 2 ? 0.65 : 0.95}
              />
            ))}
            {[
              [166, 14],
              [229, 43],
              [305, 39],
              [378, 53],
            ].map(([x, y]) => (
              <path
                key={x}
                transform={`translate(${x} ${y})`}
                d="M0 -3.5L.8 -.8 3 0 .8 .8 0 3.5 -.8 .8 -3 0 -.8 -.8Z"
              />
            ))}
          </>
        )}
      </svg>
    </>
  );
}

function WeatherClouds({ weather }: { weather: Weather | undefined }) {
  const layer = weather === "few" ? "few" :
    weather === "storm" ? "storm" :
    weather === "cloud" || weather === "drizzle" || weather === "rain" ? "overcast" : undefined;
  if (!layer) return null;
  // Locally baked cloud volume, behind the unchanged city illustration.
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="pb-weather-clouds" src={`/home-weather/${layer}.webp`} alt="" width={840} height={380} />;
}

function Lightning() {
  return <svg className="pb-lightning" viewBox="0 0 120 100" fill="none">
    <path className="pb-lightning-core" d="M68 -3 62 14 71 22 54 37 58 44 42 59 45 68 28 83" />
    <path className="pb-lightning-branch" d="M54 37 42 37 33 48 18 53M42 59l-9 4-5 9M62 14l12 3 10 10 13 2M45 68l-2 12-8 8" />
  </svg>;
}

// Both rain layers drift with the wind; nearer drops move a little faster
// and at a wider angle. Independent phases avoid a repeated sheet of lines.
function Rain({ intensity }: { intensity: "drizzle" | "rain" | "storm" }) {
  const light = intensity === "drizzle";
  const count = light ? 26 : intensity === "rain" ? 64 : 84;
  return (
    <div className="pb-rain">
      {Array.from({ length: count }, (_, i) => {
        const depth = ((i * 37) % 89) / 89;
        const duration = (light ? 1.7 : 1.22) - depth * (light ? 0.58 : 0.63);
        return <span
          key={i}
          data-foreground={depth > 0.72 || undefined}
          style={{
            left: `${((i * 71) % 107)}%`,
            opacity: (light ? 0.13 : 0.15) + depth * (light ? 0.34 : 0.48),
            height: `${light ? 2 + depth * 5 : 4 + depth * 13}px`,
            width: `${0.55 + depth * 0.95}px`,
            animationDuration: `${duration}s`,
            animationDelay: `${-duration * (((i * i * 13 + i * 19) % 149) / 149)}s`,
          }}
        />;
      })}
    </div>
  );
}

function Landscape({ art }: { art: string }) {
  const src =
    art === "shore"
      ? "/home-cities/entebbe-airport.webp"
      : art === "towers"
        ? "/home-cities/kampala-skyline.webp"
        : "/home-cities/other-cities.webp";
  // eslint-disable-next-line @next/next/no-img-element
  return (
    <img
      className="pb-land pb-city-art"
      src={src}
      width={960}
      height={411}
      alt=""
      decoding="async"
    />
  );
}
export function HomeSky({
  title,
  children,
  onOffset,
}: {
  title: string;
  children?: ReactNode;
  onOffset?: (seconds: number | undefined) => void;
}) {
  const configured = useSyncExternalStore(
    subscribeCustomerSettings,
    getCustomerSettingsSnapshot,
    () => null,
  )?.settings.homeTemplates?.cities;
  const cities = validHomeCities(configured) ? configured : DEFAULT_HOME_CITIES;
  const [area, setArea] = useState<Area>();
  const [now, tick] = useState(0);
  const [report, setReport] = useState<Awaited<ReturnType<typeof forecast>>>();
  useEffect(() => {
    let generation = 0;
    let lastCell: string | undefined;
    function refresh() {
      const current = ++generation,
        a = stored();
      setArea(a);
      tick(Date.now());
      const cell = a && weatherCell(a);
      if (lastCell !== cell) setReport(undefined);
      lastCell = cell;
      if (!a || !cell || isCustomerUiPractice() || isPracticeMode()) {
        setReport(undefined);
        return;
      }
      if (document.visibilityState === "hidden") return;
      forecast(a).then((r) => {
        if (current === generation) setReport(r);
      });
    }
    refresh();
    const timer = setInterval(refresh, 60000);
    const change = refresh;
    window.addEventListener("peebee:area", change);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      generation++;
      clearInterval(timer);
      window.removeEventListener("peebee:area", change);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  const weather = condition(report, now);
  // This service is scoped to Uganda (East Africa Time, no DST).
  const offset = area && weatherCell(area) ? 10_800 : undefined;
  useEffect(() => { onOffset?.(offset); }, [offset, onOffset]);
  const date = new Date(now);
  const mode = skyMode(offset === undefined
    ? date.getHours() * 60 + date.getMinutes()
    : Math.floor(now / 60_000 + offset / 60) % 1440);
  const split = title.lastIndexOf(", ");
  const greeting = split < 0 ? title : title.slice(0, split + 1);
  const name = split < 0 ? "" : title.slice(split + 2);
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const h = heading.current!;
    function fit() {
      const rem = parseFloat(
        getComputedStyle(document.documentElement).fontSize,
      );
      const large = rem > 19;
      h.parentElement!.toggleAttribute("data-large", large);
      h.removeAttribute("data-wrap");
      for (let size = name ? 20 : 26; size >= 16; size--) {
        h.style.fontSize = size / 16 + "rem";
        if (large || h.scrollWidth <= h.clientWidth) break;
        if (size === 16) h.setAttribute("data-wrap", "");
      }
    }
    const ro = new ResizeObserver(fit);
    ro.observe(h);
    fit();
    return () => ro.disconnect();
  }, [title, name]);
  const label = weatherCity(area, cities);
  return (
    <div
      className="pb-sky"
      data-mode={mode}
      data-weather={weather ?? "neutral"}
    >
      <div className="pb-air" aria-hidden="true">
        <SkyDetails mode={mode} weather={weather} />
        <WeatherClouds weather={weather} />
        <i />
        {weather === "storm" && <Lightning />}
        <Landscape art={artwork(area, cities)} />
        {(weather === "drizzle" || weather === "rain" || weather === "storm") && (
          <Rain intensity={weather} />
        )}
      </div>
      <div className="pb-date">
        {children}
        {label && (
          <span>
            {label}
            {weather && report
              ? " " + Math.round(report.temperature) + "°C"
              : ""}
          </span>
        )}
      </div>
      <h1 ref={heading} aria-label={title}>
        {greeting}
        {name && <span className="pb-greeting-name">{name}</span>}
      </h1>
    </div>
  );
}
