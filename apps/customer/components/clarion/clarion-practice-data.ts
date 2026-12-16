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
  update: string;
  actions: readonly DemoAction[];
  raised?: number;
  goal?: number;
  supporters: number;
};

export const DEMO_LISTINGS: readonly DemoListing[] = [
  {
    id: "borehole", section: "projects", tag: "Clean water", title: "A borehole for Katabi",
    organizer: "Katabi Water Circle", area: "Katabi, Wakiso", raised: 2_450_000, goal: 6_000_000, supporters: 43,
    summary: "Help a practice neighbourhood fund a borehole and make clean water easier to reach.",
    update: "The sample site survey is complete. The next milestone is drilling and a water-quality check.",
    actions: ["give"],
  },
  {
    id: "outreach", section: "projects", tag: "Community outreach", title: "School kits for 60 learners",
    organizer: "Hope Outreach Team", area: "Entebbe", raised: 480_000, goal: 1_200_000, supporters: 16,
    summary: "A fictional church outreach is putting together notebooks, pencils and school bags.",
    update: "The sample team has packed 24 kits. The next milestone is a weekend packing session.",
    actions: ["give", "volunteer"],
  },
  {
    id: "library", section: "petitions", tag: "Petition", title: "Saturday hours for the library",
    organizer: "Reading Together", area: "Entebbe", supporters: 78,
    summary: "Add a practice signature to show interest in a Saturday reading session for children and families.",
    update: "The sample organizers will share the final support count with the library coordinator.",
    actions: ["sign"],
  },
  {
    id: "cleanup", section: "campaigns", tag: "Community action", title: "Clean up the lakeshore",
    organizer: "Lakeshore Neighbours", area: "Entebbe", supporters: 24,
    summary: "Try reserving a spot on the planning call or signing up for the cleanup crew.",
    update: "The sample planning call is on Friday at 6 p.m. No real invitation will be sent.",
    actions: ["rsvp", "volunteer", "give"],
  },
  {
    id: "garden", section: "groups", tag: "Free membership", title: "Entebbe Community Growers",
    organizer: "Community Growers", area: "Entebbe", supporters: 36,
    summary: "Join a fictional group that shares seedlings and runs hands-on gardening sessions.",
    update: "Sample members meet monthly and take turns caring for the demonstration garden.",
    actions: ["join"],
  },
  {
    id: "makers", section: "groups", tag: "Paid membership demo", title: "Entebbe Skills Circle",
    organizer: "Skills Circle", area: "Entebbe", supporters: 52,
    summary: "Try how joining a skills group with example monthly dues would look. There is no billing.",
    update: "The sample membership includes a monthly workshop and a peer learning session.",
    actions: ["paid"],
  },
];

export const DEMO_TEMPLATES: readonly DemoListing[] = [
  {
    id: "demo-created-project", section: "projects", tag: "Education", title: "A reading corner for our classroom",
    organizer: "You · Practice organizer", area: "Entebbe", supporters: 0, raised: 0, goal: 500_000,
    summary: "Collect example contributions for books and shelves in a fictional classroom.",
    update: "This sample was published only in this Practice session.",
    actions: ["give"],
  },
  {
    id: "demo-created-campaign", section: "campaigns", tag: "Community action", title: "Neighbourhood tree-planting day",
    organizer: "You · Practice organizer", area: "Entebbe", supporters: 0,
    summary: "Recruit practice volunteers to plant and water shade trees in a fictional neighbourhood.",
    update: "This sample was published only in this Practice session.",
    actions: ["volunteer"],
  },
  {
    id: "demo-created-petition", section: "petitions", tag: "Petition", title: "Start a weekend reading club",
    organizer: "You · Practice organizer", area: "Entebbe", supporters: 0,
    summary: "Collect practice signatures from families interested in a weekly reading club.",
    update: "This sample was published only in this Practice session.",
    actions: ["sign"],
  },
];

export const DEMO_ACTIONS = {
  give: { label: "Try a donation", confirm: "Confirm practice donation", done: "Practice donation complete.", selected: "Donated in Practice" },
  sign: { label: "Sign the petition", confirm: "Confirm practice signature", done: "Practice signature added.", selected: "Signed in Practice" },
  volunteer: { label: "Volunteer", confirm: "Confirm practice sign-up", done: "Practice volunteer sign-up saved.", selected: "Volunteered in Practice" },
  rsvp: { label: "RSVP to the call", confirm: "Confirm practice RSVP", done: "Practice RSVP saved.", selected: "RSVP saved in Practice" },
  join: { label: "Join for free", confirm: "Confirm practice membership", done: "Practice membership active.", selected: "Joined in Practice" },
  paid: { label: "Try paid membership", confirm: "Confirm practice paid membership", done: "Practice paid membership active. No charge was made.", selected: "Joined in Practice" },
} satisfies Record<DemoAction, { label: string; confirm: string; done: string; selected: string }>;
