import { providerHosted } from "@peebee/shared/provider-path";
import { RedirectToHubAccount } from "@peebee/shared/provider-zone-shell";
import BusinessSettings from "../business/page";

export default function AccountPage() {
  return providerHosted ? <RedirectToHubAccount /> : <BusinessSettings />;
}
