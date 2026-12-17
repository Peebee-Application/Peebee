import { redirect } from "next/navigation";

/** Studio Causes was removed: all causes run through Clarion. Old links land on Clarion. */
export default function StudioCausesRedirect() {
  redirect("/clarion");
}
