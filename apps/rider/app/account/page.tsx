"use client";

import { providerHosted } from "@peebee/shared/provider-path";
import { RedirectToHubAccount } from "@peebee/shared/provider-zone-shell";
import { usePathname } from "next/navigation";
import StandaloneAccount from "./StandaloneAccount";

/** Account lives only on the Provider hub. Inside Provider, /business is the Rider business settings (the old Account
 *  screen's rider profile, vehicle, stage, payout, documents and subscription), and /account sends people to the hub. */
export default function AccountPage() {
  const pathname = usePathname();
  if (providerHosted) return pathname === "/business" ? <StandaloneAccount /> : <RedirectToHubAccount />;
  return <StandaloneAccount />;
}
