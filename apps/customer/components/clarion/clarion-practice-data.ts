import type { ClarionSection } from "../../lib/clarion-nav";
export type DemoAction = "give" | "sign" | "volunteer" | "rsvp" | "join" | "paid";
export type DemoResource = {
  id: string;
  title: string;
  unit: string;
  needed: number;
  committed: number;
};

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
  /** Petitions: receiving authority and eligibility note. */
  authority?: string;
  eligibility?: string;
  requestedAction?: string;
  /** Projects: current delivery stage, e.g. "Drilling". */
  stage?: string;
  /** Projects: stage position, e.g. [2, 4]. */
  step?: readonly [number, number];
  /** Projects: optional resource/volunteer items users can reserve in Practice. */
  resources?: readonly DemoResource[];
  /** Projects: optional link back to a paired Celebration example. */
  linkedCelebrationHref?: string;
  linkedCelebrationLabel?: string;
  daysLeft?: number;
  /** Groups with paid membership: monthly dues in UGX. */
  fee?: number;
  /** Visibility mode for private campaigns or approval-based groups. */
  visibility?: "public" | "private" | "approval";
  inviteCode?: string;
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
    story: "Kigungu Health Volunteers coordinate local malaria prevention along the peninsula. Every UGX 15,000 covers one long-lasting treated net delivered through community health workers.\n\nJoseph also paired his birthday celebration with this campaign so friends can pledge here instead of buying birthday presents. All totals and pledges are simulated for Practice.",
    update: "180 nets handed out so far. The next distribution is on 4 January.",
    actions: ["give", "volunteer"],
  },
  {
    id: "solomon-mobility", section: "campaigns", tag: "Individual cause", title: "Mobility wheelchair for Solomon’s recovery",
    organizer: "Namuwongo Neighbours Care", area: "Namuwongo, Kampala", raised: 740_000, goal: 1_200_000, supporters: 29, daysLeft: 18,
    updateImage: "/clarion/practice-solomon-cover.webp", image: "/clarion/practice-solomon-cover.webp", people: [FACES.isaac, FACES.dorothy, FACES.brian],
    summary: "Help Solomon get an all-terrain wheelchair and six physiotherapy sessions after his leg surgery.",
    story: "Solomon repairs radios in Namuwongo and is recovering after knee surgery. Neighbours and family verified the hospital invoice and local wheelchair supplier quote.\n\nThe budget covers an all-terrain folding wheelchair (UGX 850,000) and six follow-up physiotherapy visits (UGX 350,000). This is a fictional Practice individual cause — no real money moves.",
    update: "Physiotherapy clinic confirmed two morning slots per week once the wheelchair arrives.",
    actions: ["give"],
  },
  {
    id: "family-medical-private", section: "campaigns", tag: "Private fundraiser", title: "Private family medical & hospital bill support",
    organizer: "Okello & Namukasa Family Circle", area: "Entebbe (Invite-only)", raised: 1_450_000, goal: 2_500_000, supporters: 18, daysLeft: 12,
    visibility: "private", inviteCode: "CARE26",
    updateImage: "/clarion/practice-solomon-cover.webp", image: "/clarion/practice-solomon-cover.webp", people: [FACES.grace, FACES.betty, FACES.joseph],
    summary: "Invite-only family fundraising campaign. Verify your private campaign code to read the family update and test Practice pledges.",
    story: "Thank you for joining our private family campaign. Keeping this campaign invite-only protects our relative’s medical privacy while allowing family and close friends to coordinate support transparently.\n\nFunds go directly toward the hospital discharge balance and post-operative medication. Every pledge and receipt here is simulated in Practice Mode — no real funds move.",
    update: "Surgery went well! Discharge is planned for Friday once the final ward invoice is cleared.",
    actions: ["give"],
  },
  {
    id: "borehole", section: "projects", tag: "Clean water", title: "A borehole for Katabi",
    organizer: "Katabi Water Committee", area: "Katabi, Wakiso", raised: 2_450_000, goal: 6_000_000, supporters: 43,
    stage: "Drilling", step: [2, 4], daysLeft: 30, updateImage: "/clarion/update-borehole.webp", image: "/clarion/borehole.webp", people: [FACES.joseph, FACES.dorothy, FACES.hassan],
    summary: "A new borehole so 300 households no longer walk 2 km for water.",
    update: "The site survey is complete. Drilling and a water-quality test come next.",
    resources: [
      { id: "cement", title: "Cement bags for apron slab", unit: "bags", needed: 20, committed: 14 },
      { id: "water-test", title: "Independent water-quality test kit", unit: "kits", needed: 2, committed: 1 },
    ],
    actions: ["give", "volunteer"],
  },
  {
    id: "outreach", section: "projects", tag: "Education", title: "School kits for 60 learners",
    organizer: "St. John’s Outreach Team", area: "Nakiwogo, Entebbe", raised: 480_000, goal: 1_200_000, supporters: 16,
    stage: "Packing", step: [3, 4], daysLeft: 21, updateImage: "/clarion/update-school-kits.webp", image: "/clarion/practice-books-cover.webp", people: [FACES.maria, FACES.isaac],
    summary: "Help a local outreach team pack 60 kits with exercise books, pencils and bags.",
    story: "I’m Maria, the packing lead. Teachers told us that a small kit students can keep at school would help most. We picked a simple list: four exercise books, two pencils, an eraser and a bag per learner.\n\nOur team has packed 24 of the 60 kits. The next job is checking supplies, then packing the rest with our adult volunteers. After the school coordinator signs for them, we’ll post the kit count, not the names or photos of pupils.\n\nThis is a fictional Practice project. No real donation is taken.",
    update: "24 kits are packed and counted. We still need supplies for the remaining 36 before the coordinator can schedule the staffed handover.",
    resources: [
      { id: "books", title: "96-page exercise books", unit: "dozens", needed: 20, committed: 12 },
      { id: "bags", title: "Canvas school bags", unit: "bags", needed: 60, committed: 38 },
      { id: "packers", title: "Saturday packing volunteers", unit: "spots", needed: 10, committed: 6 },
    ],
    actions: ["give", "volunteer"],
  },
  {
    id: "wedding-ceremony-plan", section: "projects", tag: "Wedding plan", title: "Maya & Daniel’s wedding ceremony project plan",
    organizer: "Wedding Organizing Committee", area: "Lakeside, Entebbe", raised: 4_800_000, goal: 8_500_000, supporters: 34,
    stage: "Venue & catering", step: [2, 4], daysLeft: 26, updateImage: "/clarion/practice-wedding-cover.webp", image: "/clarion/practice-wedding-cover.webp", people: [FACES.dorothy, FACES.hassan, FACES.agnes],
    summary: "Coordinate venue tents, catering, décor, photography, committee tasks, and supplier deposits for Maya & Daniel’s ceremony.",
    story: "This fictional Clarion Project shows how a wedding organizing committee plans ceremony milestones transparently alongside a Wedding Celebration.\n\nStage 1 locked the lakeside garden venue and church slot. Stage 2 covers catering deposits, floral décor, and sound/photography bookings. Committee members can reserve tasks, review supplier milestones, and record simulated contributions without real money moving.",
    update: "Lakeside garden venue deposit confirmed! Catering tasting and floral décor sign-off are scheduled for Wednesday.",
    resources: [
      { id: "tents", title: "Garden tents & chairs setup team", unit: "committee leads", needed: 4, committed: 3 },
      { id: "catering", title: "Catering & cake tasting sign-off", unit: "reviews", needed: 3, committed: 2 },
      { id: "ushering", title: "Ceremony ushers & guest check-in", unit: "volunteers", needed: 8, committed: 5 },
    ],
    linkedCelebrationHref: "/clarion/celebrations?practice=ui&open=wedding-public",
    linkedCelebrationLabel: "View Maya & Daniel’s Wedding Celebration",
    actions: ["give", "volunteer"],
  },
  {
    id: "library", section: "petitions", tag: "Education", title: "Open the library on Saturdays",
    organizer: "Reading Together Entebbe", area: "Entebbe Municipality", supporters: 78, target: 150,
    authority: "Town Clerk & Municipal Public Library Board, Entebbe",
    eligibility: "Entebbe Municipality residents, parents, teachers, or library card holders (18+).",
    requestedAction: "Extend Entebbe Public Library opening hours to Saturdays from 9:00 a.m. to 3:00 p.m. for school children.",
    updateImage: "/clarion/update-library.webp", image: "/clarion/library.webp", people: [FACES.joan, FACES.brian, FACES.betty],
    summary: "Ask the Municipal Council to open the public library on Saturdays for children.",
    update: "Signatures go to the Town Clerk on 15 January.",
    actions: ["sign"],
  },
  {
    id: "streetlights", section: "petitions", tag: "Safety", title: "Streetlights on Nakiwogo Road",
    organizer: "Nakiwogo Residents", area: "Nakiwogo, Entebbe", supporters: 212, target: 500,
    authority: "Entebbe Municipal Council — Works & Roads Committee",
    eligibility: "Residents, commuters, and business operators along Nakiwogo Road (18+).",
    requestedAction: "Install and maintain 18 solar streetlights from the Nakiwogo boda stage to the ferry landing site.",
    updateImage: "/clarion/update-streetlights.webp", image: "/clarion/streetlights.webp", people: [FACES.moses, FACES.grace, FACES.peter],
    summary: "Working streetlights from the boda stage to the landing site.",
    update: "The council roads committee meets in February.",
    actions: ["sign"],
  },
  {
    id: "garden", section: "groups", tag: "Free", title: "Entebbe Community Growers",
    organizer: "Community Growers", area: "Kitoro, Entebbe", supporters: 36, visibility: "public",
    updateImage: "/clarion/update-garden.webp", image: "/clarion/garden.webp", people: [FACES.agnes, FACES.joseph, FACES.dorothy, FACES.brian],
    summary: "Share seedlings and tend the Kitoro garden together.",
    update: "Next garden day: Saturday at 9 a.m.",
    actions: ["join"],
  },
  {
    id: "makers", section: "groups", tag: "Approval · UGX 10,000 / mo", title: "Entebbe Skills Circle", fee: 10_000, visibility: "approval",
    organizer: "Skills Circle", area: "Entebbe", supporters: 52,
    updateImage: "/clarion/update-skills.webp", image: "/clarion/skills.webp", people: [FACES.maria, FACES.betty, FACES.isaac, FACES.joan],
    summary: "Approval-based tailoring and craft workshops with peer mentors, member tiers, and optional simulated monthly dues.",
    update: "December workshop: kitenge bags, Saturday at 2 p.m.",
    actions: ["paid"],
  },
  {
    id: "runners", section: "groups", tag: "Free", title: "Lakeside Morning Runners", visibility: "public",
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
