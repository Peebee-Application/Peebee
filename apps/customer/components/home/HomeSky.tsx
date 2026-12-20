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
  type Area,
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
function SkyDetails({ mode }: { mode: string }) {
  return (
    <>
      <span className="pb-orb" />
      <svg
        className="pb-atmosphere"
        viewBox="0 0 400 138"
        preserveAspectRatio="none"
        fill="currentColor"
      >
        {mode === "morning" && (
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
        {mode === "noon" && (
          <>
            <path d="M83 37C140 39 178 9 252 24C180 20 148 53 83 37Z" />
            <path d="M283 66C321 68 360 39 423 43C362 49 331 77 283 66Z" />
            <path opacity=".5" d="M139 45Q199 24 246 32Q211 32 139 45Z" />
          </>
        )}
        {mode === "evening" && (
          <>
            <path d="M-8 29C63 23 109 36 182 29S291 31 355 27C282 37 251 30 183 36S55 27-8 35Z" />
            <path d="M130 58C207 47 239 61 308 51S381 48 426 47C376 51 365 47 309 58S201 52 130 58Z" />
            <path d="M25 87C126 75 188 88 257 78S340 77 423 69C357 82 312 74 260 85S108 79 25 87Z" />
          </>
        )}
        {mode === "night" && (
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

// Stable positions and phases keep rain continuous across clock updates.
function Rain() {
  return (
    <div className="pb-rain">
      {Array.from({ length: 64 }, (_, i) => {
        const depth = ((i * 37) % 67) / 67;
        const duration = 0.82 - depth * 0.48;
        return (
          <span
            key={i}
            style={{
              left: `${((i * 71) % 107)}%`,
              opacity: 0.21 + depth * 0.43,
              height: `${6 + depth * 12}px`,
              width: depth > 0.8 ? "1.3px" : "1px",
              animationDuration: `${duration}s`,
              animationDelay: `${-duration * (((i * i * 13 + i * 19) % 149) / 149)}s`,
            }}
          />
        );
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
    function refresh() {
      const current = ++generation,
        a = stored();
      setArea(a);
      tick(Date.now());
      if (!a || isCustomerUiPractice() || isPracticeMode()) {
        setReport(undefined);
        return;
      }
      forecast(a).then((r) => {
        if (current === generation) setReport(r);
      });
    }
    refresh();
    const timer = setInterval(refresh, 60000);
    const change = () => {
      setReport(undefined);
      refresh();
    };
    window.addEventListener("peebee:area", change);
    return () => {
      generation++;
      clearInterval(timer);
      window.removeEventListener("peebee:area", change);
    };
  }, []);
  useEffect(() => {
    onOffset?.(report?.offset);
  }, [report?.offset, onOffset]);
  const weather = condition(report, now);
  const local = (seconds: number) =>
    Math.floor((seconds + (report?.offset ?? 0)) / 60 + 1440) % 1440;
  const date = new Date(now);
  const mode = skyMode(
    report ? local(now / 1000) : date.getHours() * 60 + date.getMinutes(),
    report?.rise ? local(report.rise) : undefined,
    report?.set ? local(report.set) : undefined,
  );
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
        <SkyDetails mode={mode} />
        <i />
        <Landscape art={artwork(area, cities)} />
        {weather === "rain" && <Rain />}
      </div>
      <div className="pb-date">
        {children}
        {label && (
          <span>
            {label}
            {weather && report
              ? " " + Math.round(report.temperature_2m) + "°C"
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
