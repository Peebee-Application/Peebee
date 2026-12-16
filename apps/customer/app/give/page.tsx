import { ClarionLiveHome } from "../../components/clarion/ClarionHome";

export const metadata = { title: "Give | Peebee" };

// Keep the original fundraising directory and /give/[slug] separate from the
// UI-only examples on /clarion in Practice.
export default function GivePage() {
  return <ClarionLiveHome />;
}
