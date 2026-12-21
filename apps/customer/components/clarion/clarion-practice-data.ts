import type { ClarionSection } from "../../lib/clarion-nav";
export type DemoAction = "give" | "sign" | "volunteer" | "rsvp" | "join" | "paid";
export type DemoListing = {
  id: string;
  section: Exclude<ClarionSection, "dsla">;
  tag: string;
  title: string;
  organizer: string;
  area: string;
  summary: string;
  story?: string;
  update: string;
  actions: readonly DemoAction[];
  /** Cover photo shown on cards and the detail screen. */
  image: string;
  /** Photo for the detail screen's latest update. */
  updateImage: string;
  raised?: number;
  goal?: number;
  /** Petitions: signatures needed. */
  target?: number;
  /** Projects: current delivery stage, e.g. "Drilling". */
  stage?: string;
  /** Projects: stage position, e.g. [2, 4]. */
  step?: readonly [number, number];
  daysLeft?: number;
  /** Groups with paid membership: monthly dues in UGX. */
  fee?: number;
  /** Faces for the avatar stack. */
  people?: readonly string[];
  supporters: number;
};

const face = (name: string) => `/practice-people/${name}.webp`;
const FACES = {
  grace: face("grace-atim"), joseph: face("joseph-mugisha"), agnes: face("agnes-tendo"), brian: face("brian-lubwama"),
  maria: face("maria-nakitende"), peter: face("peter-kato"), joan: face("joan-akello"), isaac: face("isaac-wamala"),
  betty: face("betty-nalwoga"), moses: face("moses-okello"), dorothy: face("dorothy-nankya"), hassan: face("hassan-mukasa"),
};

export const DEMO_LISTINGS: readonly DemoListing[] = [
  {
    id: "cleanup", section: "campaigns", tag: "Environment", title: "Saturday Lakeside Cleanup",
    organizer: "Lakeshore Neighbours", area: "Kigungu, Entebbe", raised: 920_000, goal: 1_500_000, supporters: 64, daysLeft: 9,
    updateImage: "/clarion/update-cleanup.webp", image: "/clarion/practice-cleanup-cover.webp", people: [FACES.grace, FACES.peter, FACES.joan],
    summary: "Help the Kigungu crew clear plastic from the landing site before the next rains.",
    story: "At our last Saturday sweep, we filled fourteen sacks before breakfast. Then the wind pushed more bottles into the reeds by the boat landing. This time we’re splitting into two small crews: one on the footpath, one along the shore.\n\nI’m Grace from Lakeshore Neighbours. If you can spare two hours, meet the volunteer lead by the landing site. Bring closed shoes; we’ll have gloves, sacks and drinking water. Don’t enter the water or handle broken glass. Tell the team lead instead.\n\nThe sample budget covers gloves and sacks, drinking water and collection by the waste truck. We’ll post the sack count and where the waste went after the cleanup. All names, contributions and activity here are for Practice.",
    update: "The first stretch is clear: 14 sacks collected. The truck is booked; the next crew will focus on the reeds behind the landing site.",
    actions: ["give", "volunteer", "rsvp"],
  },
  {
    id: "nets", section: "campaigns", tag: "Health", title: "Mosquito nets for Kigungu families",
    organizer: "Kigungu Health Volunteers", area: "Kigungu, Entebbe", raised: 2_150_000, goal: 3_000_000, supporters: 118, daysLeft: 14,
    updateImage: "/clarion/update-nets.webp", image: "/clarion/nets.webp", people: [FACES.betty, FACES.moses, FACES.agnes],
    summary: "Every UGX 15,000 puts a treated net over a child’s bed.",
    update: "180 nets handed out so far. The next distribution is on 4 January.",
    actions: ["give", "volunteer"],
  },
  {
    id: "borehole", section: "projects", tag: "Clean water", title: "A borehole for Katabi",
    organizer: "Katabi Water Committee", area: "Katabi, Wakiso", raised: 2_450_000, goal: 6_000_000, supporters: 43,
    stage: "Drilling", step: [2, 4], daysLeft: 30, updateImage: "/clarion/update-borehole.webp", image: "/clarion/borehole.webp", people: [FACES.joseph, FACES.dorothy, FACES.hassan],
    summary: "A new borehole so 300 households no longer walk 2 km for water.",
    update: "The site survey is complete. Drilling and a water-quality test come next.",
    actions: ["give"],
  },
  {
    id: "outreach", section: "projects", tag: "Education", title: "School kits for 60 learners",
    organizer: "St. John’s Outreach Team", area: "Nakiwogo, Entebbe", raised: 480_000, goal: 1_200_000, supporters: 16,
    stage: "Packing", step: [3, 4], daysLeft: 21, updateImage: "/clarion/update-school-kits.webp", image: "/clarion/practice-books-cover.webp", people: [FACES.maria, FACES.isaac],
    summary: "Help a local outreach team pack 60 kits with exercise books, pencils and bags.",
    story: "I’m Maria, the packing lead. Teachers told us that a small kit students can keep at school would help most. We picked a simple list: four exercise books, two pencils, an eraser and a bag per learner.\n\nOur team has packed 24 of the 60 kits. The next job is checking supplies, then packing the rest with our adult volunteers. After the school coordinator signs for them, we’ll post the kit count, not the names or photos of pupils.\n\nThis is a fictional Practice project. No real donation is taken.",
    update: "24 kits are packed and counted. We still need supplies for the remaining 36 before the coordinator can schedule the staffed handover.",
    actions: ["give", "volunteer"],
  },
  {
    id: "library", section: "petitions", tag: "Education", title: "Open the library on Saturdays",
    organizer: "Reading Together Entebbe", area: "Entebbe Municipality", supporters: 78, target: 150,
    updateImage: "/clarion/update-library.webp", image: "/clarion/library.webp", people: [FACES.joan, FACES.brian, FACES.betty],
    summary: "Ask the Municipal Council to open the public library on Saturdays for children.",
    update: "Signatures go to the Town Clerk on 15 January.",
    actions: ["sign"],
  },
  {
    id: "streetlights", section: "petitions", tag: "Safety", title: "Streetlights on Nakiwogo Road",
    organizer: "Nakiwogo Residents", area: "Nakiwogo, Entebbe", supporters: 212, target: 500,
    updateImage: "/clarion/update-streetlights.webp", image: "/clarion/streetlights.webp", people: [FACES.moses, FACES.grace, FACES.peter],
    summary: "Working streetlights from the boda stage to the landing site.",
    update: "The council roads committee meets in February.",
    actions: ["sign"],
  },
  {
    id: "garden", section: "groups", tag: "Free", title: "Entebbe Community Growers",
    organizer: "Community Growers", area: "Kitoro, Entebbe", supporters: 36,
    updateImage: "/clarion/update-garden.webp", image: "/clarion/garden.webp", people: [FACES.agnes, FACES.joseph, FACES.dorothy, FACES.brian],
    summary: "Share seedlings and tend the Kitoro garden together.",
    update: "Next garden day: Saturday at 9 a.m.",
    actions: ["join"],
  },
  {
    id: "makers", section: "groups", tag: "UGX 10,000 / month", title: "Entebbe Skills Circle", fee: 10_000,
    organizer: "Skills Circle", area: "Entebbe", supporters: 52,
    updateImage: "/clarion/update-skills.webp", image: "/clarion/skills.webp", people: [FACES.maria, FACES.betty, FACES.isaac, FACES.joan],
    summary: "Monthly tailoring and craft workshops with peer mentors.",
    update: "December workshop: kitenge bags, Saturday at 2 p.m.",
    actions: ["paid"],
  },
  {
    id: "runners", section: "groups", tag: "Free", title: "Lakeside Morning Runners",
    organizer: "Lakeside Runners", area: "Entebbe", supporters: 87,
    updateImage: "/clarion/update-runners.webp", image: "/clarion/runners.webp", people: [FACES.peter, FACES.hassan, FACES.grace, FACES.moses],
    summary: "5 km along the lake road, Tuesdays and Saturdays at 6 a.m.",
    update: "Saturday’s route starts at the Botanical Gardens gate.",
    actions: ["join"],
  },
];

export const DEMO_TEMPLATES: readonly DemoListing[] = [
  {
    id: "demo-created-project", section: "projects", tag: "Education", title: "A reading corner for our classroom",
    organizer: "You", area: "Entebbe", people: [FACES.maria, FACES.isaac], supporters: 0, raised: 0, goal: 500_000, stage: "Planning", step: [1, 4], daysLeft: 30,
    updateImage: "/clarion/update-reading-corner.webp", image: "/clarion/reading-corner.webp", summary: "Books and shelves for a reading corner at Kitoro Primary.",
    update: "Just published.", actions: ["give"],
  },
  {
    id: "demo-created-campaign", section: "campaigns", tag: "Environment", title: "Neighbourhood tree-planting day",
    organizer: "You", area: "Entebbe", people: [FACES.agnes, FACES.joseph, FACES.dorothy], supporters: 0, raised: 0, goal: 400_000, daysLeft: 30,
    updateImage: "/clarion/update-trees.webp", image: "/clarion/trees.webp", summary: "Plant and water 100 shade trees along our road.",
    update: "Just published.", actions: ["volunteer", "give"],
  },
  {
    id: "demo-created-petition", section: "petitions", tag: "Safety", title: "A zebra crossing by Kitoro Primary",
    organizer: "You", area: "Kitoro, Entebbe", people: [FACES.joan, FACES.brian], supporters: 0, target: 300,
    updateImage: "/clarion/update-zebra.webp", image: "/clarion/zebra-crossing.webp", summary: "A safe crossing for children on the school road.",
    update: "Just published.", actions: ["sign"],
  },
  {
    id: "demo-created-group", section: "groups", tag: "Free", title: "Entebbe Book Club",
    organizer: "You", area: "Entebbe", people: [FACES.grace, FACES.peter], supporters: 0,
    updateImage: "/clarion/update-book-club.webp", image: "/clarion/book-club.webp", summary: "One book a month, one evening to talk about it.",
    update: "Just published.", actions: ["join"],
  },
];

export const DEMO_ACTIONS = {
  give: { label: "Donate", confirm: "Donate", done: "Thank you for your donation.", selected: "Donated" },
  sign: { label: "Sign petition", confirm: "Sign petition", done: "Signature added.", selected: "Signed" },
  volunteer: { label: "Volunteer", confirm: "Volunteer", done: "You’re on the crew.", selected: "Volunteering" },
  rsvp: { label: "RSVP", confirm: "RSVP", done: "RSVP saved.", selected: "Going" },
  join: { label: "Join group", confirm: "Join group", done: "Welcome to the group.", selected: "Member" },
  paid: { label: "Join", confirm: "Join", done: "Membership active.", selected: "Member" },
} satisfies Record<DemoAction, { label: string; confirm: string; done: string; selected: string }>;

/** One set of confirmed totals for Practice cards, detail, and milestone previews. */
export function withPracticeListingResponses(listing: DemoListing, responses?: Partial<Record<DemoAction, number>>): DemoListing {
  const counted = listing.section === "petitions" ? responses?.sign
    : listing.section === "groups" ? Number(!!(responses?.join || responses?.paid)) : Number(!!responses?.give);
  return {
    ...listing,
    raised: listing.raised != null ? listing.raised + (responses?.give ?? 0) : undefined,
    supporters: listing.supporters + (counted ?? 0),
  };
}
