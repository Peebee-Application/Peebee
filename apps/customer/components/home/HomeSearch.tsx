"use client";
import { useEffect, useSyncExternalStore, useRef, useState } from "react";
import {
  BedDouble,
  Bike,
  Car,
  Package,
  Search,
  ShoppingBasket,
  Utensils,
  ArrowRight,
} from "lucide-react";
import {
  getCustomerSettingsSnapshot,
  subscribeCustomerSettings,
} from "../../lib/api";
import { customerDocumentUrl, isCustomerUiPractice } from "../../lib/practice/mode";
import {
  resolveHomeMenu,
  isPracticeMode,
  type HomeShortcut,
} from "@peebee/shared";
import { useAuth } from "../../lib/auth-context";
import { searchHome } from "../../lib/home-search";
import "./home-search.css";

export function HomeSearch({ available }: { available: HomeShortcut[] }) {
  const { user } = useAuth();
  const settings = useSyncExternalStore(
    subscribeCustomerSettings,
    getCustomerSettingsSnapshot,
    () => null,
  )?.settings;
  const stay =
    settings?.stay?.catalogueEnabled &&
    settings.spaces?.enabled &&
    resolveHomeMenu(settings.homeMenu).navigation.spacesEnabled &&
    (isCustomerUiPractice() || !isPracticeMode());
  const directory: HomeShortcut[] = stay
    ? [
        ...available,
        {
          id: "stay",
          label: "Stay",
          description: "Browse hourly and overnight rooms",
          href: "/spaces/stay",
          icon: "store",
          module: "spaces",
        },
      ]
    : available;
  const scope = "pb-search:" + isPracticeMode() + ":" + (user?.id ?? "guest");
  return (
    <Panel key={scope} scope={scope} remember={!!user} available={directory} />
  );
}
function Panel({
  scope,
  remember,
  available,
}: {
  scope: string;
  remember: boolean;
  available: HomeShortcut[];
}) {
  const trigger = useRef<HTMLButtonElement>(null),
    dialog = useRef<HTMLDialogElement>(null),
    input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(""),
    [filter, setFilter] = useState("All"),
    [recent, setRecent] = useState<string[]>([]);
  const [offline, setOffline] = useState(false);
  const results = searchHome(query, available);
  const chips =
    results.length > 1 && results.length <= 5
      ? ["All", ...new Set(results.map((s) => s.category))]
      : [];
  const selected = chips.includes(filter) ? filter : "All";
  function show() {
    const d = dialog.current!;
    const bounds = trigger.current!.getBoundingClientRect();
    d.style.setProperty(
      "--anchor",
      Math.max(12, Math.min(bounds.y, innerHeight * 0.28)) + "px",
    );
    if (!d.open) d.showModal();
    input.current?.focus();
  }
  useEffect(() => {
    const d = dialog.current!;
    function restore() {
      const state = history.state?.pbSearch;
      if (state?.scope === scope) {
        setQuery(state.query);
        setFilter(state.filter);
        show();
        requestAnimationFrame(() => (d.scrollTop = state.top));
      } else if (d.open) {
        d.close();
        trigger.current?.focus();
      }
    }
    const connection = () => setOffline(!navigator.onLine);
    connection();
    restore();
    try {
      const saved = JSON.parse(sessionStorage.getItem(scope) || "[]");
      if (remember && Array.isArray(saved))
        setRecent(saved.filter((x) => typeof x === "string").slice(0, 5));
    } catch {}
    window.addEventListener("popstate", restore);
    window.addEventListener("online", connection);
    window.addEventListener("offline", connection);
    return () => {
      window.removeEventListener("popstate", restore);
      window.removeEventListener("online", connection);
      window.removeEventListener("offline", connection);
      d.close();
    };
  }, [scope, remember]);
  function save(list: string[]) {
    if (!remember) return;
    setRecent(list);
    try {
      sessionStorage.setItem(scope, JSON.stringify(list));
    } catch {}
  }
  function change(q: string) {
    setQuery(q);
    setFilter("All");
    input.current?.focus();
  }
  function back() {
    if (history.state?.pbSearch?.scope === scope) history.back();
    else dialog.current?.close();
  }
  return (
    <>
      <button
        className="pb-find"
        ref={trigger}
        aria-haspopup="dialog"
        onClick={() => {
          setQuery("");
          setFilter("All");
          history.pushState(
            { pbSearch: { scope, query: "", filter: "All", top: 0 } },
            "",
            location.href,
          );
          show();
        }}
      >
        <Search aria-hidden />
        What are you looking for?
      </button>
      <dialog
        ref={dialog}
        className="pb-results"
        aria-label="Search Peebee"
        onCancel={(e) => {
          e.preventDefault();
          back();
        }}
        onKeyDown={(e) => {
          if (!["ArrowDown", "ArrowUp"].includes(e.key)) return;
          const links = Array.from(dialog.current!.querySelectorAll("a"));
          if (!links.length) return;
          e.preventDefault();
          const index =
            links.indexOf(document.activeElement as HTMLAnchorElement) +
            (e.key === "ArrowDown" ? 1 : -1);
          if (index < 0) input.current?.focus();
          else links[index % links.length].focus();
        }}
      >
        <div className="pb-tools">
          <button onClick={back}>Back</button>
          <input
            ref={input}
            aria-label="Search services"
            placeholder="What are you looking for?"
            maxLength={150}
            value={query}
            onChange={(e) => change(e.target.value)}
          />
          <button onClick={() => change("")}>Clear</button>
        </div>
        {offline && (
          <p role="status">Offline. We couldn’t check availability.</p>
        )}
        {!query.trim() ? (
          <>
            <h2>Try searching for</h2>
            {["send a package", "go to town on a boda", "chicken", "hire a car"]
              .filter((q) => searchHome(q, available).length)
              .map((q) => (
                <button key={q} onClick={() => change(q)}>
                  {q}
                </button>
              ))}
            {!!recent.length && (
              <>
                <h2>Recent searches</h2>
                {recent.map((q) => (
                  <button key={q} onClick={() => change(q)}>
                    {q}
                  </button>
                ))}
                <button onClick={() => save([])}>Clear history</button>
              </>
            )}
          </>
        ) : (
          <>
            {chips.map((c) => (
              <button
                key={c}
                aria-pressed={c === selected}
                onClick={() => setFilter(c)}
              >
                {c}
              </button>
            ))}
            <p role="status">
              {results.length
                ? results.length + " matching actions"
                : "No matching service. Try a different word."}
            </p>
            {results
              .filter((s) => selected === "All" || selected === s.category)
              .map((s) => {
                const Icon =
                  s.id === "stay"
                    ? BedDouble
                    : ((
                        {
                          bike: Bike,
                          car: Car,
                          parcel: Package,
                          food: Utensils,
                          basket: ShoppingBasket,
                        } as Record<string, typeof Bike>
                      )[s.icon] ?? ArrowRight);
                const href = ["/food", "/groceries"].includes(s.href)
                  ? s.href + "?homeQuery=" + encodeURIComponent(query.trim())
                  : s.href;
                return (
                  <a
                    key={s.id}
                    href={customerDocumentUrl(href)}
                    onClick={() => {
                      history.replaceState(
                        {
                          pbSearch: {
                            scope,
                            query,
                            filter: selected,
                            top: dialog.current!.scrollTop,
                          },
                        },
                        "",
                        location.href,
                      );
                      save(
                        [
                          query.trim(),
                          ...recent.filter((q) => q !== query.trim()),
                        ].slice(0, 5),
                      );
                    }}
                  >
                    <Icon aria-hidden />
                    <span>
                      <strong>{s.title}</strong>
                      <br />
                      {s.description}
                    </span>
                  </a>
                );
              })}
          </>
        )}
      </dialog>
    </>
  );
}
