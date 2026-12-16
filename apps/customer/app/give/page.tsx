import { ClarionLiveHome } from "../../components/clarion/ClarionHome";

export { metadata } from "../clarion/page";

// Keep the original fundraising directory and /give/[slug] separate from the
// UI-only examples on /clarion in Practice.
export default function GivePage() {
  return <ClarionLiveHome />;
}
