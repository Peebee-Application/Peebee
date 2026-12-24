"use client";

import { Bus, CarFront, Fuel, KeyRound, LayoutGrid, Package, Route, Search, Settings, Users, WalletCards } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { providerHosted } from "@peebee/shared/provider-path";
import { Badge, PageHeader, SectionTitle } from "@peebee/shared/provider-ui";
import { ApplyCard } from "../components/ApplyCard";
import { KycCard } from "../components/KycCard";
import { CarPracticeDemo } from "../components/CarPracticeDemo";
import DashboardPage from "./dashboard/page";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth-context";
import { filterByModule, useModules } from "../lib/modules";
import { LAST_ARM_KEY } from "../lib/car-arms";
import { ownerSnapshotRefresher } from "../lib/car-availability";

type ArmStatus = { tone: "gold" | "green" | "red" | "neutral"; text: string };
type Arm = {
  id: string;
  href: string;
  title: string;
  purpose: string;
  icon: LucideIcon;
  /** Which Car mode the arm opens in, so its screen shows the right data. */
  mode?: "driver" | "owner";
  module?: string;
  status?: ArmStatus | null;
  /** A role the person hasn't applied for yet: shown quietly, leading to the application. */
  quiet?: boolean;
};

const roleStatus = (s: string): ArmStatus | null =>
  s === "pending" ? { tone: "gold", text: "Pending review" } : s === "rejected" ? { tone: "red", text: "Not approved" } : s === "suspended" ? { tone: "red", text: "Paused" } : null;

function CarLanding() {
  const { me, meReady, setMode, user } = useAuth();
  const moduleOn = useModules();
  const router = useRouter();
  const [last, setLast] = useState<string | null>(null);
  const [jobs, setJobs] = useState<number | null>(null);
  const [ownerSnapshot, setOwnerSnapshot] = useState<{ userId: string; count: number } | null>(null);
  const [dealRequests, setDealRequests] = useState<number | null>(null);
  const [rentals, setRentals] = useState<number | null>(null);
  const [taxi, setTaxi] = useState<{ status: string; line: boolean } | null | undefined>(undefined);
  const [relay, setRelay] = useState<string | null | undefined>(undefined);

  const driver = me?.driverStatus ?? "none";
  const owner = me?.ownerStatus ?? "none";
  const driverOk = driver === "approved";
  const ownerOk = owner === "approved";
  const userId = user?.id;
  const ownerRequests = ownerSnapshot && ownerSnapshot.userId === userId ? ownerSnapshot.count : null;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try { setLast(localStorage.getItem(LAST_ARM_KEY)); } catch { /* storage blocked */ }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!meReady || !me) return;
    if (driverOk && me.online) api.carDriverJobs().then((r) => setJobs(r.jobs.length)).catch(() => {});
    if (driverOk) api.dealsMy().then((r) => setDealRequests(r.requests.filter((q) => q.status === "pending").length)).catch(() => {});
    api.getTaxipressTaxiMe().then((v) => setTaxi(v.taxi ? { status: v.taxi.status, line: !!v.entry } : null)).catch(() => setTaxi(null));
    api.getRelayOperatorMe().then((r) => setRelay(r.operator?.status ?? null)).catch(() => setRelay(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meReady, driverOk, me?.online]);

  // Owner workload is independent of driver availability. Refresh on return to the app
  // and replace the whole snapshot, even when no requests remain.
  useEffect(() => {
    if (!meReady || !ownerOk || !userId) return;
    const owner = ownerSnapshotRefresher(() => api.carOwnerRides(), (count) => setOwnerSnapshot({ userId, count }));
    void owner.refresh();
    window.addEventListener("focus", owner.refresh);
    return () => {
      window.removeEventListener("focus", owner.refresh);
      owner.invalidate();
    };
  }, [meReady, ownerOk, userId]);

  useEffect(() => {
    if (!meReady || !ownerOk || !userId) return;
    let live = true;
    api.ownerRentals().then((r) => {
      if (live) setRentals(r.rentals.filter((x) => x.status === "requested").length);
    }).catch(() => {});
    return () => { live = false; };
  }, [meReady, ownerOk, userId]);

  if (!meReady) return null;

  const driverRole: ArmStatus | null = driverOk ? null : roleStatus(driver);
  const ownerRole: ArmStatus | null = ownerOk ? null : roleStatus(owner);
  const count = (n: number | null, one: string, many: string): ArmStatus | null => (n ? { tone: "gold", text: n + " " + (n === 1 ? one : many) } : null);

  const arms: Arm[] = [];
  if (driverOk) {
    arms.push({ id: "driving", href: "/dashboard", mode: "driver", title: "Driving", purpose: "Your car, today's rides and driver tools.", icon: LayoutGrid,
      status: { tone: me?.online ? "green" : "neutral", text: me?.online ? "Online" : "Offline" } });
    arms.push({ id: "jobs", href: "/jobs", mode: "driver", module: "ride.car", title: "Ride requests", purpose: "Jobs near you that you can take.", icon: Search,
      status: me?.online ? count(jobs, "request", "requests") ?? { tone: "green", text: "Online" } : { tone: "neutral", text: "Offline" } });
    arms.push({ id: "routes", href: "/routes", mode: "driver", module: "ride.car.carpool", title: "My routes", purpose: "Regular routes passengers book seats on.", icon: Route });
    arms.push({ id: "trips", href: "/trips", mode: "driver", module: "ride.car.carpool", title: "Rideshare trips", purpose: "Manage the shared trips you publish.", icon: Route });
  } else {
    arms.push({ id: "apply-driver", href: "/dashboard", mode: "driver", title: driver === "none" ? "Apply to drive" : "Driving", purpose: driver === "none" ? "Take ride requests and earn with a car." : "Your driver application.", icon: LayoutGrid, status: driverRole, quiet: driver === "none" });
  }
  if (ownerOk) {
    arms.push({ id: "owner", href: "/dashboard", mode: "owner", title: "My cars overview", purpose: "Rides on your cars, your drivers and deals.", icon: CarFront, status: count(ownerRequests, "waiting", "waiting") });
    arms.push({ id: "vehicles", href: "/vehicles", mode: "owner", module: "ride.car", title: "Vehicles", purpose: "Add cars, photos and offer them to drivers.", icon: CarFront });
    arms.push({ id: "rentals", href: "/rentals", mode: "owner", module: "ride.car.selfdrive", title: "Self-drive rentals", purpose: "Bookings for cars customers drive themselves.", icon: KeyRound, status: count(rentals, "booking request", "booking requests") });
  } else {
    arms.push({ id: "apply-owner", href: "/dashboard", mode: "owner", title: owner === "none" ? "Apply as a car owner" : "Car owner", purpose: owner === "none" ? "List your cars for drivers or self-drive." : "Your owner application.", icon: CarFront, status: ownerRole, quiet: owner === "none" });
  }
  if (driverOk || driver !== "none") {
    arms.push({ id: "find-car", href: "/find-car", mode: "driver", title: "Find a car", purpose: "Cars owners offer to drivers, and your requests.", icon: Search,
      status: driverOk ? count(dealRequests, "request pending", "requests pending") : null });
  }
  arms.push({ id: "fuel", href: "/fuel", title: "Fuel", purpose: "Fuel vouchers and partner stations.", icon: Fuel });
  arms.push({
    id: "taxipress", href: "/taxipress", module: "ride.taxipress", title: taxi === null ? "Apply for Taxipress" : "Taxipress", purpose: "Sell seats on your taxi from the stage line.", icon: Bus,
    quiet: taxi === null,
    status: taxi?.status === "approved" ? (taxi.line ? { tone: "green", text: "In the line" } : null) : taxi?.status === "pending" ? { tone: "gold", text: "Pending review" } : taxi?.status === "suspended" ? { tone: "red", text: "Suspended" } : null,
  });
  arms.push({
    id: "relay", href: "/relay", module: "deliver.relay", title: relay === null ? "Apply for parcels" : "Parcels", purpose: "Carry relay parcels between stages.", icon: Package,
    quiet: relay === null,
    status: relay === "pending" ? { tone: "gold", text: "Pending review" } : relay === "suspended" ? { tone: "red", text: "Suspended" } : null,
  });
  arms.push({ id: "earnings", href: "/wallet", title: "Earnings", purpose: "What you earned and withdrawals.", icon: WalletCards });
  if (ownerOk || driverOk) arms.push({ id: "business", href: "/business", title: "Business settings", purpose: "Self-drive listings and cars offered to drivers.", icon: Settings });

  const shown = filterByModule(arms, moduleOn);
  const open = shown.filter((a) => !a.quiet);
  const quiet = shown.filter((a) => a.quiet);

  const choose = (arm: Arm) => {
    try { localStorage.setItem(LAST_ARM_KEY, arm.id); } catch { /* storage blocked */ }
    if (arm.mode) setMode(arm.mode);
    router.push(arm.href);
  };

  const card = (arm: Arm) => {
    const Icon = arm.icon;
    const selected = last === arm.id;
    return (
      <button key={arm.id} type="button" onClick={() => choose(arm)} className={"pv-choice pc-arm" + (arm.quiet ? " pc-arm--quiet" : "") + (selected ? " is-on" : "")} aria-current={selected ? "true" : undefined}>
        <span className="pv-well"><Icon aria-hidden /></span>
        <span className="pv-row-text">
          <strong>{arm.title}</strong>
          <small>{arm.purpose}</small>
          {(arm.status || selected) && (
            <span className="pc-arm-status">
              {arm.status && <Badge tone={arm.status.tone} dot>{arm.status.text}</Badge>}
              {selected && <Badge tone="ink">Last opened</Badge>}
            </span>
          )}
        </span>
      </button>
    );
  };

  const name = [driverOk ? "driver" : null, ownerOk ? "owner" : null].filter(Boolean).join(" and ");
  return (
    <div className="pz-page pc-landing">
      <PageHeader kicker="Car" title="Where do you want to go?" />
      <p className="pc-landing-lead">{name ? "You're set up as a " + name + ". Pick a part of Car to open." : "Pick a part of Car to open, or apply to drive or list a car."}</p>
      {me && (driver === "none" && owner === "none") && <><CarPracticeDemo mode="driver" /><ApplyCard mode="driver" /><KycCard mode="driver" /></>}
      <div className="pv-cols-3 pc-arms">{open.map(card)}</div>
      {quiet.length > 0 && (
        <>
          <SectionTitle title="More you can do" />
          <div className="pv-cols-3 pc-arms">{quiet.map(card)}</div>
        </>
      )}
      <p className="pc-landing-foot"><Link href="/help" className="pv-link">Need help with Car?</Link></p>
    </div>
  );
}

/** Inside Peebee Provider, Car opens on its landing page. partner.peebee.online on its own keeps the driver/owner Home. */
export default function CarHomePage() {
  if (!providerHosted) return <DashboardPage />;
  return <CarLanding />;
}
