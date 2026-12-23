/**
 * Single source of truth for Peebee Clarion Live Discovery & Interactive Practice examples.
 * Shared across API (server-side classification & admin filtering), Admin (independent toggles),
 * and Customer (live discovery rails, module pages, Practice detail screens, and /clarion-web).
 *
 * Every entry is explicitly classified as demonstration data (`isDemo: true`) and never
 * represents real users, live balances, real invitations, or real authority submissions.
 */

export type ClarionPracticeModule =
  | "celebrations"
  | "campaigns"
  | "projects"
  | "petitions"
  | "groups"
  | "circles";

export type CelebrationOccasionKey =
  | "birthday"
  | "wedding"
  | "anniversary"
  | "graduation"
  | "baby_shower"
  | "retirement"
  | "memorial"
  | "other";

export type ClarionPracticeVisibility = "public" | "private" | "approval";

export const CELEBRATION_OCCASION_KEYS: readonly CelebrationOccasionKey[] = [
  "birthday",
  "wedding",
  "anniversary",
  "graduation",
  "baby_shower",
  "retirement",
  "memorial",
  "other",
] as const;

export const CELEBRATION_OCCASION_LABELS: Record<CelebrationOccasionKey, string> = {
  birthday: "Birthday",
  wedding: "Wedding",
  anniversary: "Anniversary",
  graduation: "Graduation",
  baby_shower: "Baby shower",
  retirement: "Retirement",
  memorial: "Remembrance",
  other: "Other celebration",
};

export const CLARION_PRACTICE_MODULE_LABELS: Record<ClarionPracticeModule, string> = {
  celebrations: "Celebrations",
  campaigns: "Campaigns",
  projects: "Projects",
  petitions: "Petitions",
  groups: "Groups",
  circles: "Circles",
};

export type ClarionPracticeExample = {
  id: string;
  aliases?: readonly string[];
  module: ClarionPracticeModule;
  subtype: string;
  subtypeLabel: string;
  visibility: ClarionPracticeVisibility;
  isDemo: true;
  classification: "practice_example";
  badge: "Practice Example";
  visibilityBadge: string;
  /** Title used inside Practice Mode. */
  title: string;
  /** Safe title shown on live discovery (generic teaser for private items). */
  liveTitle: string;
  /** Safe summary shown on live discovery (never exposes private event/circle details). */
  liveSummary: string;
  organizer: string;
  area: string;
  image: string;
  alt: string;
  practiceHref: string;
  webPracticeHref: string;
  metricLabel: string;
  /** Whether to feature this card in the compact live Clarion Home rail by default. */
  featuredOnHome?: boolean;
};

export type PublicClarionPracticeExample = {
  id: string;
  module: ClarionPracticeModule;
  subtype: string;
  subtypeLabel: string;
  visibility: ClarionPracticeVisibility;
  isDemo: true;
  classification: "practice_example";
  badge: "Practice Example";
  visibilityBadge: string;
  title: string;
  summary: string;
  organizer: string;
  area: string;
  image: string;
  alt: string;
  practiceHref: string;
  webPracticeHref: string;
  metricLabel: string;
  featuredOnHome: boolean;
};

const celebrationItem = (
  occasion: CelebrationOccasionKey,
  visibility: "public" | "private",
  spec: {
    title: string;
    liveTitle: string;
    liveSummary: string;
    organizer: string;
    area: string;
    image: string;
    alt: string;
    metricLabel: string;
    aliases?: readonly string[];
    featuredOnHome?: boolean;
  },
): ClarionPracticeExample => {
  const id = `${occasion}-${visibility}`;
  const label = CELEBRATION_OCCASION_LABELS[occasion];
  return {
    id,
    aliases: spec.aliases,
    module: "celebrations",
    subtype: occasion,
    subtypeLabel: label,
    visibility,
    isDemo: true,
    classification: "practice_example",
    badge: "Practice Example",
    visibilityBadge: visibility === "private" ? "Invite-only example" : "Public example",
    title: spec.title,
    liveTitle: spec.liveTitle,
    liveSummary: spec.liveSummary,
    organizer: visibility === "private" ? "Private host (Practice)" : spec.organizer,
    area: visibility === "private" ? "Revealed after invite verification" : spec.area,
    image: spec.image,
    alt: spec.alt,
    practiceHref: `/clarion/celebrations?practice=ui&open=${encodeURIComponent(id)}`,
    webPracticeHref: `/clarion-web/celebrations/${encodeURIComponent(id)}?practice=ui`,
    metricLabel: spec.metricLabel,
    featuredOnHome: spec.featuredOnHome,
  };
};

export const CLARION_PRACTICE_CATALOGUE: readonly ClarionPracticeExample[] = [
  // ── Celebrations: 2 complete examples (1 public, 1 private) for ALL 8 supported types ──
  celebrationItem("birthday", "public", {
    aliases: ["birthday"],
    title: "Amina’s garden birthday",
    liveTitle: "Amina’s garden birthday",
    liveSummary: "Open celebration walkthrough with guestbook wishes, RSVP, updates, comments, and optional Practice gift.",
    organizer: "Amina & friends from Kitoro",
    area: "Kitoro, Entebbe",
    image: "/clarion/practice-birthday-cover.webp",
    alt: "Friends smiling beside a birthday cake in a sunny garden",
    metricLabel: "Public birthday · RSVP & guestbook",
    featuredOnHome: true,
  }),
  celebrationItem("birthday", "private", {
    title: "Brian’s 30th lakeside birthday party",
    liveTitle: "Private birthday party invitation",
    liveSummary: "Receive a private birthday party invite, verify your guest code, reveal the party venue, RSVP, and test your digital party pass.",
    organizer: "Private host (Practice)",
    area: "Entebbe",
    image: "/clarion/practice-birthday-cover.webp",
    alt: "Sample invitation cover for a private birthday party celebration",
    metricLabel: "Invite-only party · Pass & check-in",
    featuredOnHome: true,
  }),
  {
    id: "birthday-gifts",
    module: "celebrations",
    subtype: "birthday",
    subtypeLabel: "Birthday · Gifts",
    visibility: "public",
    isDemo: true,
    classification: "practice_example",
    badge: "Practice Example",
    visibilityBadge: "Public · Gifts enabled",
    title: "Sarah’s 35th birthday wishlist & gifts",
    liveTitle: "Sarah’s 35th birthday (accepting gifts)",
    liveSummary: "Try a birthday celebration accepting optional simulated gifts alongside guestbook wishes, RSVP, and Practice gift checkout.",
    organizer: "Sarah Nankya & friends",
    area: "Ntinda, Kampala",
    image: "/clarion/practice-birthday-cover.webp",
    alt: "Birthday celebration accepting optional Practice gifts",
    practiceHref: "/clarion/celebrations?practice=ui&open=birthday-gifts",
    webPracticeHref: "/clarion-web/celebrations/birthday-gifts?practice=ui",
    metricLabel: "Public birthday · Simulated gifts",
    featuredOnHome: true,
  },
  {
    id: "birthday-campaign",
    module: "celebrations",
    subtype: "birthday",
    subtypeLabel: "Birthday · Campaign",
    visibility: "public",
    isDemo: true,
    classification: "practice_example",
    badge: "Practice Example",
    visibilityBadge: "Public · Attached campaign",
    title: "Joseph’s birthday for Kigungu families",
    liveTitle: "Joseph’s birthday + attached fundraiser",
    liveSummary: "Celebrate Joseph’s birthday and support his attached separate fundraising campaign (Mosquito nets for Kigungu families) in Practice.",
    organizer: "Joseph Mugisha",
    area: "Kigungu, Entebbe",
    image: "/clarion/practice-birthday-cover.webp",
    alt: "Birthday celebration paired with an attached community fundraising campaign",
    practiceHref: "/clarion/celebrations?practice=ui&open=birthday-campaign",
    webPracticeHref: "/clarion-web/celebrations/birthday-campaign?practice=ui",
    metricLabel: "Birthday · Linked campaign",
    featuredOnHome: true,
  },
  celebrationItem("wedding", "public", {
    aliases: ["wedding"],
    title: "Maya & Daniel’s garden wedding",
    liveTitle: "Maya & Daniel’s garden wedding",
    liveSummary: "Explore wedding RSVPs, ceremony updates, guestbook wishes, and optional installment pledges in Practice.",
    organizer: "Maya & Daniel",
    area: "Lakeside, Entebbe",
    image: "/clarion/practice-wedding-cover.webp",
    alt: "Couple walking through a lush garden after a wedding ceremony",
    metricLabel: "Public wedding · RSVP & pledge",
    featuredOnHome: true,
  }),
  celebrationItem("wedding", "private", {
    title: "Private Kukyala & family dinner",
    liveTitle: "Private wedding invitation",
    liveSummary: "Experience a protected family wedding invitation with code verification, guest pass, and single-use check-in.",
    organizer: "Private host (Practice)",
    area: "Wakiso",
    image: "/clarion/practice-wedding-cover.webp",
    alt: "Sample invitation cover for a private wedding celebration",
    metricLabel: "Invite-only · Protected guest pass",
  }),
  celebrationItem("anniversary", "public", {
    title: "Sarah & Moses’ 25th Silver Jubilee",
    liveTitle: "Sarah & Moses’ 25th Silver Jubilee",
    liveSummary: "Open 25th anniversary luncheon with milestone stories, guestbook tributes, RSVP, and organizer updates.",
    organizer: "Sarah & Moses Family",
    area: "Mukono",
    image: "/clarion/practice-anniversary-cover.webp",
    alt: "Ugandan couple smiling warmly at a sunlit garden anniversary luncheon",
    metricLabel: "Public anniversary · Tributes & RSVP",
  }),
  celebrationItem("anniversary", "private", {
    title: "Private 10th anniversary toast",
    liveTitle: "Private anniversary invitation",
    liveSummary: "Test an invite-only anniversary toast with guest verification, venue unlock after RSVP, and digital pass.",
    organizer: "Private host (Practice)",
    area: "Kampala",
    image: "/clarion/practice-anniversary-cover.webp",
    alt: "Sample invitation cover for a private anniversary celebration",
    metricLabel: "Invite-only · Verified guest access",
  }),
  celebrationItem("graduation", "public", {
    title: "Kato’s Makerere graduation party",
    liveTitle: "Kato’s Makerere graduation party",
    liveSummary: "Celebrate a fictional graduate with congratulatory wishes, open RSVP, updates, and optional Practice gift.",
    organizer: "Kato & the Ssemwogerere family",
    area: "Wandegeya, Kampala",
    image: "/clarion/practice-graduation-cover.webp",
    alt: "University graduate celebrating outdoors with proud family members",
    metricLabel: "Public graduation · Wishes & RSVP",
  }),
  celebrationItem("graduation", "private", {
    title: "Private family graduation dinner",
    liveTitle: "Private graduation invitation",
    liveSummary: "Walk through a private family graduation invite with verification check, RSVP pass, and check-in.",
    organizer: "Private host (Practice)",
    area: "Kampala",
    image: "/clarion/practice-graduation-cover.webp",
    alt: "Sample invitation cover for a private graduation celebration",
    metricLabel: "Invite-only · Private dinner pass",
  }),
  celebrationItem("baby_shower", "public", {
    title: "Welcome Baby Namono — community shower",
    liveTitle: "Welcome Baby Namono — community shower",
    liveSummary: "Try an open baby shower with warm wishes, optional simulated baby gifts, comments, and event updates.",
    organizer: "Friends of Namono",
    area: "Jinja",
    image: "/clarion/practice-baby-shower-cover.webp",
    alt: "Decorated garden table for a warm Ugandan baby shower celebration",
    metricLabel: "Public baby shower · Wishes & gifts",
  }),
  celebrationItem("baby_shower", "private", {
    title: "Private sisters’ baby shower",
    liveTitle: "Private baby shower invitation",
    liveSummary: "Experience a private baby shower invitation with guest code check, RSVP, venue reveal, and pass.",
    organizer: "Private host (Practice)",
    area: "Jinja",
    image: "/clarion/practice-baby-shower-cover.webp",
    alt: "Sample invitation cover for a private baby shower",
    metricLabel: "Invite-only · Venue after RSVP",
  }),
  celebrationItem("retirement", "public", {
    title: "Celebrating Teacher Grace’s 30 years",
    liveTitle: "Celebrating Teacher Grace’s 30 years",
    liveSummary: "Public farewell gathering for a beloved teacher with alumni tributes, RSVP, and optional appreciation gift.",
    organizer: "Kitoro Primary Alumni",
    area: "Kitoro, Entebbe",
    image: "/clarion/practice-retirement-cover.webp",
    alt: "Retiring teacher smiling while receiving flowers from colleagues in a garden",
    metricLabel: "Public retirement · Tributes & RSVP",
  }),
  celebrationItem("retirement", "private", {
    title: "Private staff farewell dinner",
    liveTitle: "Private retirement invitation",
    liveSummary: "Try a private colleagues-only farewell dinner with invitation verification, RSVP pass, and check-in.",
    organizer: "Private host (Practice)",
    area: "Entebbe",
    image: "/clarion/practice-retirement-cover.webp",
    alt: "Sample invitation cover for a private retirement dinner",
    metricLabel: "Invite-only · Staff guest list",
  }),
  celebrationItem("memorial", "public", {
    title: "Remembering Mzee Samuel Okello",
    liveTitle: "Remembering Mzee Samuel Okello",
    liveSummary: "Respectful public remembrance page with condolence guestbook, service updates, RSVP, and optional sympathy support.",
    organizer: "Okello Family",
    area: "Gulu",
    image: "/clarion/practice-memorial-cover.webp",
    alt: "Peaceful floral candlelit remembrance arrangement in warm evening light",
    metricLabel: "Public remembrance · Condolence book",
  }),
  celebrationItem("memorial", "private", {
    title: "Private family memorial vigil",
    liveTitle: "Private remembrance invitation",
    liveSummary: "Experience a protected family vigil invitation with private verification, service timing, and guest check-in.",
    organizer: "Private host (Practice)",
    area: "Gulu",
    image: "/clarion/practice-memorial-cover.webp",
    alt: "Sample invitation cover for a private remembrance gathering",
    metricLabel: "Invite-only · Family vigil access",
  }),
  celebrationItem("other", "public", {
    title: "Kigungu boat builders’ housewarming",
    liveTitle: "Kigungu boat builders’ housewarming",
    liveSummary: "Community workshop opening and housewarming with open RSVP, guestbook wishes, updates, and comments.",
    organizer: "Kigungu Craft Guild",
    area: "Kigungu, Entebbe",
    image: "/clarion/practice-other-celebration-cover.webp",
    alt: "Community members celebrating a workshop opening in warm afternoon light",
    metricLabel: "Public celebration · Open RSVP",
  }),
  celebrationItem("other", "private", {
    title: "Private family thanksgiving gathering",
    liveTitle: "Private celebration invitation",
    liveSummary: "Walk through a private thanksgiving invitation with code verification, digital pass, and check-in.",
    organizer: "Private host (Practice)",
    area: "Mbarara",
    image: "/clarion/practice-other-celebration-cover.webp",
    alt: "Sample invitation cover for a private thanksgiving celebration",
    metricLabel: "Invite-only · Verified RSVP pass",
  }),

  // ── Campaigns: Community fundraiser + Individual cause ──
  {
    id: "cleanup",
    module: "campaigns",
    subtype: "community_fundraiser",
    subtypeLabel: "Community fundraiser",
    visibility: "public",
    isDemo: true,
    classification: "practice_example",
    badge: "Practice Example",
    visibilityBadge: "Public example",
    title: "Saturday Lakeside Cleanup",
    liveTitle: "Saturday Lakeside Cleanup",
    liveSummary: "Community fundraiser for gloves, sacks, water, and waste collection with updates, comments, RSVP, and Practice pledge checkout.",
    organizer: "Lakeshore Neighbours",
    area: "Kigungu, Entebbe",
    image: "/clarion/practice-cleanup-cover.webp",
    alt: "Community volunteers preparing for a lakeside cleanup in Entebbe",
    practiceHref: "/clarion/campaigns?practice=ui&open=cleanup",
    webPracticeHref: "/clarion-web/campaigns/cleanup?practice=ui",
    metricLabel: "UGX 920K of 1.5M · Sample",
    featuredOnHome: true,
  },
  {
    id: "nets",
    module: "campaigns",
    subtype: "individual_cause",
    subtypeLabel: "Health & family cause",
    visibility: "public",
    isDemo: true,
    classification: "practice_example",
    badge: "Practice Example",
    visibilityBadge: "Public example",
    title: "Mosquito nets for Kigungu families",
    liveTitle: "Mosquito nets for Kigungu families",
    liveSummary: "Explore a health campaign with story, milestone progress, comments, volunteer sign-up, and simulated donation checkout.",
    organizer: "Kigungu Health Volunteers",
    area: "Kigungu, Entebbe",
    image: "/clarion/nets.webp",
    alt: "Community health volunteers organizing treated mosquito nets",
    practiceHref: "/clarion/campaigns?practice=ui&open=nets",
    webPracticeHref: "/clarion-web/campaigns/nets?practice=ui",
    metricLabel: "UGX 2.15M of 3M · Sample",
  },
  {
    id: "solomon-mobility",
    module: "campaigns",
    subtype: "individual_cause",
    subtypeLabel: "Individual cause",
    visibility: "public",
    isDemo: true,
    classification: "practice_example",
    badge: "Practice Example",
    visibilityBadge: "Public example",
    title: "Mobility wheelchair for Solomon’s recovery",
    liveTitle: "Mobility wheelchair for Solomon’s recovery",
    liveSummary: "Individual medical recovery cause with verified cost breakdown, updates, comments, and Practice pledge checkout.",
    organizer: "Namuwongo Neighbours Care",
    area: "Namuwongo, Kampala",
    image: "/clarion/practice-solomon-cover.webp",
    alt: "Community friends supporting a neighbour’s recovery in Kampala",
    practiceHref: "/clarion/campaigns?practice=ui&open=solomon-mobility",
    webPracticeHref: "/clarion-web/campaigns/solomon-mobility?practice=ui",
    metricLabel: "UGX 740K of 1.2M · Sample",
  },
  {
    id: "family-medical-private",
    module: "campaigns",
    subtype: "private_fundraiser",
    subtypeLabel: "Private fundraiser",
    visibility: "private",
    isDemo: true,
    classification: "practice_example",
    badge: "Practice Example",
    visibilityBadge: "Private invite example",
    title: "Private family medical & hospital bill support",
    liveTitle: "Private fundraising campaign",
    liveSummary: "Invite-only fundraising walkthrough: verify a private campaign link, review protected family updates, and test Practice pledges.",
    organizer: "Private organizer (Practice)",
    area: "Revealed after invite verification",
    image: "/clarion/practice-solomon-cover.webp",
    alt: "Generic illustration for a private invite-only fundraising campaign",
    practiceHref: "/clarion/campaigns?practice=ui&open=family-medical-private",
    webPracticeHref: "/clarion-web/campaigns/family-medical-private?practice=ui",
    metricLabel: "Invite-only · Private pledge flow",
    featuredOnHome: true,
  },

  // ── Projects: Community development + Volunteer/resource + Wedding Ceremony Project Plan ──
  {
    id: "borehole",
    module: "projects",
    subtype: "community_development",
    subtypeLabel: "Community development",
    visibility: "public",
    isDemo: true,
    classification: "practice_example",
    badge: "Practice Example",
    visibilityBadge: "Public example",
    title: "A borehole for Katabi",
    liveTitle: "A borehole for Katabi",
    liveSummary: "Stage-by-stage water project with milestones, evidence gallery, resource tracking, updates, and simulated contributions.",
    organizer: "Katabi Water Committee",
    area: "Katabi, Wakiso",
    image: "/clarion/borehole.webp",
    alt: "Community clean water borehole project in Katabi",
    practiceHref: "/clarion/projects?practice=ui&open=borehole",
    webPracticeHref: "/clarion-web/projects/borehole?practice=ui",
    metricLabel: "Stage 2 of 4 · Drilling",
    featuredOnHome: true,
  },
  {
    id: "outreach",
    module: "projects",
    subtype: "volunteer_resource",
    subtypeLabel: "Volunteer & resources",
    visibility: "public",
    isDemo: true,
    classification: "practice_example",
    badge: "Practice Example",
    visibilityBadge: "Public example",
    title: "School kits for 60 learners",
    liveTitle: "School kits for 60 learners",
    liveSummary: "Volunteer and supplies project where you can reserve resource items, join the packing crew, and track milestone handovers.",
    organizer: "St. John’s Outreach Team",
    area: "Nakiwogo, Entebbe",
    image: "/clarion/practice-books-cover.webp",
    alt: "Exercise books and school supplies arranged for community learners",
    practiceHref: "/clarion/projects?practice=ui&open=outreach",
    webPracticeHref: "/clarion-web/projects/outreach?practice=ui",
    metricLabel: "Stage 3 of 4 · 24/60 kits",
  },
  {
    id: "wedding-ceremony-plan",
    module: "projects",
    subtype: "wedding_ceremony_plan",
    subtypeLabel: "Wedding ceremony plan",
    visibility: "private",
    isDemo: true,
    classification: "practice_example",
    badge: "Practice Example",
    visibilityBadge: "Committee plan example",
    title: "Maya & Daniel’s wedding ceremony project plan",
    liveTitle: "Wedding ceremony project plan",
    liveSummary: "Plan a wedding ceremony with venue, catering, décor & photography milestones, committee tasks, supplier deposits, and contributions.",
    organizer: "Wedding Organizing Committee (Practice)",
    area: "Entebbe Lakeside (Practice)",
    image: "/clarion/practice-wedding-plan-cover.webp",
    alt: "Garden wedding ceremony planning illustration",
    practiceHref: "/clarion/projects?practice=ui&open=wedding-ceremony-plan",
    webPracticeHref: "/clarion-web/projects/wedding-ceremony-plan?practice=ui",
    metricLabel: "Stage 2 of 4 · Venue & catering",
    featuredOnHome: true,
  },

  // ── Petitions: Local infrastructure + Community service ──
  {
    id: "streetlights",
    module: "petitions",
    subtype: "local_infrastructure",
    subtypeLabel: "Local infrastructure",
    visibility: "public",
    isDemo: true,
    classification: "practice_example",
    badge: "Practice Example",
    visibilityBadge: "Public example",
    title: "Streetlights on Nakiwogo Road",
    liveTitle: "Streetlights on Nakiwogo Road",
    liveSummary: "Infrastructure petition with receiving authority, eligibility check, signing receipt, withdrawal/correction, and simulated submission.",
    organizer: "Nakiwogo Residents",
    area: "Nakiwogo, Entebbe",
    image: "/clarion/streetlights.webp",
    alt: "Evening road scene illustrating the Nakiwogo Road streetlights petition",
    practiceHref: "/clarion/petitions?practice=ui&open=streetlights",
    webPracticeHref: "/clarion-web/petitions/streetlights?practice=ui",
    metricLabel: "212 of 500 sample signatures",
    featuredOnHome: true,
  },
  {
    id: "library",
    module: "petitions",
    subtype: "community_service",
    subtypeLabel: "Community service",
    visibility: "public",
    isDemo: true,
    classification: "practice_example",
    badge: "Practice Example",
    visibilityBadge: "Public example",
    title: "Open the library on Saturdays",
    liveTitle: "Open the library on Saturdays",
    liveSummary: "Community service petition to the Town Clerk with simulated signing verification, confirmation receipt, and authority acknowledgment.",
    organizer: "Reading Together Entebbe",
    area: "Entebbe Municipality",
    image: "/clarion/library.webp",
    alt: "Community library shelves filled with children’s reading books",
    practiceHref: "/clarion/petitions?practice=ui&open=library",
    webPracticeHref: "/clarion-web/petitions/library?practice=ui",
    metricLabel: "78 of 150 sample signatures",
  },

  // ── Groups: Open-interest community + Approval-based private/paid group ──
  {
    id: "garden",
    module: "groups",
    subtype: "open_community",
    subtypeLabel: "Open community",
    visibility: "public",
    isDemo: true,
    classification: "practice_example",
    badge: "Practice Example",
    visibilityBadge: "Public example",
    title: "Entebbe Community Growers",
    liveTitle: "Entebbe Community Growers",
    liveSummary: "Free open-interest group with live Practice chat, posts, polls, pinned seed-pack offers, and member tier preview.",
    organizer: "Community Growers",
    area: "Kitoro, Entebbe",
    image: "/clarion/garden.webp",
    alt: "Community garden volunteers tending lush green vegetable beds",
    practiceHref: "/clarion/groups?practice=ui&open=garden",
    webPracticeHref: "/clarion-web/groups/garden?practice=ui",
    metricLabel: "Open · 36 sample members",
    featuredOnHome: true,
  },
  {
    id: "makers",
    module: "groups",
    subtype: "approval_group",
    subtypeLabel: "Approval & paid tier",
    visibility: "approval",
    isDemo: true,
    classification: "practice_example",
    badge: "Practice Example",
    visibilityBadge: "Approval example",
    title: "Entebbe Skills Circle",
    liveTitle: "Entebbe Skills Circle",
    liveSummary: "Approval-based makers group with join request review, simulated monthly dues checkout, member tiers, polls, and moderation.",
    organizer: "Skills Circle",
    area: "Entebbe",
    image: "/clarion/skills.webp",
    alt: "Craftspeople collaborating at a tailoring and kitenge workshop",
    practiceHref: "/clarion/groups?practice=ui&open=makers",
    webPracticeHref: "/clarion-web/groups/makers?practice=ui",
    metricLabel: "Approval · UGX 10,000/mo sample",
  },

  // ── Circles (DSLA): Two private fictional DSLAs with different share prices & loan rules ──
  {
    id: "katabi",
    aliases: ["circle"],
    module: "circles",
    subtype: "dsla_weekly",
    subtypeLabel: "Private DSLA",
    visibility: "private",
    isDemo: true,
    classification: "practice_example",
    badge: "Practice Example",
    visibilityBadge: "Private DSLA example",
    title: "Katabi Neighbours Circle",
    liveTitle: "Private Savings Circle · Weekly DSLA",
    liveSummary: "Private DSLA walkthrough (UGX 10,000 shares, 2× loan cap, 10% interest): invite onboarding, meeting in session, shares, loans & share-out.",
    organizer: "Member-run Circle (Practice)",
    area: "Private · Invite-only",
    image: "/clarion/circle-katabi.webp",
    alt: "Illustration of a private neighbourhood savings circle",
    practiceHref: "/clarion/circles?practice=ui&open=katabi",
    webPracticeHref: "/clarion-web/circles/katabi?practice=ui",
    metricLabel: "UGX 10,000/share · Meeting live",
    featuredOnHome: true,
  },
  {
    id: "kitoro",
    module: "circles",
    subtype: "dsla_monthly",
    subtypeLabel: "Private DSLA",
    visibility: "private",
    isDemo: true,
    classification: "practice_example",
    badge: "Practice Example",
    visibilityBadge: "Private DSLA example",
    title: "Kitoro Market Women",
    liveTitle: "Private Savings Circle · Market DSLA",
    liveSummary: "Private DSLA walkthrough (UGX 5,000 shares, 3× loan cap, 5% interest): invite approval, contributions, independent loan review & share-out.",
    organizer: "Member-run Circle (Practice)",
    area: "Private · Invite-only",
    image: "/clarion/circle-market.webp",
    alt: "Illustration of a private market women savings circle",
    practiceHref: "/clarion/circles?practice=ui&open=kitoro",
    webPracticeHref: "/clarion-web/circles/kitoro?practice=ui",
    metricLabel: "UGX 5,000/share · 12-month cycle",
  },
];

export const CLARION_PRACTICE_EXAMPLE_IDS: readonly string[] = CLARION_PRACTICE_CATALOGUE.map(
  (item) => item.id,
);

export function findClarionPracticeExample(
  idOrAlias: string | null | undefined,
  module?: ClarionPracticeModule,
): ClarionPracticeExample | null {
  if (!idOrAlias) return null;
  const key = idOrAlias.trim().toLowerCase();
  return (
    CLARION_PRACTICE_CATALOGUE.find(
      (item) =>
        (!module || item.module === module) &&
        (item.id.toLowerCase() === key || item.aliases?.some((a) => a.toLowerCase() === key)),
    ) ?? null
  );
}

/**
 * Produces the safe public live-discovery representation of a Practice example.
 * Private examples never expose real or detailed private data on live discovery.
 */
export function toPublicPracticeDiscoveryItem(
  item: ClarionPracticeExample,
): PublicClarionPracticeExample {
  return {
    id: item.id,
    module: item.module,
    subtype: item.subtype,
    subtypeLabel: item.subtypeLabel,
    visibility: item.visibility,
    isDemo: true,
    classification: "practice_example",
    badge: item.badge,
    visibilityBadge: item.visibilityBadge,
    title: item.liveTitle,
    summary: item.liveSummary,
    organizer: item.organizer,
    area: item.area,
    image: item.image,
    alt: item.alt,
    practiceHref: item.practiceHref,
    webPracticeHref: item.webPracticeHref,
    metricLabel: item.metricLabel,
    featuredOnHome: Boolean(item.featuredOnHome),
  };
}

export function filterEnabledPracticeDiscovery(
  config: { enabled: boolean; disabledIds: readonly string[] },
  module?: ClarionPracticeModule,
): PublicClarionPracticeExample[] {
  if (!config.enabled) return [];
  const disabled = new Set(config.disabledIds);
  return CLARION_PRACTICE_CATALOGUE.filter(
    (item) => !disabled.has(item.id) && (!module || item.module === module),
  ).map(toPublicPracticeDiscoveryItem);
}
