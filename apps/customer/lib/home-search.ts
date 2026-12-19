import type { HomeShortcut } from "@peebee/shared";
const aliases: Record<string, string> = {
  stay: "room accommodation hotel lodge overnight hourly rooms",
  parcel: "send a package deliver courier parcel luggage paka",
  boda: "motorcycle boda boda bodaboda bike go to town piki piki",
  car: "taxi cab car with driver",
  selfdrive: "rent vehicle self drive selfdrive car rental",
  restaurants: "food eat meals breakfast lunch dinner restaurant",
  groceries: "supermarket grocery market groceries shopping",
  pharmacy: "drugs medicine chemist",
  laundry: "wash clothes",
  clean: "house cleaner",
  fix: "repair plumber electrician",
  learn: "study course class",
  streetfood: "rolex street food",
  move: "moving house truck furniture",
  carpool: "share ride",
  hire: "hire workers",
};
const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
function near(a: string, b: string) {
  if (a === b) return true;
  if (a.length < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (a[i] === b[i]) i++;
  if (a.length !== b.length)
    return a.length > b.length
      ? a.slice(i + 1) === b.slice(i)
      : b.slice(i + 1) === a.slice(i);
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] &&
      a[i + 1] === b[i] &&
      a.slice(i + 2) === b.slice(i + 2))
  );
}
export function searchHome(input: string, directory: HomeShortcut[]) {
  const q = normalize(input);
  if (!q || /\b(emergency|ambulance|sos)\b/.test(q)) return [];
  const terms = q
    .split(" ")
    .filter(
      (t) =>
        ![
          "i",
          "a",
          "to",
          "on",
          "the",
          "for",
          "please",
          "my",
          "want",
          "need",
          "me",
          "get",
          "find",
        ].includes(t),
    );
  const duration = q.match(
    /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d{1,2}) ?(?:hours?|hrs?)\b/,
  )?.[1];
  const hours =
    Number(duration) ||
    "zero one two three four five six seven eight nine ten eleven twelve"
      .split(" ")
      .indexOf(duration ?? "");
  const hourly = hours > 0 && hours <= 24;
  const intent = /\b(room|rooms|stay|hotel|lodge)\b/.test(q)
    ? ["stay"]
    : /without (a )?driver|self ?drive/.test(q)
      ? ["selfdrive"]
      : /car with (a )?driver/.test(q)
        ? ["car"]
        : /hire (a )?car|car hire/.test(q)
          ? ["selfdrive", "car"]
          : /\b(boda|bodaboda|motorbike)\b/.test(q)
            ? ["boda"]
            : /package|parcel|courier/.test(q)
              ? ["parcel"]
              : /\b(chicken|chiken|matooke|matoke|rice|beef|fish|eggs|milk|bread|beans|chapati|posho|kuku)\b/.test(
                    q,
                  )
                ? ["restaurants", "groceries"]
                : /\bride$/.test(q)
                  ? ["boda", "car", "carpool"]
                  : null;
  const results = directory
    .filter((s) => s.id !== "ambulance")
    .map((s) => {
      const words = normalize(
        [s.id, s.label, s.description, aliases[s.id]].join(" "),
      ).split(" ");
      const score = intent
        ? Number(intent.includes(s.id))
        : normalize(s.label) === q || s.id === q
          ? 100
          : terms.reduce(
              (n, t) =>
                n +
                Math.max(
                  0,
                  ...words.map((w) =>
                    w === t
                      ? 4
                      : t.length >= 3 && w.startsWith(t)
                        ? 2
                        : near(t, w)
                          ? 1
                          : 0,
                  ),
                ),
              0,
            );
      const meal = s.id === "restaurants" && intent?.includes("groceries");
      const grocery = s.id === "groceries";
      const title = meal
        ? "Search prepared meals"
        : grocery
          ? "Search groceries"
          : s.id === "parcel"
            ? "Send a Parcel"
            : s.id === "selfdrive"
              ? "Self-drive"
              : s.id === "car" && intent?.includes("selfdrive")
                ? "Car with driver"
                : s.label;
      return {
        ...s,
        score,
        title,
        href:
          s.id === "stay" && hourly
            ? "/spaces/stay?homeHours=" + hours
            : meal
              ? "/food"
              : s.href,
        category: meal ? "Food" : grocery ? "Groceries" : title,
      };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);
  return results.filter((s) => s.score === results[0].score);
}
