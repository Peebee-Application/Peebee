"use client";
import { Select } from "@peebee/shared/select";
import { TimePicker } from "@peebee/shared/date-time-picker";
import { customerDocumentUrl } from "../../lib/practice/mode";
import { useEffect, useRef, useState } from "react";
import type {
  HomeHistoryEntry,
  HomePersonalizationSettings,
} from "@peebee/shared";
import {
  routineForHome,
  normalizePlace,
  countRide,
  tripDate,
  type Choices,
} from "../../lib/home-routines";
const days = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
export function RepeatRide({
  scope,
  now,
  history,
  rules,
  personalize,
  preferences,
}: {
  scope: string;
  now: Date;
  history: HomeHistoryEntry[];
  rules: HomePersonalizationSettings;
  personalize: boolean;
  preferences: () => void;
}) {
  const [ready, setReady] = useState(false);
  const [choices, setChoices] = useState<Choices>({});
  const [error, setError] = useState("");
  const card = useRef<HTMLElement>(null);
  const seen = useRef("");
  const past = personalize && rules.historyEnabled ? history : [];
  const completed = [
    ...new Set(
      past
        .filter((h) => h.kind === "ride" && h.destination?.trim())
        .map((h) => h.destination!),
    ),
  ];
  const saved = choices.saved;
  const candidate = ready
    ? routineForHome(now, history, choices, rules, personalize)
    : undefined;
  const name = candidate?.destination;
  useEffect(() => {
    try {
      const data = JSON.parse(localStorage.getItem(scope) || "{}");
      if (
        data &&
        typeof data === "object" &&
        (!data.saved || typeof data.saved.destination === "string") &&
        (!data.blocked || Array.isArray(data.blocked))
      )
        setChoices(data);
    } catch {
    } finally {
      setReady(true);
    }
  }, [scope]);
  useEffect(() => {
    const el = card.current;
    if (!el || !name) return;
    const observer = new IntersectionObserver((entries) => {
      if (
        entries.some((e) => e.isIntersecting) &&
        seen.current !== name &&
        !document.querySelector(".pb-results[open]")
      ) {
        countRide(scope, "impressions");
        seen.current = name;
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [scope, name]);
  useEffect(() => {
    // Local proxy only: a new completed ride to the same destination after review.
    if (!personalize || !rules.historyEnabled) return;
    try {
      const pending = JSON.parse(
        sessionStorage.getItem(scope + ":pending") || "null",
      );
      if (!pending) return;
      if (Date.now() - pending.at > 86400000) {
        sessionStorage.removeItem(scope + ":pending");
        return;
      }
      if (
        history.some(
          (h) =>
            h.kind === "ride" &&
            h.destination &&
            normalizePlace(h.destination) === pending.place &&
            tripDate(h.createdAt).getTime() > pending.at,
        )
      ) {
        sessionStorage.removeItem(scope + ":pending");
        countRide(scope, "completions");
      }
    } catch {}
  }, [history, personalize, rules.historyEnabled, scope]);
  function save(next: Choices) {
    setChoices(next);
    try {
      localStorage.setItem(scope, JSON.stringify(next));
      setError("");
    } catch {
      setError("Changes last only while this page is open.");
    }
  }
  function dismiss(permanent: boolean) {
    if (!candidate) return;
    countRide(scope, "dismissals");
    if (!permanent) return save({ ...choices, skip: now.toDateString() });
    save({
      ...choices,
      saved: saved === candidate ? undefined : saved,
      blocked: [
        ...new Set([
          ...(choices.blocked || []),
          normalizePlace(candidate.destination),
        ]),
      ],
    });
  }
  const time = saved?.minutes ?? 480;
  return (
    <div className="pb-repeat">
      {candidate && (
        <section ref={card} className="rounded-2xl border p-4">
          <h2 className="text-lg font-bold">
            Repeat your {days[now.getDay()]}{" "}
            {now.getHours() < 12
              ? "morning"
              : now.getHours() < 17
                ? "afternoon"
                : "evening"}{" "}
            ride?
          </h2>
          <p>
            {candidate === saved
              ? "You saved a ride around this time."
              : "You’ve taken a similar ride around this time."}
          </p>
          <a
            className="ph-primary"
            href={customerDocumentUrl("/ride?repeat=1")}
            onClick={() => {
              countRide(scope, "taps");
              try {
                sessionStorage.setItem(
                  scope + ":review",
                  JSON.stringify({
                    at: Date.now(),
                    destination: candidate.destination,
                  }),
                );
                if (personalize && rules.historyEnabled)
                  sessionStorage.setItem(
                    scope + ":pending",
                    JSON.stringify({
                      at: Date.now(),
                      place: normalizePlace(candidate.destination),
                    }),
                  );
              } catch {
                setError("Please choose your destination in Ride.");
              }
            }}
          >
            Review ride
          </a>
          <button onClick={() => dismiss(false)}>Not today</button>
          <button onClick={() => dismiss(true)}>
            Don’t suggest this again
          </button>
        </section>
      )}
      <details>
        <summary>Ride routine</summary>
        <button onClick={preferences}>Personalization settings</button>
        {saved || completed.length ? (
          <form
            key={JSON.stringify(saved)}
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              const [hour, min] = String(data.get("time"))
                .split(":")
                .map(Number);
              const destination = String(data.get("place"));
              save({
                ...choices,
                saved: {
                  destination,
                  day: Number(data.get("day")),
                  minutes: hour * 60 + min,
                },
                blocked: choices.blocked?.filter(
                  (p) => p !== normalizePlace(destination),
                ),
                skip: undefined,
              });
              e.currentTarget.closest("details")?.removeAttribute("open");
            }}
          >
            <label>
              Completed ride
              <Select aria-label="Completed ride" sizing="stretch" name="place" defaultValue={saved?.destination}>
                {[
                  ...new Set([
                    ...(saved ? [saved.destination] : []),
                    ...completed,
                  ]),
                ].map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </Select>
            </label>
            <label>
              Day
              <Select aria-label="Day" sizing="stretch" name="day" defaultValue={saved?.day ?? now.getDay()}>
                {days.map((d, i) => (
                  <option key={d} value={i}>
                    {d}
                  </option>
                ))}
              </Select>
            </label>
            <label>
              Approximate time
              <TimePicker
                aria-label="Approximate time"
                name="time"
                required
                defaultValue={[Math.floor(time / 60), time % 60]
                  .map((n) => String(n).padStart(2, "0"))
                  .join(":")}
              />
            </label>
            <button type="submit">
              {saved ? "Update routine" : "Save routine"}
            </button>
            {saved && (
              <button
                type="button"
                onClick={() =>
                  save({
                    ...choices,
                    saved: undefined,
                    blocked: [
                      ...(choices.blocked || []),
                      normalizePlace(saved.destination),
                    ],
                  })
                }
              >
                Delete routine
              </button>
            )}
          </form>
        ) : (
          <p>
            {personalize
              ? "No completed rides to save."
              : "Enable history to choose a completed ride."}
          </p>
        )}
      </details>
      {error && <p role="status">{error}</p>}
    </div>
  );
}
