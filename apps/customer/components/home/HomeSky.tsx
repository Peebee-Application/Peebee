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
  const src = art === "shore"
    ? "/home-cities/entebbe-airport.webp"
    : art === "towers"
      ? "/home-cities/kampala-skyline.webp"
      : "/home-cities/other-cities.webp";
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="pb-land pb-city-art" src={src} width={960} height={411} alt="" decoding="async" />;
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
  const label = weatherCity(area, cities);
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
