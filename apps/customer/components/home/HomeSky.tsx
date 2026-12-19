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
  type Area,
} from "../../lib/home-sky";
import { KAMPALA_DEFAULT_COORDINATES as defaultArea } from "../../lib/location";
import { isCustomerUiPractice } from "../../lib/practice/mode";
import { DEFAULT_HOME_CITIES, isPracticeMode, validHomeCities } from "@peebee/shared";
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
function Landscape({ art }: { art: string }) {
  return (
    <svg className="pb-land" viewBox="0 0 200 90" aria-hidden="true">
      <path fill="#648496" d="M0 60Q42 28 91 50T200 42V90H0" />
      <g fill="#294c64">
        {art === "shore" ? (
          <path d="M0 74Q40 55 90 63L90 49H119V39H125L122 28H143L140 39H145V63H200V90H0M55 42l44-12-22-14 8-1 30 11 34-6q9 1 3 5l-39 10-16 15-6 1 8-14-34 8Z" />
        ) : (
          <>
            <path d="M0 82L24 65H48V52H60V39H77V62H88V29H107V53H118V43H134V61H149V32H165V65H181V49H200V90H0" />
            {art === "towers" && (
              <path d="M115 68V25L130 10V2H132V12L140 25V68M36 65V39L39 28L42 39V65M44 59Q56 34 69 59V69H44" />
            )}
          </>
        )}
      </g>
      <path
        stroke="#ffd886"
        strokeWidth="3"
        strokeDasharray="3 4"
        d={
          art === "shore"
            ? "M95 54h42M107 73h45M64 79h60"
            : "M91 36h13M91 43h13M91 50h13M152 39h11M152 46h11M65 43h10"
        }
      />
    </svg>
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
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const h = heading.current!;
    function fit() {
      const rem = parseFloat(
        getComputedStyle(document.documentElement).fontSize,
      );
      const large = rem > 19;
      h.parentElement!.toggleAttribute("data-large", large);
      for (const line of [
        title,
        title.includes(", ")
          ? "Hi, " + title.split(", ").slice(1).join(", ")
          : title,
      ]) {
        h.textContent = line;
        for (let size = 26; size >= 18; size--) {
          h.style.fontSize = size / 16 + "rem";
          if (large || h.scrollWidth <= h.clientWidth) return;
        }
      }
    }
    const ro = new ResizeObserver(fit);
    ro.observe(h);
    fit();
    return () => ro.disconnect();
  }, [title]);
  const label = area?.label.split(",")[0];
  return (
    <div
      className="pb-sky"
      data-mode={mode}
      data-weather={weather ?? "neutral"}
    >
      <div className="pb-air" aria-hidden="true">
        <i />
        <Landscape art={artwork(area, cities)} />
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
        {title}
      </h1>
    </div>
  );
}
