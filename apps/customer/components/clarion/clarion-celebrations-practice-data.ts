import type { CelebrationOccasionKey } from "@peebee/shared";

export type CelebrationPracticeFixture = {
  id: string;
  occasion: CelebrationOccasionKey;
  visibility: "public" | "private";
  title: string;
  host: string;
  image: string;
  alt: string;
  invitation: string;
  schedule: string;
  venue: string;
  dressCode?: string;
  inviteCode?: string;
  update: string;
  initialComment: string;
  wishes: readonly { name: string; text: string }[];
  guests: readonly { id: string; name: string; status: "confirmed" | "invited" | "declined"; checkedIn?: boolean }[];
  supportsPledge?: boolean;
  giftsFeatured?: boolean;
  giftOptions?: readonly { label: string; amount: number }[];
  linkedProjectHref?: string;
  linkedProjectLabel?: string;
  attachedCampaign?: {
    title: string;
    summary: string;
    href: string;
    metric: string;
  };
};

export const CELEBRATION_PRACTICE_FIXTURES: readonly CelebrationPracticeFixture[] = [
  // 1. Birthday (Public + Private Party Invite + Birthday Accepting Gifts + Birthday with Attached Fundraising Campaign)
  {
    id: "birthday-public",
    occasion: "birthday",
    visibility: "public",
    title: "Amina’s garden birthday",
    host: "Amina, with friends from Kitoro",
    image: "/clarion/practice-birthday-cover.webp",
    alt: "Amina and friends laughing beside a birthday cake in a garden",
    invitation: "Bring a story about the year we met, not a present. We’ll share cake in the garden and add everyone’s stories to the guestbook.",
    schedule: "Saturday · 3:00 to 5:00 p.m.",
    venue: "Fictional garden venue, Kitoro, Entebbe",
    update: "We’re moving the cake table under the veranda. The start time stays the same.",
    initialComment: "Garden seating is limited. Let us know here if you need a chair reserved.",
    wishes: [
      { name: "Grace A.", text: "Happy birthday, Amina! I’ve still got our first garden photo." },
      { name: "Brian K.", text: "I’ll bring that lemon cake you liked." },
    ],
    guests: [
      { id: "g-1", name: "Grace Atim", status: "confirmed", checkedIn: true },
      { id: "g-2", name: "Brian Lubwama", status: "confirmed" },
      { id: "g-3", name: "Joan Akello", status: "invited" },
    ],
  },
  {
    id: "birthday-private",
    occasion: "birthday",
    visibility: "private",
    title: "Brian’s 30th lakeside birthday party",
    host: "Brian Lubwama & close friends",
    image: "/clarion/practice-birthday-cover.webp",
    alt: "Friends celebrating a private lakeside birthday party in Entebbe",
    invitation: "You’re invited to Brian’s private 30th birthday party by the lake! Music, nyama choma, and cake cutting at 8:00 p.m. Verify your invite code to unlock the party venue and your digital entry pass.",
    schedule: "Saturday · 6:30 p.m. till late",
    venue: "Lakeshore Veranda, Bugonga, Entebbe (Fictional Practice venue)",
    dressCode: "Smart casual with a touch of gold",
    inviteCode: "PARTY30",
    update: "The acoustic band starts at 7:15 p.m. Show your Practice digital pass at the gate.",
    initialComment: "Parking is available inside the compound for invited guests.",
    wishes: [
      { name: "Isaac W.", text: "Welcome to the 30s club, Brian! Counting down to Saturday." },
      { name: "Maria N.", text: "Can’t wait to celebrate with the whole crew." },
    ],
    guests: [
      { id: "g-1", name: "Isaac Wamala", status: "confirmed" },
      { id: "g-2", name: "Maria Nakitende", status: "confirmed", checkedIn: true },
      { id: "g-3", name: "Peter Kato", status: "invited" },
    ],
  },
  {
    id: "birthday-gifts",
    occasion: "birthday",
    visibility: "public",
    title: "Sarah’s 35th birthday wishlist & gifts",
    host: "Sarah Nankya & friends",
    image: "/clarion/practice-birthday-cover.webp",
    alt: "Warm birthday gathering accepting optional Practice gifts",
    invitation: "Come celebrate Sarah’s 35th with afternoon tea, music, and laughter! Attending is completely free — if you’d like to send a birthday gift directly, choose an optional simulated gift below.",
    schedule: "Sunday · 2:00 to 6:00 p.m.",
    venue: "Ntinda Courtyard Café, Kampala (Fictional Practice venue)",
    update: "Gift wishes are open in Practice! Every simulated gift adds to Sarah’s Practice gift counter without touching real money.",
    initialComment: "Thank you everyone for the sweet birthday notes already!",
    wishes: [
      { name: "Dorothy N.", text: "Happy 35th Sarah! Sent a little cake-slice gift in Practice." },
      { name: "Agnes T.", text: "Wishing you a year full of health and joy!" },
    ],
    guests: [
      { id: "g-1", name: "Dorothy Nankya", status: "confirmed", checkedIn: true },
      { id: "g-2", name: "Agnes Tendo", status: "confirmed" },
      { id: "g-3", name: "Hassan Mukasa", status: "invited" },
    ],
    giftsFeatured: true,
    giftOptions: [
      { label: "Birthday toast", amount: 15_000 },
      { label: "Cake & flowers", amount: 35_000 },
      { label: "Weekend getaway fund", amount: 75_000 },
    ],
  },
  {
    id: "birthday-campaign",
    occasion: "birthday",
    visibility: "public",
    title: "Joseph’s birthday for Kigungu families",
    host: "Joseph Mugisha",
    image: "/clarion/practice-birthday-cover.webp",
    alt: "Birthday celebration raising awareness for an attached community campaign",
    invitation: "Instead of birthday presents this year, I’m dedicating my birthday to a separate Clarion campaign providing treated mosquito nets for Kigungu families. Leave a birthday wish, RSVP to our Saturday coffee meetup, or open the attached campaign below!",
    schedule: "Saturday · 10:00 a.m. coffee meetup",
    venue: "Kigungu Lakeside Lawn, Entebbe (Fictional Practice venue)",
    update: "We’ve already rallied 118 supporters on the attached Mosquito Nets campaign — thank you for making this birthday count!",
    initialComment: "Every birthday wish means the world, and supporting the attached campaign is 100% optional.",
    wishes: [
      { name: "Grace A.", text: "Happy birthday Joseph! Love that you paired your birthday with the Kigungu nets campaign." },
      { name: "Peter K.", text: "Just pledged in Practice on the attached campaign. Have a blessed year!" },
    ],
    guests: [
      { id: "g-1", name: "Grace Atim", status: "confirmed" },
      { id: "g-2", name: "Peter Kato", status: "confirmed" },
      { id: "g-3", name: "Joan Akello", status: "invited" },
    ],
    attachedCampaign: {
      title: "Mosquito nets for Kigungu families",
      summary: "Separate Clarion fundraising campaign attached to Joseph’s birthday. Every UGX 15,000 puts a treated net over a child’s bed (Practice simulation).",
      href: "/clarion/campaigns?practice=ui&open=nets",
      metric: "UGX 2.15M of UGX 3M · 118 supporters (Practice)",
    },
  },

  // 2. Wedding (Public + Private, both linked to the Wedding Ceremony Project Plan)
  {
    id: "wedding-public",
    occasion: "wedding",
    visibility: "public",
    title: "Maya and Daniel’s garden wedding",
    host: "Maya and Daniel",
    image: "/clarion/practice-wedding-cover.webp",
    alt: "Maya and Daniel walking through the garden after the ceremony",
    invitation: "We’re gathering our family and friends for a small garden ceremony, then supper together. Your RSVP is the only thing we need; gifts are optional.",
    schedule: "Saturday · 2:30 p.m. arrival",
    venue: "Fictional lakeside garden, Entebbe",
    dressCode: "Garden formal / kitenge",
    update: "The ceremony starts at 3:00 p.m. Please check your invite again before travelling.",
    initialComment: "We’ll post any timing changes here so guests can check before leaving.",
    wishes: [
      { name: "Dorothy N.", text: "So happy for you both. Thank you for keeping gifts optional." },
      { name: "Hassan M.", text: "Wishing you both a joyful day and many more." },
    ],
    guests: [
      { id: "g-1", name: "Dorothy Nankya", status: "confirmed" },
      { id: "g-2", name: "Hassan Mukasa", status: "confirmed" },
      { id: "g-3", name: "Agnes Tendo", status: "invited" },
    ],
    supportsPledge: true,
    linkedProjectHref: "/clarion/projects?practice=ui&open=wedding-ceremony-plan",
    linkedProjectLabel: "Open Maya & Daniel’s Wedding Ceremony Project Plan",
  },
  {
    id: "wedding-private",
    occasion: "wedding",
    visibility: "private",
    title: "Private Kukyala & family dinner",
    host: "Namukasa & Ssemwogerere Families",
    image: "/clarion/practice-wedding-cover.webp",
    alt: "Private Ugandan family wedding celebration in a garden",
    invitation: "An intimate family Kukyala and dinner before the main wedding. Verify your family invite code to view the homestead directions, RSVP, and generate your single-use guest pass.",
    schedule: "Friday · 4:00 p.m. family welcome",
    venue: "Ssemwogerere Family Courtyard, Wakiso (Fictional Practice venue)",
    dressCode: "Traditional gomesi / kanzu",
    inviteCode: "KUKYALA",
    update: "Family elders arrive at 4:00 p.m.; dinner will be served at 6:30 p.m.",
    initialComment: "Please confirm dietary preferences in the comments if needed.",
    wishes: [
      { name: "Auntie Betty", text: "May God bless your union and both families." },
      { name: "Joseph M.", text: "Honoured to be part of this special family evening." },
    ],
    guests: [
      { id: "g-1", name: "Betty Nalwoga", status: "confirmed", checkedIn: true },
      { id: "g-2", name: "Joseph Mugisha", status: "confirmed" },
      { id: "g-3", name: "Sarah K.", status: "invited" },
    ],
    supportsPledge: true,
    linkedProjectHref: "/clarion/projects?practice=ui&open=wedding-ceremony-plan",
    linkedProjectLabel: "View linked Wedding Ceremony Project Plan",
  },

  // 3. Anniversary
  {
    id: "anniversary-public",
    occasion: "anniversary",
    visibility: "public",
    title: "Sarah & Moses’ 25th Silver Jubilee",
    host: "Sarah & Moses Okello",
    image: "/clarion/practice-anniversary-cover.webp",
    alt: "Ugandan couple smiling warmly at a sunlit garden anniversary luncheon",
    invitation: "Twenty-five years of marriage, laughter, and community! Join us for an afternoon thanksgiving luncheon and share your favourite memory in our jubilee guestbook.",
    schedule: "Sunday · 1:00 to 5:00 p.m.",
    venue: "Seeta Community Gardens, Mukono (Fictional Practice venue)",
    update: "Thanksgiving service starts at 1:00 p.m., followed by lunch at 2:30 p.m.",
    initialComment: "Children are warmly welcome — we have a shaded lawn area.",
    wishes: [
      { name: "Grace A.", text: "25 years of inspiring all of us! Happy Silver Jubilee." },
      { name: "Peter K.", text: "Wishing you 25 more joyful years together." },
    ],
    guests: [
      { id: "g-1", name: "Grace Atim", status: "confirmed" },
      { id: "g-2", name: "Peter Kato", status: "confirmed" },
    ],
  },
  {
    id: "anniversary-private",
    occasion: "anniversary",
    visibility: "private",
    title: "Private 10th anniversary toast",
    host: "Esther & David",
    image: "/clarion/practice-anniversary-cover.webp",
    alt: "Private couple anniversary dinner celebration",
    invitation: "An intimate 10th anniversary candlelit toast with close friends. Verify your invite code to unlock the courtyard address and digital pass.",
    schedule: "Saturday · 7:00 p.m.",
    venue: "Kololo Terrace, Kampala (Fictional Practice venue)",
    inviteCode: "TENYRS",
    update: "Welcome drinks begin at 7:00 p.m. sharp.",
    initialComment: "Let us know if you need transport coordination from Ntinda.",
    wishes: [{ name: "Joan A.", text: "Ten wonderful years! So glad to celebrate with you." }],
    guests: [
      { id: "g-1", name: "Joan Akello", status: "confirmed" },
      { id: "g-2", name: "Hassan Mukasa", status: "invited" },
    ],
  },

  // 4. Graduation
  {
    id: "graduation-public",
    occasion: "graduation",
    visibility: "public",
    title: "Kato’s Makerere graduation party",
    host: "Kato & the Ssemwogerere family",
    image: "/clarion/practice-graduation-cover.webp",
    alt: "University graduate celebrating outdoors with proud family members",
    invitation: "After four years of Civil Engineering, Kato is graduating! Come celebrate with lunch, speeches, and music in the garden.",
    schedule: "Thursday · 2:00 to 7:00 p.m.",
    venue: "Wandegeya Community Hall, Kampala (Fictional Practice venue)",
    update: "The convoy from Freedom Square arrives at 2:15 p.m.",
    initialComment: "Drop your congratulatory notes in the guestbook even if you’re joining from upcountry!",
    wishes: [
      { name: "Moses O.", text: "Congratulations Engineer Kato! You made the neighbourhood proud." },
      { name: "Agnes T.", text: "Well deserved after all those late nights studying." },
    ],
    guests: [
      { id: "g-1", name: "Moses Okello", status: "confirmed" },
      { id: "g-2", name: "Agnes Tendo", status: "confirmed" },
    ],
  },
  {
    id: "graduation-private",
    occasion: "graduation",
    visibility: "private",
    title: "Private family graduation dinner",
    host: "Dr. Nalwoga’s Family",
    image: "/clarion/practice-graduation-cover.webp",
    alt: "Private family graduation celebration",
    invitation: "A private family dinner celebrating a Master’s in Public Health. Enter your invitation code to see the dining hall details and claim your guest pass.",
    schedule: "Friday · 6:00 p.m.",
    venue: "Bugolobi Family Residence, Kampala (Fictional Practice venue)",
    inviteCode: "GRAD26",
    update: "Family group photo at 6:30 p.m. before dinner.",
    initialComment: "Please RSVP by Wednesday so catering can finalize seats.",
    wishes: [{ name: "Dorothy N.", text: "So proud of this huge milestone!" }],
    guests: [
      { id: "g-1", name: "Dorothy Nankya", status: "confirmed" },
      { id: "g-2", name: "Isaac Wamala", status: "invited" },
    ],
  },

  // 5. Baby shower
  {
    id: "baby_shower-public",
    occasion: "baby_shower",
    visibility: "public",
    title: "Welcome Baby Namono — community shower",
    host: "Friends of Namono",
    image: "/clarion/practice-baby-shower-cover.webp",
    alt: "Decorated garden table for a warm Ugandan baby shower celebration",
    invitation: "Help us shower Namono with love, parenting advice, and warm wishes as we prepare to welcome Baby Namono! Gifts are completely optional.",
    schedule: "Saturday · 2:00 to 5:00 p.m.",
    venue: "Ripon Gardens, Jinja (Fictional Practice venue)",
    update: "Fresh fruit platters and hibiscus tea will be served at 2:30 p.m.",
    initialComment: "Share your best newborn tip in the guestbook!",
    wishes: [
      { name: "Maria N.", text: "Wishing you a safe delivery and endless joy with Baby Namono!" },
      { name: "Betty N.", text: "Can’t wait to meet the little one." },
    ],
    guests: [
      { id: "g-1", name: "Maria Nakitende", status: "confirmed" },
      { id: "g-2", name: "Betty Nalwoga", status: "confirmed" },
    ],
  },
  {
    id: "baby_shower-private",
    occasion: "baby_shower",
    visibility: "private",
    title: "Private sisters’ baby shower",
    host: "Grace & Sisters",
    image: "/clarion/practice-baby-shower-cover.webp",
    alt: "Private baby shower invitation",
    invitation: "A surprise private afternoon tea for our sister! Verify your invite code to unlock the secret garden location and confirm your seat.",
    schedule: "Sunday · 3:00 p.m.",
    venue: "Nile View Courtyard, Jinja (Fictional Practice venue)",
    inviteCode: "BABY26",
    update: "Remember: it’s a surprise! Please arrive 15 minutes early.",
    initialComment: "Wear soft cream or warm gold if you can.",
    wishes: [{ name: "Joan A.", text: "Shhh — I’ll be there right on time!" }],
    guests: [
      { id: "g-1", name: "Joan Akello", status: "confirmed" },
      { id: "g-2", name: "Agnes Tendo", status: "invited" },
    ],
  },

  // 6. Retirement
  {
    id: "retirement-public",
    occasion: "retirement",
    visibility: "public",
    title: "Celebrating Teacher Grace’s 30 years",
    host: "Kitoro Primary Alumni & Parents",
    image: "/clarion/practice-retirement-cover.webp",
    alt: "Classroom reading corner honoring a retiring teacher",
    invitation: "After 30 years of teaching primary mathematics and reading in Entebbe, Teacher Grace is retiring. Leave a tribute in the guestbook or RSVP to join her send-off.",
    schedule: "Saturday · 11:00 a.m. to 3:00 p.m.",
    venue: "Kitoro Primary School Hall, Entebbe (Fictional Practice venue)",
    update: "Former students from the 1998–2025 classes are sharing short tributes at noon.",
    initialComment: "If you can’t travel to Entebbe, leave a note in the guestbook — we’re printing it as a keepsake book!",
    wishes: [
      { name: "Brian L.", text: "Thank you Teacher Grace for teaching me to love numbers!" },
      { name: "Amina K.", text: "Enjoy a restful, joyful retirement." },
    ],
    guests: [
      { id: "g-1", name: "Brian Lubwama", status: "confirmed" },
      { id: "g-2", name: "Joseph Mugisha", status: "confirmed" },
    ],
  },
  {
    id: "retirement-private",
    occasion: "retirement",
    visibility: "private",
    title: "Private staff farewell dinner",
    host: "Entebbe Clinic Staff Committee",
    image: "/clarion/practice-retirement-cover.webp",
    alt: "Private staff farewell dinner",
    invitation: "An invite-only farewell dinner for Matron Lydia after 28 years of service. Enter your staff invitation code to view the venue and digital entry pass.",
    schedule: "Friday · 6:30 p.m.",
    venue: "Botanical Veranda, Entebbe (Fictional Practice venue)",
    inviteCode: "STAFF28",
    update: "Presentation of the retirement plaque is scheduled for 7:45 p.m.",
    initialComment: "Staff shuttle departs the main gate at 6:00 p.m.",
    wishes: [{ name: "Hassan M.", text: "Thank you for mentoring every nurse on the ward." }],
    guests: [
      { id: "g-1", name: "Hassan Mukasa", status: "confirmed" },
      { id: "g-2", name: "Maria Nakitende", status: "invited" },
    ],
  },

  // 7. Memorial / Remembrance
  {
    id: "memorial-public",
    occasion: "memorial",
    visibility: "public",
    title: "Remembering Mzee Samuel Okello",
    host: "The Okello Family",
    image: "/clarion/practice-memorial-cover.webp",
    alt: "Peaceful trees and sunlit foliage for a community remembrance",
    invitation: "We gather in gratitude to remember the life and community service of Mzee Samuel Okello. Please sign the condolence guestbook or RSVP for the memorial service.",
    schedule: "Saturday · 10:00 a.m. memorial service",
    venue: "St. Philip’s Community Grounds, Gulu (Fictional Practice venue)",
    update: "Order of service booklets will be shared at the entrance; candle lighting at 4:00 p.m.",
    initialComment: "Thank you to everyone sending prayers and memories from across Uganda.",
    wishes: [
      { name: "Peter K.", text: "Mzee Samuel mentored so many young farmers. May his soul rest in peace." },
      { name: "Dorothy N.", text: "Holding the Okello family close in our thoughts." },
    ],
    guests: [
      { id: "g-1", name: "Peter Kato", status: "confirmed" },
      { id: "g-2", name: "Dorothy Nankya", status: "confirmed" },
    ],
  },
  {
    id: "memorial-private",
    occasion: "memorial",
    visibility: "private",
    title: "Private family memorial vigil",
    host: "Okello Family Elders",
    image: "/clarion/practice-memorial-cover.webp",
    alt: "Private family remembrance vigil",
    invitation: "A quiet evening vigil and prayer service for immediate family and close friends. Verify your invitation code to view the homestead directions and timing.",
    schedule: "Friday · 5:30 p.m. vigil",
    venue: "Pece Family Homestead, Gulu (Fictional Practice venue)",
    inviteCode: "VIGIL1",
    update: "Evening prayers begin at 6:00 p.m.",
    initialComment: "Please confirm attendance so the family can arrange seating.",
    wishes: [{ name: "Isaac W.", text: "May eternal light shine upon him." }],
    guests: [
      { id: "g-1", name: "Isaac Wamala", status: "confirmed" },
      { id: "g-2", name: "Grace Atim", status: "invited" },
    ],
  },

  // 8. Other celebration
  {
    id: "other-public",
    occasion: "other",
    visibility: "public",
    title: "Kigungu boat builders’ housewarming",
    host: "Kigungu Craft Guild",
    image: "/clarion/practice-other-celebration-cover.webp",
    alt: "Warm sunlit building courtyard for a community housewarming",
    invitation: "Our new timber workshop roof is up! Join the Kigungu Craft Guild for an open-house celebration, tool showcase, and afternoon refreshments.",
    schedule: "Saturday · 1:00 to 4:30 p.m.",
    venue: "Kigungu Landing Workshop, Entebbe (Fictional Practice venue)",
    update: "Apprentice demonstrations start at 2:00 p.m.",
    initialComment: "Neighbours and families are welcome to tour the workshop.",
    wishes: [
      { name: "Joseph M.", text: "Congratulations on the new workshop space!" },
      { name: "Agnes T.", text: "Proud of the craftspeople in Kigungu." },
    ],
    guests: [
      { id: "g-1", name: "Joseph Mugisha", status: "confirmed" },
      { id: "g-2", name: "Agnes Tendo", status: "confirmed" },
    ],
  },
  {
    id: "other-private",
    occasion: "other",
    visibility: "private",
    title: "Private family thanksgiving gathering",
    host: "Mugisha Family",
    image: "/clarion/practice-other-celebration-cover.webp",
    alt: "Private family thanksgiving celebration",
    invitation: "An invite-only family thanksgiving for a safe harvest and new home. Enter your invite code to unlock directions, RSVP, and your guest pass.",
    schedule: "Sunday · 12:30 p.m.",
    venue: "Kamukuzi Hill, Mbarara (Fictional Practice venue)",
    inviteCode: "THANKS",
    update: "Lunch is served after the 1:00 p.m. thanksgiving prayer.",
    initialComment: "Let us know if you’re travelling from Kampala on Saturday.",
    wishes: [{ name: "Betty N.", text: "Grateful for all the blessings this year!" }],
    guests: [
      { id: "g-1", name: "Betty Nalwoga", status: "confirmed" },
      { id: "g-2", name: "Moses Okello", status: "invited" },
    ],
  },
];

export function findCelebrationPracticeFixture(open: string | null | undefined): CelebrationPracticeFixture | null {
  if (!open) return null;
  const key = open.trim().toLowerCase();
  if (key === "birthday") return CELEBRATION_PRACTICE_FIXTURES.find((f) => f.id === "birthday-public") ?? null;
  if (key === "wedding") return CELEBRATION_PRACTICE_FIXTURES.find((f) => f.id === "wedding-public") ?? null;
  return CELEBRATION_PRACTICE_FIXTURES.find((f) => f.id === key) ?? null;
}
