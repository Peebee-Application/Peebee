"use client";
import Link from "next/link";
import { createPortal } from "react-dom";
import { useRegisterNavBack } from "../../lib/nav-primary-action";
import {
  useEffect,
  useLayoutEffect,
  useSyncExternalStore,
  useRef,
  useState,
} from "react";
import {
  BedDouble,
  Bike,
  Car,
  Package,
  Search,
  ShoppingBasket,
  Utensils,
  ArrowRight,
  ArrowLeft,
  ArrowUpRight,
  Clock3,
  X,
  SearchX,
  Layers,
} from "lucide-react";
import {
  getCustomerSettingsSnapshot,
  subscribeCustomerSettings,
} from "../../lib/api";
import {
  customerDocumentUrl,
  isCustomerUiPractice,
} from "../../lib/practice/mode";
import {
  isModuleOn,
  resolveHomeMenu,
  isPracticeMode,
  type HomeShortcut,
} from "@peebee/shared";
import { useAuth } from "../../lib/auth-context";
import { searchHome } from "../../lib/home-search";
import "./home-search.css";

const examples = [
  { text: "Send a package", Icon: Package },
  { text: "Find a boda", Icon: Bike },
  { text: "Chicken", Icon: Utensils },
  { text: "Hire a car", Icon: Car },
];

// Keep shared opening phrases together, longest matches first.
// Filtering disabled modules preserves this order.
const searchPrompts = [
  ["buy.shopping", "What are you looking for?"],
  ["buy.food", "What are you craving?"],
  ["deliver", "What are you sending?"],
  ["learn", "What will you learn?"],
  ["channels", "What’s new on Spotlight?"],
  ["ride", "Where are you going?"],
  ["hive.work", "Need help with a task?"],
  ["spaces", "Need a place to stay?"],
  ["buy.pharmacy", "Looking for a pharmacy?"],
  ["buy.marketplace", "Looking for a local store?"],
  ["hive.hire", "Who do you need to hire?"],
] as const;

function sharedStart(current: string, other: string) {
  let length = 0;
  for (const word of current.split(" ")) {
    const end = length + word.length;
    if (other.slice(length, end) !== word || (other[end] && other[end] !== " ")) break;
    length = end + 1;
  }
  return Math.min(length, current.length);
}

function SearchPrompt({ available }: { available: HomeShortcut[] }) {
  const prompts = searchPrompts.filter(([key]) =>
    available.some(({ module }) => module === key || module.startsWith(key + ".")),
  );
  const [step, setStep] = useState(0);
  const index = Math.floor(step / 2);
  const exiting = step % 2 === 1;
  const count = prompts.length;
  useEffect(() => {
    if (count < 2) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer: number | undefined;
    function sync() {
      window.clearTimeout(timer);
      if (!motion.matches && !document.hidden) {
        timer = window.setTimeout(() => setStep(i => i + 1), exiting ? 700 : 3300);
      } else if (exiting) {
        setStep(i => i + 1);
      }
    }
    sync();
    motion.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearTimeout(timer);
      motion.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [count, exiting]);

  const prompt = count ? prompts[index % count][1] : "Search Peebee";
  const adjacent = exiting ? index + 1 : index - 1;
  const other = count > 1 && adjacent >= 0 ? prompts[adjacent % count][1] : "";
  const keep = sharedStart(prompt, other);
  const suffix = Array.from(prompt.slice(keep));
  return (
    <span className="pb-search-prompt" aria-hidden>
      {prompt.slice(0, keep)}
      {suffix.map((letter, i) => (
        <span
          key={i}
          className={exiting ? "pb-letter-out" : "pb-letter-in"}
          style={{ animationDelay: `${i * Math.min(28, 600 / suffix.length)}ms` }}
        >
          {letter}
        </span>
      ))}
    </span>
  );
}

export function HomeSearch({ available }: { available: HomeShortcut[] }) {
  const { user } = useAuth();
  const settings = useSyncExternalStore(
    subscribeCustomerSettings,
    getCustomerSettingsSnapshot,
    () => null,
  )?.settings;
  const world = isPracticeMode() ? "practice" : "live";
  const spacesOn = isModuleOn("spaces", world, settings?.modules?.available);
  const stayModuleOn = isModuleOn("spaces.stay", world, settings?.modules?.available);
  const stay =
    spacesOn &&
    stayModuleOn &&
    settings?.stay?.catalogueEnabled &&
    settings.spaces?.enabled &&
    resolveHomeMenu(settings.homeMenu).navigation.spacesEnabled &&
    (isCustomerUiPractice() || !isPracticeMode());
  const careShortcut: HomeShortcut = {
    id: "care",
    label: "Peebee Care",
    description: "Find verified doctors, clinics and book appointments",
    href: "/care",
    icon: "pill",
    module: "care",
  };
  const baseDirectory: HomeShortcut[] = stay
    ? [
        ...available,
        {
          id: "stay",
          label: "Stay",
          description: "Browse hourly and overnight rooms",
          href: "/spaces/stay",
          icon: "store",
          module: "spaces.stay",
        },
      ]
    : available;
  const directory: HomeShortcut[] =
    isModuleOn("care", world, settings?.modules?.available) &&
    !baseDirectory.some((s) => s.href === "/care")
      ? [...baseDirectory, careShortcut]
      : baseDirectory;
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
    panel = useRef<HTMLElement>(null),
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
  const visible = results.filter(
    (s) => selected === "All" || selected === s.category,
  );
  const suggestions = examples.filter(
    ({ text }) => searchHome(text, available).length,
  );
  const [shell, setShell] = useState<HTMLElement | null>(null);
  const savedTop = useRef(0);

  function show(top = 0) {
    savedTop.current = top;
    setShell(
      trigger.current?.closest<HTMLElement>(".customer-content-shell") ?? null,
    );
  }

  // Only Home becomes inactive. The shell header, drawers and dock remain available.
  useLayoutEffect(() => {
    if (!shell) return;
    const pane = shell.querySelector<HTMLElement>(".customer-content-pane");
    const previous = pane?.inert ?? false;
    if (pane) pane.inert = true;
    input.current?.focus({ preventScroll: true });
    if (panel.current) panel.current.scrollTop = savedTop.current;
    return () => {
      if (pane) pane.inert = previous;
    };
  }, [shell]);

  useEffect(() => {
    function restore() {
      const state = history.state?.pbSearch;
      if (state?.scope === scope) {
        setQuery(state.query);
        setFilter(state.filter);
        show(state.top);
      } else if (panel.current) {
        setShell(null);
        requestAnimationFrame(() =>
          trigger.current?.focus({ preventScroll: true }),
        );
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
    if (panel.current) panel.current.scrollTop = 0;
    setQuery(q);
    setFilter("All");
    input.current?.focus();
  }
  function back() {
    if (history.state?.pbSearch?.scope === scope) history.back();
    else setShell(null);
  }
  useRegisterNavBack(!!shell, back, 1);
  return (
    <>
      <button
        className="pb-find"
        aria-label="Search Peebee"
        ref={trigger}
        aria-expanded={!!shell}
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
        {!shell && <SearchPrompt available={available} />}
      </button>
      {shell &&
        createPortal(
          <section
            ref={panel}
            role="search"
            className="pb-results"
            aria-label="Search Peebee"
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                back();
                return;
              }
              if (!["ArrowDown", "ArrowUp"].includes(e.key)) return;
              const links = Array.from(panel.current!.querySelectorAll("a"));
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
              <button
                type="button"
                className="pb-back"
                onClick={back}
                aria-label="Back"
              >
                <ArrowLeft size={22} aria-hidden />
              </button>
              <div className="field-box pb-query">
                <Search size={20} aria-hidden />
                <input
                  ref={input}
                  aria-label="Search services"
                  placeholder="Search Peebee"
                  maxLength={150}
                  value={query}
                  onChange={(e) => change(e.target.value)}
                />
                {query && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => change("")}
                  >
                    <X size={19} aria-hidden />
                  </button>
                )}
              </div>
            </div>
            {offline && (
              <p className="pb-offline" role="status">
                Offline. We couldn’t check availability.
              </p>
            )}
            {!query.trim() ? (
              <>
                {!!recent.length && (
                  <section>
                    <div className="pb-heading">
                      <h2>Recent searches</h2>
                      <button type="button" onClick={() => save([])}>
                        Clear history
                      </button>
                    </div>
                    <div className="pb-list">
                      {recent.map((q) => (
                        <button
                          className="pb-row"
                          type="button"
                          key={q}
                          onClick={() => change(q)}
                        >
                          <Clock3 size={19} aria-hidden />
                          <span>{q}</span>
                          <ArrowUpRight size={18} aria-hidden />
                        </button>
                      ))}
                    </div>
                  </section>
                )}
                {!!suggestions.length && (
                  <section>
                    <div className="pb-heading">
                      <h2>Try searching for</h2>
                    </div>
                    <div className="pb-examples">
                      {suggestions.map(({ text, Icon }) => (
                        <button
                          type="button"
                          key={text}
                          onClick={() => change(text)}
                        >
                          <span className="pb-symbol">
                            <Icon size={22} aria-hidden />
                          </span>
                          <ArrowUpRight size={18} aria-hidden />
                          <strong>{text}</strong>
                        </button>
                      ))}
                    </div>
                  </section>
                )}
                {!suggestions.length && !recent.length && (
                  <p role="status">
                    Type a service or task to start searching.
                  </p>
                )}
              </>
            ) : (
              <>
                {!!chips.length && (
                  <div
                    className="filter-bar pb-filters"
                    role="group"
                    aria-label="Filter results"
                  >
                    {chips.map((c) => (
                      <button
                        type="button"
                        key={c}
                        aria-pressed={c === selected}
                        onClick={() => {
                          setFilter(c);
                          if (panel.current) panel.current.scrollTop = 0;
                        }}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                )}
                {visible.length ? (
                  <div className="pb-heading">
                    <h2>
                      {results.length === 1 ? "Best match" : "Search results"}
                    </h2>
                    <span role="status">
                      {visible.length}{" "}
                      {visible.length === 1 ? "result" : "results"}
                    </span>
                  </div>
                ) : (
                  <div className="pb-empty" role="status">
                    <SearchX size={34} aria-hidden />
                    <h2>No matching services</h2>
                    <p>Check the spelling or try a different word.</p>
                  </div>
                )}
                <div className="pb-list">
                  {visible.map((s) => {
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
                          )[s.icon] ?? Layers);
                    const href = ["/food", "/groceries"].includes(s.href)
                      ? s.href +
                        "?homeQuery=" +
                        encodeURIComponent(query.trim())
                      : s.href;
                    return (
                      <Link
                        className="pb-row"
                        prefetch={false}
                        key={s.id}
                        href={customerDocumentUrl(href)}
                        onClick={() => {
                          history.replaceState(
                            {
                              pbSearch: {
                                scope,
                                query,
                                filter: selected,
                                top: panel.current!.scrollTop,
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
                        <span className="pb-symbol">
                          <Icon size={22} aria-hidden />
                        </span>
                        <span>
                          <strong>{s.title}</strong>
                          <small>{s.description}</small>
                        </span>
                        <ArrowRight size={19} aria-hidden />
                      </Link>
                    );
                  })}
                </div>
              </>
            )}
          </section>,
          shell,
        )}
    </>
  );
}
