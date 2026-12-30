/** Structural adapters for the existing provider domains, not grants of access. */
export const PROVIDER_TYPES = [
  { key: "merchant", name: "Merchant", description: "Sell products and manage your business.", module: "buy.marketplace", origin: "https://merchant.peebee.online" },
  { key: "food", name: "Food provider", description: "Run a restaurant, kitchen or food business.", module: "buy.food", origin: "https://restaurant.peebee.online" },
  { key: "rider", name: "Boda rider", description: "Provide rides, shopping and deliveries.", module: "ride.boda", origin: "https://rider.peebee.online" },
  { key: "car", name: "Car provider", description: "Manage vehicles or work as a driver.", module: "ride.car", origin: "https://car.peebee.online" },
  { key: "work", name: "Work provider", description: "Offer cleaning, repairs, laundry and other services.", module: "hive.work", origin: "https://work.peebee.online" },
  { key: "learn", name: "Learning provider", description: "Teach, publish courses or manage a school.", module: "learn", origin: "https://learn.peebee.online" },
  { key: "gas", name: "Fuel station", description: "Manage station operations and fuel dispensing.", module: "buy.gas", origin: "https://gas.peebee.online" },
  { key: "pharmacy", name: "Pharmacy", description: "Manage prescriptions and pharmacy services.", module: "buy.pharmacy", origin: "https://pharmacy.peebee.online" },
  { key: "care", name: "Peebee Care", description: "Doctors, nurses, clinics and hospitals — appointments, queues and verified practice.", module: "care", origin: "https://partner.peebee.online/care" },
  { key: "studio", name: "Creator Studio", description: "Open a channel, publish content and manage creator earnings.", module: "channels", origin: "https://app.peebee.online/studio" },
] as const;

export type ProviderType = (typeof PROVIDER_TYPES)[number]["key"];
export type ProviderAccount = {
  type: ProviderType;
  id: string;
  name: string;
  /** Preserve the source domain's status: selection never changes approval. */
  status: string;
  membership: string;
};

export type ProviderDirectory = {
  providerEnabled: boolean;
  practiceServices?: Partial<Record<ProviderType, boolean>>;
  enabled: Record<ProviderType, boolean>;
  accounts: ProviderAccount[];
  /** Missing migrations and separate authentication are distinct from no account. */
  discovery: Record<ProviderType, "available" | "upgrade_pending" | "separate_login">;
};

export type ProviderWorkspace = {type: ProviderType; id: string; membership: string};
/** Preserve the account and membership on deep links and reloads; never substitute a revoked account. */
export function resolveProviderAccount(accounts: ProviderAccount[], service: ProviderType, saved: ProviderWorkspace | null, requestedId: string | null, requestedMembership: string | null): ProviderAccount | undefined {
  const remembered = saved?.type === service ? saved : null;
  const id = requestedId ?? remembered?.id;
  const membership = requestedMembership ?? ((!requestedId || requestedId === remembered?.id) ? remembered?.membership : null);
  return accounts.find(account => account.type === service && (!id || account.id === id) && (!membership || account.membership === membership));
}
