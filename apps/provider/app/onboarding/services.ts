import type { ProviderType } from "@peebee/shared/provider-workspaces";

type Setup = { prepare: string; review: string; href: string; action: string; secondary?: { href: string; label: string } };

export const SETUP: Record<ProviderType, Setup> = {
  merchant: { prepare: "Have your business name, contact information and store details ready.", review: "Submit your store application and check back for Peebee’s decision.", href: "/merchant/apply", action: "Open merchant application" },
  food: { prepare: "Have your kitchen or restaurant name, location and contact details ready.", review: "Register the business from the Food account page. It will show its current approval status.", href: "/food/account", action: "Register a food business" },
  rider: { prepare: "Have your identity and motorcycle documents ready for rider verification.", review: "Open your rider account, add a rider profile if prompted, and complete the verification checklist before accepting jobs.", href: "/rider/account", action: "Start rider verification" },
  car: { prepare: "Get your driver or vehicle details and verification documents ready for the role you choose.", review: "Choose Owner or Driver in the workspace’s service controls and complete that role’s application. Each role has its own approval.", href: "/car", action: "Open owner and driver setup" },
  work: { prepare: "Decide which services you offer and the areas you can serve. Have your identity documents ready.", review: "Complete the Work provider form and follow the verification steps shown there.", href: "/work/onboard", action: "Start Work registration" },
  learn: { prepare: "Have your school or teaching business name and details ready.", review: "Create your school, then set up your classes or courses in Learn.", href: "/learn/schools?new=1", action: "Create a school", secondary: { href: "/learn/pro", label: "Open Peebee Pro for instructors" } },
  gas: { prepare: "Have your station name, location and manager’s contact details ready.", review: "Ask Peebee Support to onboard a fuel station. Once your station has issued your access details, use its code and PIN to connect.", href: "/help", action: "Contact station onboarding support", secondary: { href: "/gas/login", label: "I have a station code and PIN" } },
  pharmacy: { prepare: "Have your licensed pharmacy’s business details and licence ready.", review: "Apply for a merchant store if you need one, then ask Peebee Support to review it for pharmacy access.", href: "/help", action: "Request pharmacy onboarding help", secondary: { href: "/merchant/apply", label: "Apply for a merchant store" } },
  studio: { prepare: "Choose a name and prepare a description for your channel.", review: "Open a channel in Creator Studio. Follow the verification steps there for payouts.", href: "/studio", action: "Set up a creator channel" },
};
