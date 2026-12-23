import { findClarionPracticeExample } from "@peebee/shared";
import { findCelebrationPracticeFixture } from "../clarion/clarion-celebrations-practice-data";
import { DEMO_LISTINGS, type DemoListing } from "../clarion/clarion-practice-data";
import type { WebSection } from "./sections";

export type Sample = { id: string; title: string; image: string; label: string; story: string; listing?: DemoListing; area?: string; update?: string };
const examples: Record<string, Sample> = {
  books: { id: "books", title: "Thirty books for our school", image: "/clarion/practice-books-cover.webp", label: "Project · books wanted", story: "Offer clean primary-school storybooks for a fictional school near Entebbe. Wait for the coordinator to confirm before travelling. There’s a staffed drop-off in the example; no money is collected.", area: "Entebbe (sample)" },
  birthday: { id: "birthday", title: "Amina’s birthday", label: "Fictional birthday", image: "/demo-food/chocolate-celebration-cake.webp", story: "Celebrate Amina with a wish or try the RSVP. Giving is optional and never required to attend. This is a fictional invitation, not a public list of real birthdays." },
  wedding: { id: "wedding", title: "Maya and Daniel’s wedding", label: "Fictional wedding", image: "/clarion/update-garden.webp", story: "Try a wedding RSVP, check an example pass or see how an optional pledge can be paid in installments. No messages or payments are sent and the example pass cannot admit anyone." },
  circle: { id: "circle", title: "Katabi Neighbours Circle", label: "Invite-only example", image: "/clarion/circle-katabi.webp", story: "Circles are private. Try requesting approval for a fictional Circle without opening a member list, ledger or balance." },
};
export function getWebPracticeExample(section: WebSection, slug: string): Sample | null {
  if (section === "projects" && slug === "books") return examples.books;
  if (section === "celebrations" && (slug === "birthday" || slug === "wedding")) return examples[slug];
  if (section === "circles" && slug === "circle") return examples.circle;
  if (section === "celebrations") {
    const celeb = findCelebrationPracticeFixture(slug);
    if (celeb) {
      return {
        id: celeb.id,
        title: celeb.title,
        image: celeb.image,
        label: celeb.visibility === "private" ? "Invite-only example" : "Practice Example",
        story: celeb.invitation,
        area: celeb.visibility === "private" ? "Revealed after invite verification" : celeb.venue,
        update: celeb.update,
      };
    }
  }
  const listing = DEMO_LISTINGS.find(item => item.section === section && item.id === slug);
  if (listing) {
    return { id: listing.id, title: listing.title, image: listing.image, label: listing.tag, story: listing.story ?? listing.summary, area: listing.area, update: listing.update, listing };
  }
  const cat = findClarionPracticeExample(slug, section);
  if (cat) {
    return { id: cat.id, title: cat.liveTitle, image: cat.image, label: cat.visibilityBadge, story: cat.liveSummary, area: cat.area };
  }
  return null;
}
