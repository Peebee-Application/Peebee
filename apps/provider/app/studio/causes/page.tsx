import { redirect } from "next/navigation";

/** Studio Causes was removed: all causes run through Clarion (customer app). */
export default function StudioCausesRedirect() {
  redirect("/studio");
}
