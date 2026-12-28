"use client";

import { Fold } from "../../../components/Fold";
import { ModuleState } from "../../../components/ModuleState";
import { Switch } from "../../../components/ui/Switch";
import { Select } from "../../../components/ui/Select";

import type { CarSettings } from "@peebee/shared";
import Link from "next/link";
import { useEffect, useState } from "react";
import { SettingsPageShell, SettingsSaveBar } from "../../../components/SettingsPageShell";
import { api, errorMessage } from "../../../lib/api";

const digits = (v: string) => v.replace(/[^\d]/g, "");

export default function CarSettingsPage() {
  const [enabled, setEnabled] = useState(false);
  const [onDemand, setOnDemand] = useState(false);
  const [vipLiveBooking, setVipLiveBooking] = useState(false);
  const [vipLiveAdjustments, setVipLiveAdjustments] = useState(false);
  const [vipQuoteMinutes, setVipQuoteMinutes] = useState("10");
  const [vipTurnaround, setVipTurnaround] = useState("30");
  const [vipMaxHire, setVipMaxHire] = useState("24");
  const [mode, setMode] = useState<"customer_selects" | "first_to_claim">("customer_selects");
  const [owner, setOwner] = useState("60");
  const [driver, setDriver] = useState("30");
  const [platform, setPlatform] = useState("10");
  const [maxKm, setMaxKm] = useState("10");
  const [emergencyNumber, setEmergencyNumber] = useState("999");
  const [followCustomer, setFollowCustomer] = useState(true);
  const [sandboxDemo, setSandboxDemo] = useState(true);
  const [sandboxStep, setSandboxStep] = useState("12");
  const [ratePerKm, setRatePerKm] = useState("2000");
  const [minimumFare, setMinimumFare] = useState("8000");
  const [comfortPremium, setComfortPremium] = useState("30");
  const [xlPremium, setXlPremium] = useState("50");
  const [xlMinSeats, setXlMinSeats] = useState("6");
  const [schedEnabled, setSchedEnabled] = useState(false);
  const [schedMax, setSchedMax] = useState("");
  const [schedLead, setSchedLead] = useState("30");
  const [schedOpen, setSchedOpen] = useState("60");
  const [schedWatch, setSchedWatch] = useState("30");
  const [schedNoSignal, setSchedNoSignal] = useState("10");
  const [schedSpeed, setSchedSpeed] = useState("25");
  const [cpEnabled, setCpEnabled] = useState(false);
  const [cpSeats, setCpSeats] = useState("4");
  const [cpRepeat, setCpRepeat] = useState("0");
  const [cpCutoff, setCpCutoff] = useState("15");
  const [cpPay, setCpPay] = useState("15");
  const [cpRadius, setCpRadius] = useState("10");
  const [cpBoardingLead, setCpBoardingLead] = useState("60");
  const [cpDepartEarly, setCpDepartEarly] = useState("60");
  const [cpNoShowGrace, setCpNoShowGrace] = useState("10");
  const [sdEnabled, setSdEnabled] = useState(false);
  const [sdPercent, setSdPercent] = useState("");
  const [sdDays, setSdDays] = useState("30");
  const [sdDeposit, setSdDeposit] = useState("0");
  const [sdApprove, setSdApprove] = useState("12");
  const [sdGrace, setSdGrace] = useState("3");
  const [sdMinAge, setSdMinAge] = useState("23");
  const [sdEarlyMin, setSdEarlyMin] = useState("120");
  const [sdLateMin, setSdLateMin] = useState("240");
  const [sdTwoParty, setSdTwoParty] = useState(true);
  const [dealsOn, setDealsOn] = useState(false);
  const [dealShare, setDealShare] = useState(true);
  const [dealRent, setDealRent] = useState(true);
  const [dealMin, setDealMin] = useState("40");
  const [dealMax, setDealMax] = useState("80");
  const [dealRentMax, setDealRentMax] = useState("0");
  const [kycOwner, setKycOwner] = useState(true);
  const [kycDriverId, setKycDriverId] = useState(true);
  const [kycLicence, setKycLicence] = useState(true);
  const [kycVehicleIns, setKycVehicleIns] = useState(false);
  const [photoMax, setPhotoMax] = useState("8");
  const [photoMin, setPhotoMin] = useState("0");
  const [withdrawals, setWithdrawals] = useState(false);
  const [withdrawMin, setWithdrawMin] = useState("0");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  function load(c: CarSettings) {
    setEnabled(c.enabled);
    setOnDemand(c.onDemandEnabled);
    setVipLiveBooking(c.vipLiveBookingEnabled === true);
    setVipLiveAdjustments(c.vipLiveAdjustmentsEnabled === true);
    setVipQuoteMinutes(String(c.vipQuoteMinutes ?? 10));
    setVipTurnaround(String(c.vipTurnaroundMinutes ?? 30));
    setVipMaxHire(String(c.vipMaxHireHours ?? 24));
    setMode(c.matchingMode);
    setOwner(String(c.shares.owner));
    setDriver(String(c.shares.driver));
    setPlatform(String(c.shares.platform));
    setMaxKm(String(c.maxPickupKm));
    setEmergencyNumber(c.emergencyNumber ?? "999");
    setFollowCustomer(c.followCustomerChoice ?? true);
    setSandboxDemo(c.sandboxDemo ?? true);
    setSandboxStep(String(c.sandboxDemoStepSeconds ?? 12));
    setRatePerKm(String(c.servicePricing?.ratePerKm ?? 2000));
    setMinimumFare(String(c.servicePricing?.minimumFare ?? 8000));
    setComfortPremium(String(c.servicePricing?.comfortPremiumPercent ?? 30));
    setXlPremium(String(c.servicePricing?.xlPremiumPercent ?? 50));
    setXlMinSeats(String(c.servicePricing?.xlMinSeats ?? 6));
    setSchedEnabled(c.scheduled.enabled);
    setSchedMax(c.scheduled.maxAdvanceHours ? String(c.scheduled.maxAdvanceHours) : "");
    setSchedLead(String(c.scheduled.minLeadMinutes));
    setSchedOpen(String(c.scheduled.openMinutes));
    setSchedWatch(String(c.scheduled.watchMinutes));
    setSchedNoSignal(String(c.scheduled.noSignalMinutes));
    setSchedSpeed(String(c.scheduled.avgSpeedKmh));
    setCpEnabled(c.carpool.enabled);
    setCpSeats(String(c.carpool.maxSeatsPerBooking));
    setCpRepeat(String(c.carpool.maxRepeatWeeks));
    setCpCutoff(String(c.carpool.cutoffMinutes));
    setCpPay(String(c.carpool.payWithinMinutes));
    setCpRadius(String(c.carpool.matchRadiusKm));
    setCpBoardingLead(String(c.carpool.boardingLeadMinutes ?? 60));
    setCpDepartEarly(String(c.carpool.departureEarlyMinutes ?? 60));
    setCpNoShowGrace(String(c.carpool.noShowGraceMinutes ?? 10));
    setSdEnabled(c.selfDrive.enabled);
    setSdPercent(c.selfDrive.platformPercent == null ? "" : String(c.selfDrive.platformPercent));
    setSdDays(String(c.selfDrive.maxDays));
    setSdDeposit(String(c.selfDrive.minDeposit));
    setSdApprove(String(c.selfDrive.approveWithinHours));
    setSdGrace(String(c.selfDrive.overtimeGraceHours));
    setSdMinAge(String(c.selfDrive.minRenterAge ?? 23));
    setSdEarlyMin(String(c.selfDrive.handoverEarlyMinutes ?? 120));
    setSdLateMin(String(c.selfDrive.handoverLateMinutes ?? 240));
    setSdTwoParty(c.selfDrive.twoPartyHandoverRequired ?? true);
    setDealsOn(c.deals.enabled);
    setDealShare(c.deals.shareEnabled);
    setDealRent(c.deals.rentEnabled);
    setDealMin(String(c.deals.minOwnerSharePercent));
    setDealMax(String(c.deals.maxOwnerSharePercent));
    setDealRentMax(String(c.deals.maxRentPerDay));
    setKycOwner(c.kyc.ownerIdRequired);
    setKycDriverId(c.kyc.driverIdRequired);
    setKycLicence(c.kyc.driverLicenceRequired);
    setKycVehicleIns(Boolean(c.kyc.vehicleInsuranceRequired));
    setPhotoMax(String(c.vehiclePhotos.max));
    setPhotoMin(String(c.vehiclePhotos.minRequired));
    setWithdrawals(c.withdrawalsEnabled);
    setWithdrawMin(String(c.withdrawalMinAmount));
  }

  useEffect(() => {
    api
      .getSettings()
      .then(({ settings }) => load(settings.car))
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false));
  }, []);

  const total = (Number(owner) || 0) + (Number(driver) || 0) + (Number(platform) || 0);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    if (total !== 100) {
      setError(`Owner, driver and platform shares must total 100% (now ${total}%).`);
      return;
    }
    setBusy(true);
    try {
      const res = await api.adminUpdateSettings({
        car: {
          enabled,
          onDemandEnabled: onDemand,
          vipLiveBookingEnabled: vipLiveBooking,
          vipLiveAdjustmentsEnabled: vipLiveAdjustments,
          vipQuoteMinutes: Number(vipQuoteMinutes),
          vipTurnaroundMinutes: Number(vipTurnaround),
          vipMaxHireHours: Number(vipMaxHire),
          matchingMode: mode,
          followCustomerChoice: followCustomer,
          shares: { owner: Number(owner), driver: Number(driver), platform: Number(platform) },
          maxPickupKm: Math.min(200, Math.max(1, Number(maxKm) || 10)),
          emergencyNumber: /^[0-9+*#]{2,15}$/.test(emergencyNumber.trim()) ? emergencyNumber.trim() : "999",
          sandboxDemo,
          sandboxDemoStepSeconds: Math.min(600, Math.max(3, Number(sandboxStep) || 12)),
          servicePricing: { ratePerKm: Number(ratePerKm), minimumFare: Number(minimumFare), comfortPremiumPercent: Number(comfortPremium), xlPremiumPercent: Number(xlPremium), xlMinSeats: Number(xlMinSeats) },
          scheduled: {
            enabled: schedEnabled,
            maxAdvanceHours: Number(schedMax) > 0 ? Number(schedMax) : null,
            minLeadMinutes: Number(schedLead) || 0,
            openMinutes: Math.max(5, Number(schedOpen) || 60),
            watchMinutes: Math.max(5, Number(schedWatch) || 30),
            noSignalMinutes: Math.max(1, Number(schedNoSignal) || 10),
            avgSpeedKmh: Math.max(5, Number(schedSpeed) || 25),
          },
          carpool: {
            enabled: cpEnabled,
            maxSeatsPerBooking: Math.max(1, Number(cpSeats) || 4),
            maxRepeatWeeks: Math.max(0, Number(cpRepeat) || 0),
            cutoffMinutes: Math.max(0, Number(cpCutoff) || 0),
            payWithinMinutes: Math.max(5, Number(cpPay) || 15),
            matchRadiusKm: Math.max(1, Number(cpRadius) || 10),
            boardingLeadMinutes: Math.min(360, Math.max(10, Number(cpBoardingLead) || 60)),
            departureEarlyMinutes: Math.min(360, Math.max(5, Number(cpDepartEarly) || 60)),
            noShowGraceMinutes: Math.min(120, Math.max(1, Number(cpNoShowGrace) || 10)),
          },
          selfDrive: {
            enabled: sdEnabled,
            platformPercent: sdPercent === "" ? null : Math.min(90, Number(sdPercent)),
            maxDays: Math.max(1, Number(sdDays) || 30),
            minDeposit: Math.max(0, Number(sdDeposit) || 0),
            approveWithinHours: Math.max(1, Number(sdApprove) || 12),
            overtimeGraceHours: Math.max(1, Number(sdGrace) || 3),
            minRenterAge: Math.min(40, Math.max(18, Number(sdMinAge) || 23)),
            handoverEarlyMinutes: Math.min(1440, Math.max(0, Number(sdEarlyMin) || 0)),
            handoverLateMinutes: Math.min(2880, Math.max(15, Number(sdLateMin) || 240)),
            twoPartyHandoverRequired: sdTwoParty,
          },
          deals: {
            enabled: dealsOn,
            shareEnabled: dealShare,
            rentEnabled: dealRent,
            minOwnerSharePercent: Math.min(100, Number(dealMin) || 0),
            maxOwnerSharePercent: Math.min(100, Number(dealMax) || 0),
            maxRentPerDay: Math.max(0, Number(dealRentMax) || 0),
          },
          kyc: { ownerIdRequired: kycOwner, driverIdRequired: kycDriverId, driverLicenceRequired: kycLicence, vehicleInsuranceRequired: kycVehicleIns },
          vehiclePhotos: { max: Math.min(20, Math.max(6, Number(photoMax) || 8)), minRequired: Math.max(0, Number(photoMin) || 0) },
          withdrawalsEnabled: withdrawals,
          withdrawalMinAmount: Math.max(0, Number(withdrawMin) || 0),
        },
      });
      load(res.settings.car);
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const input = "w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold";

  return (
    <SettingsPageShell title="Peebee Car" loading={loading}>
      <form onSubmit={onSubmit} className="space-y-5">
        <Fold head={<label className="flex items-center gap-2 text-sm font-bold text-ink">
            <ModuleState on={enabled} />
            Peebee Car is on
          </label>}>
          <p className="text-xs text-ink-500">
            The master switch. Off hides everything car-related. It needs the car database tables (migration 0065) to be applied first.
          </p>
          <label className="flex items-center gap-2 text-sm font-bold text-ink">
            <ModuleState on={onDemand} />
            Customers can book a car now
          </label>
          <label className="flex items-center gap-2 text-sm font-bold text-ink">
            <Switch checked={vipLiveBooking} onChange={(e) => setVipLiveBooking(e.target.checked)} />
            Accept new live VIP bookings
          </label>
          <p className="text-xs text-ink-500">Enable after live fleet, dispatch and financial reconciliation have been approved. Existing bookings remain accessible.</p>
          <label className="flex items-center gap-2 text-sm font-bold text-ink">
            <Switch checked={vipLiveAdjustments} onChange={(e) => setVipLiveAdjustments(e.target.checked)} />
            Allow live VIP extensions and early-end wallet refunds
          </label>
          <label className="block text-xs font-semibold text-ink-500" htmlFor="vip-quote-minutes">VIP quote validity in minutes</label>
          <input id="vip-quote-minutes" type="number" min={1} max={60} required value={vipQuoteMinutes} onChange={(e) => setVipQuoteMinutes(e.target.value)} className={input} />
          <label className="block text-xs font-semibold text-ink-500" htmlFor="vip-turnaround">VIP travel and turnaround buffer in minutes</label>
          <input id="vip-turnaround" type="number" min={0} max={240} required value={vipTurnaround} onChange={(e) => setVipTurnaround(e.target.value)} className={input} />
          <label className="block text-xs font-semibold text-ink-500" htmlFor="vip-max-hire">Maximum retained hire hours (0 for transfer only)</label>
          <input id="vip-max-hire" type="number" min={0} max={24} required value={vipMaxHire} onChange={(e) => setVipMaxHire(e.target.value)} className={input} />
          <div className="space-y-1 border-t border-[var(--border-faint)] pt-3">
            <label className="text-xs font-semibold text-ink-500" htmlFor="car-mode">How a driver is found (when the customer hasn&apos;t chosen)</label>
            <Select id="car-mode" value={mode} onValueChange={(value) => setMode(value as typeof mode)} className={input}>
              <option value="customer_selects">Approve: the customer approves a driver who applied (bidding possible)</option>
              <option value="first_to_claim">Auto accept: the first driver to claim it gets it</option>
            </Select>
            <p className="text-xs text-ink-500">Bids only work in &ldquo;Approve&rdquo; and when bidding is on under Rider matching.</p>
          </div>
          <div className="space-y-1">
            <label className="flex items-center gap-2 text-sm font-bold text-ink">
              <Switch checked={followCustomer} onChange={(e) => setFollowCustomer(e.target.checked)} />
              Let customers choose Auto accept or Approve
            </label>
            <p className="text-xs text-ink-500">
              On: a customer who has chosen in their account (Auto accept or Approve) gets that for car rides too. Off: every car ride follows the setting above.
              Ambulance requests use nearby vehicle matching and must be accepted by an appropriate operator. Vehicle matching is not verified clinical dispatch or guaranteed arrival.
            </p>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-ink-500" htmlFor="car-km">Furthest a driver can be from the pickup (km)</label>
            <input id="car-km" inputMode="numeric" value={maxKm} onChange={(e) => setMaxKm(digits(e.target.value))} className={input} />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-ink-500" htmlFor="car-emergency">Emergency phone number shown with Ambulance requests</label>
            <input id="car-emergency" inputMode="tel" value={emergencyNumber} onChange={(e) => setEmergencyNumber(e.target.value.replace(/[^0-9+*#]/g, "").slice(0, 15))} className={input} />
            <p className="text-xs text-ink-500">Customers are told to call this first if someone&apos;s life is in danger.</p>
          </div>
          <div className="space-y-2 border-t border-[var(--border-faint)] pt-3">
            <label className="flex items-center gap-2 text-sm font-bold text-ink">
              <Switch checked={sandboxDemo} onChange={(e) => setSandboxDemo(e.target.checked)} />
              Sandbox demo drivers
            </label>
            <p className="text-xs text-ink-500">Sandbox only. Demo cars wait near every pickup, accept the rides testers book and drive them to the end, and answer calls at once. Never used in live.</p>
            <label className="block space-y-1 text-xs font-semibold text-ink-500" htmlFor="car-demo-step">Seconds between demo driver steps
              <input id="car-demo-step" inputMode="numeric" value={sandboxStep} disabled={!sandboxDemo} onChange={(e) => setSandboxStep(digits(e.target.value).slice(0, 3))} className={input} />
            </label>
          </div>
        </Fold>

        <Fold title="Peebee Car ride prices">
          <p className="text-xs text-ink-500">Vehicle make does not change the Convenient fare. Comfort and Large use this base fare plus their premium.</p>
          <div className="grid grid-cols-2 gap-3">
            {[["Convenient UGX per km", ratePerKm, setRatePerKm], ["Minimum fare UGX", minimumFare, setMinimumFare], ["Comfort premium %", comfortPremium, setComfortPremium], ["Large car premium %", xlPremium, setXlPremium], ["XL minimum seats", xlMinSeats, setXlMinSeats]].map(([label, value, setter]) => <label key={label as string} className="space-y-1 text-xs font-semibold text-ink-500">{label as string}<input required inputMode="numeric" value={value as string} onChange={(e) => (setter as (v: string) => void)(digits(e.target.value))} className={input} /></label>)}
          </div>
        </Fold>

        <Fold title="Profit share of a finished ride">
          <div className="grid grid-cols-3 gap-3">
            {[
              ["Owner %", owner, setOwner],
              ["Driver %", driver, setDriver],
              ["Peebee %", platform, setPlatform],
            ].map(([label, value, set]) => (
              <div key={label as string} className="space-y-1">
                <label className="text-xs font-semibold text-ink-500">{label as string}</label>
                <input inputMode="numeric" value={value as string} onChange={(e) => (set as (v: string) => void)(digits(e.target.value))} className={input} />
              </div>
            ))}
          </div>
          <p className={`text-xs ${total === 100 ? "text-ink-500" : "text-red-700 dark:text-red-300"}`}>
            Total {total}% — must be exactly 100%. Applies after payment fees; a category can set its own split on the fleet page.
          </p>
        </Fold>

        <Fold head={<label className="flex items-center gap-2 text-sm font-bold text-ink">
            <ModuleState on={schedEnabled} />
            Customers can schedule a car for later
          </label>}>
          <div className="grid grid-cols-2 gap-3">
            {[
              ["How far ahead (hours) — required", schedMax, setSchedMax],
              ["Shortest notice (minutes)", schedLead, setSchedLead],
              ["Open to drivers before pickup (min)", schedOpen, setSchedOpen],
              ["Watch the driver within (min)", schedWatch, setSchedWatch],
              ["No location for (min) = no signal", schedNoSignal, setSchedNoSignal],
              ["Average speed (km/h)", schedSpeed, setSchedSpeed],
            ].map(([label, value, set]) => (
              <div key={label as string} className="space-y-1">
                <label className="text-xs font-semibold text-ink-500">{label as string}</label>
                <input inputMode="numeric" value={value as string} disabled={!schedEnabled} onChange={(e) => (set as (v: string) => void)(digits(e.target.value))} className={`${input} disabled:opacity-50`} />
              </div>
            ))}
          </div>
          <p className="text-xs text-ink-500">
            Scheduling stays off until &ldquo;how far ahead&rdquo; is set. A scheduled ride is only shown to drivers shortly before pickup (the customer pays after choosing a driver), so no driver is tied up for days. Within the watch time, the driver&apos;s distance to the pickup is checked every couple of minutes and the customer is warned once if they look late or can&apos;t be located. Needs migration 0067.
          </p>
        </Fold>

        <Fold head={<label className="flex items-center gap-2 text-sm font-bold text-ink">
            <ModuleState on={cpEnabled} />
            Carpool: drivers publish trips, passengers book seats
          </label>}>
          <div className="grid grid-cols-2 gap-3">
            {[
              ["Most seats per booking", cpSeats, setCpSeats],
              ["Repeat a trip weekly for (weeks, 0 = never)", cpRepeat, setCpRepeat],
              ["Stop booking before departure (min)", cpCutoff, setCpCutoff],
              ["Release unpaid seats after (min)", cpPay, setCpPay],
              ["Match start/end within (km)", cpRadius, setCpRadius],
              ["Open boarding before departure (min)", cpBoardingLead, setCpBoardingLead],
              ["Allow marking trip departed early (min)", cpDepartEarly, setCpDepartEarly],
              ["Wait at stop before no-show (min)", cpNoShowGrace, setCpNoShowGrace],
            ].map(([label, value, set]) => (
              <div key={label as string} className="space-y-1">
                <label className="text-xs font-semibold text-ink-500">{label as string}</label>
                <input inputMode="numeric" value={value as string} disabled={!cpEnabled} onChange={(e) => (set as (v: string) => void)(digits(e.target.value))} className={`${input} disabled:opacity-50`} />
              </div>
            ))}
          </div>
          <p className="text-xs text-ink-500">
            The seat price is set by the driver. Each booked seat is its own paid ride, split between owner, driver and Peebee like any car ride. No-show and late-cancel fees are not enabled yet. Needs migration 0068.
          </p>
        </Fold>

        <Fold head={<label className="flex items-center gap-2 text-sm font-bold text-ink">
            <ModuleState on={sdEnabled} />
            Self-drive hire: owners rent vehicles out by the day
          </label>}>
          <div className="grid grid-cols-2 gap-3">
            {[
              ["Peebee's share of the rent (%) — required", sdPercent, setSdPercent],
              ["Longest rental (days)", sdDays, setSdDays],
              ["Lowest deposit (UGX)", sdDeposit, setSdDeposit],
              ["Owner must answer within (hours)", sdApprove, setSdApprove],
              ["Late-return grace period (hours)", sdGrace, setSdGrace],
              ["Minimum renter age (years)", sdMinAge, setSdMinAge],
              ["Early handover window (min before pickup)", sdEarlyMin, setSdEarlyMin],
              ["Late pickup no-show window (min after pickup)", sdLateMin, setSdLateMin],
            ].map(([label, value, set]) => (
              <div key={label as string} className="space-y-1">
                <label className="text-xs font-semibold text-ink-500">{label as string}</label>
                <input inputMode="numeric" value={value as string} disabled={!sdEnabled} onChange={(e) => (set as (v: string) => void)(digits(e.target.value))} className={`${input} disabled:opacity-50`} />
              </div>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm text-ink">
            <Switch checked={sdTwoParty} disabled={!sdEnabled} onChange={(e) => setSdTwoParty(e.target.checked)} />
            Require two-party inspection attestation and single-use PIN at handover &amp; return
          </label>
          <p className="text-xs text-ink-500">
            Stays off until Peebee&apos;s share is set. Rent and deposit are held from the renter&apos;s wallet. After the configured grace period, started extra hours are charged at the listing&apos;s hourly rate from the held deposit. Damage claims are reviewed under Car fleet → Rentals. Needs migrations 0069 and 0083.
          </p>
        </Fold>

        <Fold head={<label className="flex items-center gap-2 text-sm font-bold text-ink">
            <ModuleState on={dealsOn} />
            Drivers can apply to owners&apos; cars
          </label>}>
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm text-ink">
              <Switch checked={dealShare} disabled={!dealsOn} onChange={(e) => setDealShare(e.target.checked)} />
              Owners can offer a share of each ride
            </label>
            <label className="flex items-center gap-2 text-sm text-ink">
              <Switch checked={dealRent} disabled={!dealsOn} onChange={(e) => setDealRent(e.target.checked)} />
              Owners can offer a fixed rent (per day or week)
            </label>
          </div>
          <div className="grid grid-cols-3 gap-3">
            {[
              ["Lowest owner share %", dealMin, setDealMin],
              ["Highest owner share %", dealMax, setDealMax],
              ["Most rent per day (0 = no limit)", dealRentMax, setDealRentMax],
            ].map(([label, value, set]) => (
              <div key={label as string} className="space-y-1">
                <label className="text-xs font-semibold text-ink-500">{label as string}</label>
                <input inputMode="numeric" value={value as string} disabled={!dealsOn} onChange={(e) => (set as (v: string) => void)(digits(e.target.value))} className={`${input} disabled:opacity-50`} />
              </div>
            ))}
          </div>
          <p className="text-xs text-ink-500">
            An owner opens a car to drivers on stated terms. A driver applies; when the owner accepts, they&apos;re connected straight away (both must already be approved). Peebee&apos;s own cut comes off every ride first; the owner&apos;s share is of what is left. With rent, the driver keeps the rest and rent is taken from their rides or paid from their wallet. Needs migration 0073.
          </p>
        </Fold>

        <Fold title="Documents needed before approval">
          {[
            ["Owners: national ID", kycOwner, setKycOwner],
            ["Drivers: national ID", kycDriverId, setKycDriverId],
            ["Drivers: driving licence", kycLicence, setKycLicence],
            ["Vehicles: verified insurance expiry", kycVehicleIns, setKycVehicleIns],
          ].map(([label, value, set]) => (
            <label key={label as string} className="flex items-center gap-2 text-sm text-ink">
              <Switch checked={value as boolean} onChange={(e) => (set as (v: boolean) => void)(e.target.checked)} />
              {label as string}
            </label>
          ))}
          <p className="text-xs text-ink-500">People upload a photo from the Peebee Car app. You can&apos;t approve an owner or driver whose required documents are missing. Needs migration 0072.</p>
        </Fold>

        <Fold title="Vehicle photos">
          <div className="grid grid-cols-2 gap-3">
            {[
              ["Most photos per vehicle (6–20)", photoMax, setPhotoMax],
              ["Photos needed before approval (0 = none)", photoMin, setPhotoMin],
            ].map(([label, value, set]) => (
              <div key={label as string} className="space-y-1">
                <label className="text-xs font-semibold text-ink-500">{label as string}</label>
                <input inputMode="numeric" value={value as string} onChange={(e) => (set as (v: string) => void)(digits(e.target.value))} className={input} />
              </div>
            ))}
          </div>
          <p className="text-xs text-ink-500">Owners add photos when they submit a vehicle. You can&apos;t approve a vehicle that has fewer photos than the number needed. Needs migration 0070.</p>
        </Fold>

        <Fold head={<label className="flex items-center gap-2 text-sm font-bold text-ink">
            <Switch checked={withdrawals} onChange={(e) => setWithdrawals(e.target.checked)} />
            Owners and drivers can cash out to mobile money
          </label>}>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-ink-500" htmlFor="car-wd-min">Smallest withdrawal (UGX, 0 = no minimum)</label>
            <input id="car-wd-min" inputMode="numeric" value={withdrawMin} disabled={!withdrawals} onChange={(e) => setWithdrawMin(digits(e.target.value))} className={`${input} disabled:opacity-50`} />
          </div>
          <p className="text-xs text-ink-500">
            People can only cash out what they earned from car rides, never money they topped up themselves. Needs the withdrawals table (migration 0066).
          </p>
        </Fold>

        <SettingsSaveBar busy={busy} error={error} saved={saved} />
      </form>
      <Link href="/settings/car/fleet" className="home-card block text-sm font-semibold text-ink">
        Car types, owners, drivers and vehicles →
      </Link>
    </SettingsPageShell>
  );
}
