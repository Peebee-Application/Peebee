"use client";

import { PracticeVehiclePhotoCredits } from "../../../components/PracticeVehiclePhoto";

import { useRegisterNavPrimaryAction, useRegisterNavBack } from "../../../lib/nav-primary-action";
import { DatePicker } from "@peebee/shared/date-time-picker";
import type { Rental, RentalExtension, RentalInspection, RentalVehicle, SelfDriveResidenceMethod, SelfDriveRenterKycProfile } from "@peebee/shared";
import { ChevronLeft, Crown, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage } from "../../../lib/api";
import { createRentalReview, renterDocumentsReady, reviewedRentalRequest, RentalReviewError, type RentalReview } from "../../../lib/selfdrive-booking-review";
import { BookingDateTimePicker, BookingDropdown } from "../../../components/places/BookingDateTimePicker";
import type { PlaceResult } from "../../../components/PlaceFlow";
import { useRoadRoute } from "../../../lib/useRoadRoute";
import { RentalVehicleGallery } from "../../../components/RentalVehicleGallery";
import { RentalCarDetails } from "../../../components/RentalCarDetails";
import { loadSelfDriveRoute } from "../../../lib/selfdrive-route";
import { InspectionWalkaroundModal } from "../../../components/InspectionWalkaroundModal";
import { reviewedInspection, currentPin } from "../../../lib/selfdrive-inspection-review";
import { extensionEnd, matchesExtensionReview, extensionStatus, type ExtensionQuote } from "../../../lib/selfdrive-extension-review";
import { Select } from "@peebee/shared/select";

const ugx = (n: number | null) => `UGX ${Number(n ?? 0).toLocaleString("en-UG")}`;
const field = "w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold";
const when = (iso: string) => new Date(iso).toLocaleString("en-UG", { dateStyle: "medium", timeStyle: "short" });
type RentalPeriod = "hourly" | "half_day" | "full_day";
const rentalQuote = (v: RentalVehicle, period: RentalPeriod, hours: number, days: number) => period === "hourly" ? (v.hourlyPrice ?? Math.round(v.dailyPrice * 1.2 / 24)) * hours : period === "half_day" ? v.halfDayPrice ?? Math.round(v.dailyPrice * 0.6) : v.dailyPrice * days;
const defaultPickup = () => {
  const pickup = new Date(Date.now() + 30 * 60_000);
  pickup.setMinutes(Math.ceil(pickup.getMinutes() / 30) * 30, 0, 0);
  const local = new Date(pickup.getTime() - pickup.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
};
const rentalEndAt = (startsAt: string, period: RentalPeriod, hours: number, days = 1) => {
  const start = new Date(startsAt);
  return new Date(start.getTime() + (period === "hourly" ? hours : period === "half_day" ? 6 : 24 * days) * 3_600_000);
};

export default function RentPage() {
  const router = useRouter();
  const [initialPickup] = useState(defaultPickup);
  const [startsAt, setStartsAt] = useState(initialPickup);
  const [licence, setLicence] = useState("");
  const [expiry, setExpiry] = useState("");
  const [vehicles, setVehicles] = useState<RentalVehicle[] | null>(null);
  const [selectedVehicle, setSelectedVehicle] = useState<RentalVehicle | null>(null);
  const [bookingStep, setBookingStep] = useState<"details" | "payment" | null>(null);
  const [periodType, setPeriodType] = useState<"hourly" | "half_day" | "full_day">("full_day");
  const [hourCount, setHourCount] = useState(1);
  const [dayCount, setDayCount] = useState(1);
  const [maxDays, setMaxDays] = useState(1);
  const [searchPickup, setSearchPickup] = useState(initialPickup);
  const [searchPeriod, setSearchPeriod] = useState<RentalPeriod>("full_day");
  const [searchCount, setSearchCount] = useState(1);
  const [searched, setSearched] = useState({ pickup: initialPickup, period: "full_day" as RentalPeriod, hours: 1, days: 1 });
  const [searchRevision, setSearchRevision] = useState(0);
  const [searchFailed, setSearchFailed] = useState(false);
  const [fleetFilter, setFleetFilter] = useState<"all" | "vip" | "standard" | "suv" | "van">("all");
  const [mine, setMine] = useState<Rental[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [now, setNow] = useState(Date.now());
  const [route, setRoute] = useState<PlaceResult | null>(null);
  const [fuelPrice, setFuelPrice] = useState(6900);
  const [fuelUseOverrides, setFuelUseOverrides] = useState<Record<string, number | null>>({});
  const [tripDistanceOverrides, setTripDistanceOverrides] = useState<Record<string, number | null>>({});
  const [renterProfile, setRenterProfile] = useState<SelfDriveRenterKycProfile | null>(null);
  const [kycOpen, setKycOpen] = useState(false);
  const [review, setReview] = useState<(RentalReview & { licenceNumber: string; licenceExpiry: string }) | null>(null);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [nin, setNin] = useState("");
  const [residentialAddress, setResidentialAddress] = useState("");
  const [residenceMethod, setResidenceMethod] = useState<SelfDriveResidenceMethod>("rent_and_landlord_letter");
  const [nationalIdFile, setNationalIdFile] = useState<File | null>(null);
  const [permitPhoto, setPermitPhoto] = useState<File | null>(null);
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [permitClass, setPermitClass] = useState("");
  const [rentReceiptFile, setRentReceiptFile] = useState<File | null>(null);
  const [landlordLetterFile, setLandlordLetterFile] = useState<File | null>(null);
  const [residenceBillFile, setResidenceBillFile] = useState<File | null>(null);
  const [tenancyStart, setTenancyStart] = useState("");
  const [tenancyEnd, setTenancyEnd] = useState("");
  const [kycBusy, setKycBusy] = useState(false);
  const [issuedPins, setIssuedPins] = useState<Record<string, { pin: string; phase: string; expiresAt?: string; inspectionId?: string }>>({});
  const [disputeNotes, setDisputeNotes] = useState<Record<string, string>>({});
  const [extHours, setExtHours] = useState<Record<string, string>>({});
  const [extensions, setExtensions] = useState<Record<string, RentalExtension[]>>({});
  const [extensionReview, setExtensionReview] = useState<ExtensionQuote | null>(null);
  const [extensionAccepted, setExtensionAccepted] = useState(false);
  const extensionPending = useRef(false);
  const [incidentOpen, setIncidentOpen] = useState<string | null>(null);
  const [incidentType, setIncidentType] = useState<"breakdown" | "collision" | "lost_keys" | "replacement_requested">("breakdown");
  const [incidentNote, setIncidentNote] = useState("");
  const bookingKeyMap = useRef<Record<string, string>>({});
  const bookingPending = useRef(false);
  const [inspectionModal, setInspectionModal] = useState<{
    rentalId: string;
    plate?: string | null;
    vehicleName?: string | null;
    phase: "pickup" | "return";
    readOnly?: boolean;
    existing?: RentalInspection | null;
    comparison?: RentalInspection | null;
    acknowledge?: boolean;
  } | null>(null);

  const openInspection = async (r: Rental, phase: "pickup" | "return", mode: "view" | "review" | "own" = "view") => {
    setBusy(`insp_${r.id}`);
    try {
      const res = await api.getRentalInspections(r.id);
      const all = res.allInspections ?? [res.pickup, res.return].filter((i): i is RentalInspection => Boolean(i));
      const existing = mode === "own" ? [...all].reverse().find((i) => i.phase === phase && i.inspector_role === "renter") ?? null
        : mode === "review" ? reviewedInspection(all, phase, r.id)
        : phase === "pickup" ? res.pickup : res.return;
      if (mode === "review" && !existing) throw new Error("A complete inspection is not yet available for review.");
      const comparison = phase === "return" ? reviewedInspection(all, "pickup", r.id) ?? res.pickup : null;
      setInspectionModal({
        rentalId: r.id,
        plate: r.plate,
        vehicleName: r.vehicle,
        phase,
        existing,
        comparison,
        readOnly: mode !== "own",
        acknowledge: mode === "review",
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const roadRoute = useRoadRoute(route?.pickup?.lat, route?.pickup?.lng, route?.destination.lat, route?.destination.lng);
  const roundTripKm = roadRoute ? roadRoute.route.distanceMeters / 1000 * 2 : null;
  const rentalEnd = () => rentalEndAt(startsAt, periodType, hourCount, dayCount);

  const loadMine = useCallback(() => {
    api.myRentals().then((r) => {
      setMine(r.rentals);
      for (const rental of r.rentals) {
        if (rental.vehicle_id.startsWith("practice-rent-") || rental.vehicle_id.startsWith("demo-rent-")) continue;
        api.getRentalExtensions(rental.id)
          .then((result) => setExtensions((prev) => ({ ...prev, [rental.id]: result.extensions })))
          .catch(() => undefined);
      }
    }).catch(() => undefined);
  }, []);
  useEffect(() => {
    loadMine();
    const timer = window.setInterval(loadMine, 10000);
    const clock = window.setInterval(() => setNow(Date.now()), 30000);
    return () => { window.clearInterval(timer); window.clearInterval(clock); };
  }, [loadMine]);
  useEffect(() => { api.selfDriveRenterProfile().then(setRenterProfile).catch(() => setRenterProfile(null)); }, []);
  useEffect(() => { setRoute(loadSelfDriveRoute()); }, []);
  useEffect(() => {
    let current = true;
    setBusy("search");
    setSearchFailed(false);
    setVehicles(null);
    const { pickup, period, hours, days } = searched;
    api.rentalSearch(new Date(pickup).toISOString(), rentalEndAt(pickup, period, hours, days).toISOString())
      .then((res) => { if (current) setVehicles(res.vehicles.filter((vehicle) => period === "hourly" ? vehicle.hourlyEnabled !== false : period === "half_day" ? vehicle.halfDayEnabled !== false : vehicle.fullDayEnabled !== false)); })
      .catch((err) => { if (current) { setSearchFailed(true); setError(errorMessage(err)); } })
      .finally(() => { if (current) setBusy(null); });
    return () => { current = false; };
  }, [searched, searchRevision]);
  useEffect(() => {
    let active = true;
    api.getCarConfig().then((config) => { if (active && config.selfDrive?.maxDays) setMaxDays(config.selfDrive.maxDays); }).catch(() => {});
    return () => { active = false; };
  }, []);

  function clearReview() {
    setReview(null);
    setTermsAccepted(false);
    setAgeConfirmed(false);
  }

  async function continueToPayment(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    if (!selectedVehicle || busy || kycOpen || kycBusy) return;
    clearReview();
    if (!startsAt || startsAt < defaultPickup()) {
      setError("Choose a pickup time at least 30 minutes ahead.");
      return;
    }
    const end = rentalEnd();
    if (expiry && new Date(`${expiry}T23:59:59Z`).getTime() < end.getTime()) {
      setError("Your driving licence must remain valid through the rental return time.");
      return;
    }
    setBusy("availability");
    try {
      const startIso = new Date(startsAt).toISOString();
      const endIso = end.toISOString();
      const [res, profile] = await Promise.all([
        api.rentalSearch(startIso, endIso),
        api.selfDriveRenterProfile(),
      ]);
      setRenterProfile(profile);
      const refreshedSelection = res.vehicles.find((vehicle) => vehicle.id === selectedVehicle.id);
      if (!refreshedSelection) {
        setSelectedVehicle(null);
        setBookingStep(null);
        setError("That car is no longer available for the selected dates. Choose another available car.");
        return;
      }
      setSelectedVehicle(refreshedSelection);
      const currentReview = createRentalReview(refreshedSelection, {
        startsAt: startIso, endsAt: endIso, periodType,
      }, {
        termsVersion: res.termsVersion, minRenterAge: res.minRenterAge, simulation: profile.isSimulated === true,
      });
      if (!renterDocumentsReady(profile)) {
        setKycOpen(profile.status !== "pending");
        setNotice(profile.status === "pending"
          ? "Your renter documents are awaiting review. Payment becomes available after approval."
          : "Complete identity, residence and driving permit verification before payment.");
        return;
      }
      setKycOpen(false);
      setReview({ ...currentReview, licenceNumber: licence.trim(), licenceExpiry: expiry });
      setBookingStep("payment");
    } catch (err) {
      setError(err instanceof RentalReviewError ? err.message : errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function placeRental(v: RentalVehicle) {
    if (bookingPending.current || !review || review.vehicleId !== v.id || !renterDocumentsReady(renterProfile) || !termsAccepted || !ageConfirmed) return;
    bookingPending.current = true;
    setBusy(v.id);
    setError("");
    try {
      const acceptance = { licenceNumber: review.licenceNumber, licenceExpiry: review.licenceExpiry, termsAccepted, ageConfirmed };
      const intentSig = JSON.stringify(review);
      let requestIdempotencyKey = bookingKeyMap.current[intentSig];
      if (!requestIdempotencyKey) {
        requestIdempotencyKey = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `rm-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        bookingKeyMap.current[intentSig] = requestIdempotencyKey;
      }
      const created = await api.rentalRequest(reviewedRentalRequest(review, acceptance, requestIdempotencyKey));
      setNotice(created.status === "approved" ? "Demo rental approved. It will start at your selected pickup time." : created.status === "active" ? "Rental confirmed. Your rental clock is running." : "Payment held. Your rental request is with the vehicle owner for approval.");
      setVehicles((current) => current?.filter((vehicle) => vehicle.id !== v.id) ?? current);
      setSelectedVehicle(null);
      setBookingStep(null);
      clearReview();
      loadMine();
    } catch (err) {
      const code = err && typeof err === "object" && "code" in err ? err.code : undefined;
      if (typeof code === "string" && ["quote_changed", "quote_required", "quote_expired", "quote_invalid", "terms_version_changed", "period_unavailable", "not_available", "verification_required", "permit_not_verified", "verification_expired", "dob_missing"].includes(code)) {
        clearReview();
        setBookingStep("details");
        if (["verification_required", "permit_not_verified", "verification_expired", "dob_missing"].includes(code)) {
          setKycOpen(true);
          api.selfDriveRenterProfile().then(setRenterProfile).catch(() => undefined);
        }
      }
      // A network interruption may have occurred after acceptance; refresh the rentals list and keep the same request key.
      loadMine();
      setError(errorMessage(err));
    } finally {
      bookingPending.current = false;
      setBusy(null);
    }
  }

  async function acknowledgeInspection(rentalId: string, insp: RentalInspection) {
    const refreshed = await api.getRentalInspections(rentalId);
    const current = reviewedInspection(refreshed.allInspections ?? [refreshed.pickup, refreshed.return].filter((i): i is RentalInspection => Boolean(i)), insp.phase, rentalId);
    if (!current || current.id !== insp.id || current.version !== insp.version) throw new Error("Inspection changed. Close and reopen it to review the latest photos.");
    const ack = await api.acknowledgeRentalInspection(rentalId, insp.id, insp.version);
    const pin = ack.handoverPin ?? ack.returnPin;
    if (!pin) throw new Error("A confirmation PIN was not issued. Refresh the inspection before trying again.");
    setIssuedPins((prev) => ({ ...prev, [`${rentalId}:${insp.phase}`]: { pin, phase: insp.phase, expiresAt: ack.expiresAt, inspectionId: insp.id } }));
    setNotice(`Confirmed ${insp.phase} inspection. Share the PIN with the owner in person.`);
    loadMine();
  }

  async function submitDisputeNote(rentalId: string) {
    const note = (disputeNotes[rentalId] ?? "").trim();
    if (note.length < 5) return;
    setBusy(`disp_${rentalId}`);
    setError("");
    try {
      await api.submitRentalDisputeResponse(rentalId, note);
      setNotice("Your response has been added for Peebee review.");
      setDisputeNotes((prev) => ({ ...prev, [rentalId]: "" }));
      loadMine();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function reviewExtension(r: Rental) {
    const nextEnd = extensionEnd(r.ends_at, extHours[r.id] ?? "2");
    if (!nextEnd || extensionPending.current) return;
    extensionPending.current = true;
    setExtensionReview(null);
    setExtensionAccepted(false);
    setBusy(`ext_${r.id}`);
    setError("");
    try {
      const quote = await api.getRentalExtensionQuote(r.id, nextEnd);
      if (!matchesExtensionReview(quote, r, extHours[r.id] ?? "2")) throw new Error("The return time changed. Refresh the rental and review again.");
      setExtensionReview(quote);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      extensionPending.current = false;
      setBusy(null);
    }
  }

  async function requestExtension(r: Rental) {
    if (extensionPending.current || !extensionReview || !extensionAccepted || !matchesExtensionReview(extensionReview, r, extHours[r.id] ?? "2")) return;
    extensionPending.current = true;
    setBusy(`ext_${r.id}`);
    setError("");
    try {
      const res = await api.requestRentalExtension(r.id, extensionReview.requestedEndsAt, true, {
        expectedAdditionalRent: extensionReview.additionalRent,
        expectedCurrentEndsAt: extensionReview.currentEndsAt,
        termsAccepted: extensionAccepted,
        termsVersion: extensionReview.termsVersion,
      });
      setExtensions((prev) => ({ ...prev, [r.id]: [{ id: res.id, rental_id: r.id, requested_ends_at: res.requestedEndsAt, additional_rent: res.additionalRent, status: "requested", expires_at: res.expiresAt }, ...(prev[r.id] ?? []).filter((item) => item.id !== res.id)] }));
      setNotice(`Extension requested (${ugx(res.additionalRent)}). Your original return time still applies until the owner approves.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setExtensionReview(null);
      setExtensionAccepted(false);
      extensionPending.current = false;
      loadMine();
      setBusy(null);
    }
  }

  async function submitIncident(rentalId: string) {
    if (incidentNote.trim().length < 3) return;
    setBusy(`inc_${rentalId}`);
    setError("");
    try {
      await api.reportRentalIncident(rentalId, incidentType, incidentNote.trim());
      setNotice("Incident logged. Peebee and the owner have been notified.");
      setIncidentOpen(null);
      setIncidentNote("");
      loadMine();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function request(v: RentalVehicle) {
    setError("");
    setNotice("");
    setSelectedVehicle(v);
    clearReview();
    setBookingStep("details");
    setKycOpen(false);
    setStartsAt(searched.pickup);
    setPeriodType(searched.period);
    setHourCount(searched.hours);
    setDayCount(searched.days);
  }

  async function submitRenterProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!nationalIdFile || !permitPhoto || !dateOfBirth || licence.trim().length < 4 || !expiry || (residenceMethod === "rent_and_landlord_letter" && (!rentReceiptFile || !landlordLetterFile)) || (residenceMethod === "bill" && !residenceBillFile)) {
      setError("Add your National ID, residence and driving permit evidence, including your date of birth."); return;
    }
    setKycBusy(true); setError("");
    try {
      await api.submitSelfDriveRenterProfile({ nin, residentialAddress, residenceMethod, nationalId: nationalIdFile, rentReceipt: rentReceiptFile ?? undefined, landlordLetter: landlordLetterFile ?? undefined, residenceBill: residenceBillFile ?? undefined, tenancyStart: tenancyStart || undefined, tenancyEnd: tenancyEnd || undefined, permitNumber: licence.trim(), permitExpiry: expiry, permitClass: permitClass.trim() || undefined, permitPhoto, dateOfBirth });
      const updated = await api.selfDriveRenterProfile();
      setRenterProfile(updated);
      setKycOpen(false);
      setNotice(renterDocumentsReady(updated) ? "Your documents are approved. Continue to refresh availability and review your rental terms." : "Your documents were submitted privately for review. Payment will be available after approval.");
      setNationalIdFile(null); setPermitPhoto(null); setRentReceiptFile(null); setLandlordLetterFile(null); setResidenceBillFile(null); setNin("");
    } catch (err) { setError(errorMessage(err)); }
    finally { setKycBusy(false); }
  }

  async function refreshRenterProfile() {
    try {
      const updated = await api.selfDriveRenterProfile();
      setRenterProfile(updated);
      if (renterDocumentsReady(updated)) { setKycOpen(false); setNotice("Your profile is approved. Continue to refresh availability and review your rental total."); }
    } catch (err) { setError(errorMessage(err)); }
  }

  async function cancel(id: string) {
    setError("");
    try {
      await api.cancelRental(id);
      setSearchRevision((rev) => rev + 1);
      loadMine();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function finishDemo(id: string) {
    setError("");
    try { await api.finishDemoRental(id); setNotice("Car returned. Rental settlement and deposit return are complete."); loadMine(); }
    catch (err) { setError(errorMessage(err)); }
  }

  // Booking steps run from the bottom nav's right capsule: "Continue" is an
  // intermediate step (white/grey); paying is the final, gold step. The
  // details step submits the form so its built-in field validation still runs.
  const rentalTotal = review?.expectedTotal ?? 0;
  const periodOff = !!selectedVehicle && ((periodType === "hourly" && selectedVehicle.hourlyEnabled === false) || (periodType === "half_day" && selectedVehicle.halfDayEnabled === false) || (periodType === "full_day" && selectedVehicle.fullDayEnabled === false));
  // Booking steps: Back goes payment → details → available cars.
  useRegisterNavBack(!!selectedVehicle && !!bookingStep, () => {
    if (busy === "availability" || bookingPending.current) return;
    if (bookingStep === "payment") { clearReview(); setBookingStep("details"); return; }
    setSelectedVehicle(null); clearReview(); setBookingStep(null); setKycOpen(false); setError(""); setNotice("");
  });
  useRegisterNavPrimaryAction(
    selectedVehicle && bookingStep === "details"
      ? {
          tone: "step",
          label: busy === "availability" ? "Checking…" : "Continue",
          sublabel: "Verify & pay",
          disabled: busy === "availability" || periodOff || kycOpen || kycBusy,
          busy: busy === "availability",
          onClick: () => (document.getElementById("rent-details-form") as HTMLFormElement | null)?.requestSubmit(),
        }
      : selectedVehicle && bookingStep === "payment"
        ? {
            tone: "gold",
            confirmation: true,
            label: busy === selectedVehicle.id ? "Paying…" : "Pay",
            detail: ugx(rentalTotal),
            sublabel: "Wallet",
            disabled: busy === selectedVehicle.id || !review || !termsAccepted || !ageConfirmed || !renterDocumentsReady(renterProfile),
            busy: busy === selectedVehicle.id,
            onClick: () => placeRental(selectedVehicle),
          }
        : null,
  );

  return (
    <div className="space-y-4 px-5 pt-6">
      <h1 className="page-title">Selfdrive</h1>
      <PracticeVehiclePhotoCredits />
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {notice && <p className="text-sm font-medium text-green">{notice}</p>}
      {renterProfile?.isSimulated && <p className="rounded-lg bg-gold/10 px-3 py-2 text-xs text-ink-500">Verification is simulated in this mode. Do not upload real identity documents here.</p>}

      {bookingStep && selectedVehicle ? (
        <>
          <button type="button" disabled={busy === "availability" || busy === selectedVehicle.id} onClick={() => { setSelectedVehicle(null); clearReview(); setBookingStep(null); setKycOpen(false); setError(""); setNotice(""); }} className="min-h-9 rounded-full bg-[rgb(var(--surface-muted))] px-3 text-sm font-semibold text-ink">‹ Available cars</button>
          <section className="overflow-hidden rounded-[28px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] shadow-[var(--shadow-card)]">
            <RentalVehicleGallery vehicleId={selectedVehicle.id} photoIds={selectedVehicle.photos ?? []} name={selectedVehicle.name} />
            <div className="space-y-3 p-4">
              <h2 className="text-lg font-bold text-ink">{selectedVehicle.name}</h2>
              <p className="text-sm text-ink-500">{selectedVehicle.category}{selectedVehicle.seats ? ` · ${selectedVehicle.seats} seats` : ""} · {selectedVehicle.serviceClass === "comfort" ? "Comfort" : "Convenient"}</p>
              <details className="group rounded-2xl border border-[var(--border-faint)] px-3">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-ink marker:hidden [&::-webkit-details-marker]:hidden"><span>Fuel estimate & vehicle details</span><span className="text-xs text-ink-500 group-open:rotate-180">⌄</span></summary>
                <div className="pb-3"><RentalCarDetails vehicle={selectedVehicle} roundTripKm={roundTripKm} routeLabel={route ? `${route.pickup?.label ?? "Pickup"} → ${route.destination.label}` : null} fuelPrice={fuelPrice} onFuelPriceChange={setFuelPrice} fuelUsePer100Km={Object.hasOwn(fuelUseOverrides, selectedVehicle.id) ? fuelUseOverrides[selectedVehicle.id] : selectedVehicle.fuelLitresPerKm != null ? selectedVehicle.fuelLitresPerKm * 100 : null} onFuelUseChange={(value) => setFuelUseOverrides((current) => ({ ...current, [selectedVehicle.id]: value }))} tripDistanceKm={Object.hasOwn(tripDistanceOverrides, selectedVehicle.id) ? tripDistanceOverrides[selectedVehicle.id] : roundTripKm} onTripDistanceChange={(value) => setTripDistanceOverrides((current) => ({ ...current, [selectedVehicle.id]: value }))} /></div>
              </details>
            </div>
          </section>

          {bookingStep === "details" ? (
            <form id="rent-details-form" onSubmit={continueToPayment} className="home-card space-y-4">
              <div><p className="text-xs font-bold uppercase tracking-wide text-gold">Booking details</p><h2 className="mt-1 text-lg font-bold text-ink">When do you need it?</h2></div>
              <BookingDateTimePicker label="Pickup time" value={startsAt} min={defaultPickup()} onChange={setStartsAt} />
              <div className="space-y-2">
                <BookingDropdown label="Rental period" value={periodType} onChange={setPeriodType} options={[
                  { id: "hourly", label: "Hourly", disabled: selectedVehicle.hourlyEnabled === false },
                  { id: "half_day", label: "Half-day · 6 hours", disabled: selectedVehicle.halfDayEnabled === false },
                  { id: "full_day", label: "Full day · 24 hours", disabled: selectedVehicle.fullDayEnabled === false },
                ]} />
                {periodType === "hourly" && <label className="block space-y-1 text-xs font-semibold text-ink-500">Number of hours<input aria-label="Number of rental hours" type="number" min={1} max={24} value={hourCount} onChange={(e) => setHourCount(Math.min(24, Math.max(1, Math.floor(Number(e.target.value)) || 1)))} className={field} /></label>}
                {periodType === "full_day" && maxDays > 1 && <label className="block space-y-1 text-xs font-semibold text-ink-500">Number of days<input aria-label="Number of rental days" type="number" min={1} max={maxDays} value={dayCount} onChange={(e) => setDayCount(Math.min(maxDays, Math.max(1, Math.floor(Number(e.target.value)) || 1)))} className={field} /></label>}
                <p className="text-xs text-ink-500">Return by {when(rentalEnd().toISOString())}. Rental time starts when the owner hands over the car.</p>
              </div>
              <label className="block space-y-1 text-xs font-semibold text-ink-500">Driving licence number<input required minLength={4} maxLength={30} value={licence} onChange={(e) => setLicence(e.target.value)} placeholder="Enter your licence number" className={field} /></label>
              <label className="block space-y-1 text-xs font-semibold text-ink-500">Licence expiry date<DatePicker aria-label="Licence expiry date" required value={expiry} onValueChange={setExpiry} className={field} /></label>
              <div className="rounded-2xl bg-[rgb(var(--surface-muted))] p-3 text-sm">
                <div className="flex justify-between gap-3"><span className="text-ink-500">Rental</span><b className="text-ink">{ugx(rentalQuote(selectedVehicle, periodType, hourCount, dayCount))}</b></div>
                <div className="mt-1 flex justify-between gap-3"><span className="text-ink-500">Refundable deposit</span><b className="text-ink">{ugx(selectedVehicle.deposit)}</b></div>
              </div>
            </form>
          ) : review ? (
            <section className="home-card space-y-4">
              <div><p className="text-xs font-bold uppercase tracking-wide text-gold">Payment</p><h2 className="mt-1 text-lg font-bold text-ink">Review your rental</h2></div>
              <div className="space-y-2 rounded-2xl bg-[rgb(var(--surface-muted))] p-4 text-sm">
                <div className="flex justify-between gap-3"><span className="text-ink-500">Pickup</span><b className="text-right text-ink">{when(review.startsAt)}</b></div>
                <div className="flex justify-between gap-3"><span className="text-ink-500">Return</span><b className="text-right text-ink">{when(review.endsAt)}</b></div>
                <div className="flex justify-between gap-3"><span className="text-ink-500">Rental ({review.periodType.replace("_", " ")})</span><b className="text-ink">{ugx(review.rent)}</b></div>
                <div className="flex justify-between gap-3"><span className="text-ink-500">Refundable deposit</span><b className="text-ink">{ugx(review.deposit)}</b></div>
                <div className="flex justify-between gap-3"><span className="text-ink-500">Driving permit</span><b className="text-ink">••••{review.licenceNumber.slice(-2)} · expires {review.licenceExpiry}</b></div>
                <div className="border-t border-[var(--border-faint)] pt-2"><div className="flex justify-between gap-3 text-base"><b className="text-ink">Total due now</b><b className="text-ink">{ugx(review.expectedTotal)}</b></div></div>
              </div>
              <p className="text-xs text-ink-500">Payment uses your Peebee wallet. Rent and the refundable deposit are held while the vehicle owner responds. Pickup and return require inspection and custody confirmation; documented damage or overtime may affect your deposit. The car is not reserved by this price review.</p>
              <p className="text-xs font-semibold text-ink">{review.termsVersion ? `Rental terms version: ${review.termsVersion}` : "Practice rental terms (simulation)"}</p>
              <label className="flex items-start gap-2 text-sm font-medium text-ink"><input type="checkbox" checked={termsAccepted} onChange={(e) => setTermsAccepted(e.target.checked)} disabled={busy === selectedVehicle.id} /> I agree to the current rental terms and the total shown above.</label>
              <label className="flex items-start gap-2 text-sm font-medium text-ink"><input type="checkbox" checked={ageConfirmed} onChange={(e) => setAgeConfirmed(e.target.checked)} disabled={busy === selectedVehicle.id} /> I confirm I am at least {review.minRenterAge} years old.</label>
              <button type="button" disabled={busy === selectedVehicle.id} onClick={() => { clearReview(); setBookingStep("details"); }} className="min-h-10 w-full rounded-full border border-[var(--border-faint)] px-4 text-sm font-semibold text-ink">Edit booking details</button>
            </section>
          ) : null}

          {bookingStep === "details" && !renterProfile?.isSimulated && (
            <section className="home-card space-y-2">
              <h2 className="text-sm font-bold text-ink">Renter identity, residence and driving permit verification</h2>
              <p className="text-xs text-ink-500">Self-drive rentals require your 14-character NIN, a National ID scan, proof of current residence, date of birth, and a driving permit. Documents are reviewed by authorised Peebee staff and are not shared with vehicle owners.</p>
              {renterDocumentsReady(renterProfile) && <p className="text-xs font-semibold text-green">Your driving permit profile is approved. You may update documents if your information changed.</p>}
              {renterProfile?.status === "pending" && <><p className="text-xs font-semibold text-ink">Your documents are awaiting review. {renterProfile.ninMasked ?? "NIN received"}.</p><button type="button" onClick={refreshRenterProfile} className="min-h-9 rounded-full bg-gold/15 px-3 text-xs font-bold text-ink">Check review status</button></>}
              {renterProfile?.status === "rejected" && <p className="text-xs font-semibold text-ink">Please correct and resubmit: {renterProfile.reviewNotes ?? "The documents need an update."}</p>}
              {renterProfile?.status !== "pending" && <button type="button" onClick={() => setKycOpen((value) => !value)} className="min-h-9 rounded-full bg-gold px-3 text-xs font-bold text-ink-gold">{kycOpen ? "Close verification form" : renterProfile?.status === "rejected" || renterProfile?.status === "approved" ? "Update verification profile" : "Complete renter verification"}</button>}
            </section>
          )}
          {bookingStep === "details" && kycOpen && !renterProfile?.isSimulated && (
            <form onSubmit={submitRenterProfile} className="home-card space-y-3">
              <h2 className="text-sm font-bold text-ink">Identity, residence and driving permit checks</h2>
              <label className="block space-y-1 text-xs font-semibold text-ink-500">National Identification Number (NIN)<input required value={nin} onChange={(e) => setNin(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 14))} maxLength={14} minLength={14} autoComplete="off" placeholder="14-character NIN" className={field} /></label>
              <label className="block space-y-1 text-xs font-semibold text-ink-500">Current residential address<input required minLength={5} maxLength={250} value={residentialAddress} onChange={(e) => setResidentialAddress(e.target.value)} placeholder="Area, street or village, house number or landmark" className={field} /></label>
              <label className="block space-y-1 text-xs font-semibold text-ink-500">Scanned National ID (photo or PDF)<input required type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setNationalIdFile(e.target.files?.[0] ?? null)} className={field} /></label>
              <label className="block space-y-1 text-xs font-semibold text-ink-500">Date of birth<DatePicker aria-label="Date of birth" required value={dateOfBirth} onValueChange={setDateOfBirth} className={field} /></label>
              <label className="block space-y-1 text-xs font-semibold text-ink-500">Driving permit number<input required minLength={4} maxLength={30} value={licence} onChange={(e) => setLicence(e.target.value)} className={field} /></label>
              <label className="block space-y-1 text-xs font-semibold text-ink-500">Driving permit expiry<DatePicker aria-label="Driving permit expiry" required value={expiry} onValueChange={setExpiry} className={field} /></label>
              <label className="block space-y-1 text-xs font-semibold text-ink-500">Permit class (optional)<input maxLength={40} value={permitClass} onChange={(e) => setPermitClass(e.target.value)} className={field} /></label>
              <label className="block space-y-1 text-xs font-semibold text-ink-500">Driving permit photo or PDF<input required type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setPermitPhoto(e.target.files?.[0] ?? null)} className={field} /></label>
              <label className="block space-y-1 text-xs font-semibold text-ink-500">Proof of residence<Select sizing="stretch" value={residenceMethod} onValueChange={(v) => setResidenceMethod(v as SelfDriveResidenceMethod)} className={field}><option value="rent_and_landlord_letter">Recent rent receipt + landlord/landlady letter</option><option value="bill">Utility or service bill in my name</option></Select></label>
              {residenceMethod === "rent_and_landlord_letter" ? <>
                <p className="text-xs text-ink-500">The letter should confirm that you are a tenant and state the tenancy period.</p>
                <label className="block space-y-1 text-xs font-semibold text-ink-500">Recent rent payment receipt<input required type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setRentReceiptFile(e.target.files?.[0] ?? null)} className={field} /></label>
                <label className="block space-y-1 text-xs font-semibold text-ink-500">Landlord/landlady tenancy letter<input required type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setLandlordLetterFile(e.target.files?.[0] ?? null)} className={field} /></label>
                <div className="grid grid-cols-2 gap-3"><label className="space-y-1 text-xs font-semibold text-ink-500">Agreement starts<DatePicker aria-label="Agreement starts" required value={tenancyStart} onValueChange={setTenancyStart} className={field} /></label><label className="space-y-1 text-xs font-semibold text-ink-500">Agreement ends<DatePicker aria-label="Agreement ends" required value={tenancyEnd} onValueChange={setTenancyEnd} className={field} /></label></div>
              </> : <label className="block space-y-1 text-xs font-semibold text-ink-500">Bill in your name<input required type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setResidenceBillFile(e.target.files?.[0] ?? null)} className={field} /></label>}
              <p className="text-xs text-ink-500">Accepted: JPG, PNG, WebP or PDF, up to 8 MB each. Documents are submitted privately for manual review.</p>
              <button disabled={kycBusy} className="min-h-11 w-full rounded-full bg-gold px-3 text-sm font-bold text-ink-gold disabled:opacity-60">{kycBusy ? "Submitting…" : "Submit for verification"}</button>
            </form>
          )}
        </>
      ) : (
        <>
          <section className="space-y-2">
            <div>
              <h2 className="text-lg font-bold text-ink">Available cars</h2>
              <p className="text-sm text-ink-500">Choose a car first. You’ll confirm dates, licence and renter checks before payment.</p>
            </div>
            <form className="home-card space-y-2" onSubmit={(event) => {
              event.preventDefault();
              if (!searchPickup || !Number.isFinite(new Date(searchPickup).getTime()) || searchPickup < defaultPickup()) {
                setError("Choose a pickup time at least 30 minutes ahead.");
                return;
              }
              setError("");
              setSearched({ pickup: searchPickup, period: searchPeriod, hours: searchPeriod === "hourly" ? searchCount : 1, days: searchPeriod === "full_day" ? searchCount : 1 });
            }}>
              <BookingDateTimePicker label="Search pickup time" value={searchPickup} min={defaultPickup()} onChange={setSearchPickup} />
              <BookingDropdown label="Search rental period" value={searchPeriod} onChange={(period) => { setSearchPeriod(period); setSearchCount(1); }} options={[
                { id: "hourly", label: "Hourly" }, { id: "half_day", label: "Half-day · 6 hours" }, { id: "full_day", label: "Full day · 24 hours" },
              ]} />
              {(searchPeriod === "hourly" || (searchPeriod === "full_day" && maxDays > 1)) && <label className="block space-y-1 text-xs font-semibold text-ink-500">Number of {searchPeriod === "hourly" ? "hours" : "days"}<input className={field} type="number" min={1} max={searchPeriod === "hourly" ? 24 : maxDays} value={searchCount} onChange={(e) => setSearchCount(Math.max(1, Math.min(searchPeriod === "hourly" ? 24 : maxDays, Math.floor(Number(e.target.value)) || 1)))} /></label>}
              <button disabled={busy === "search"} className="min-h-11 w-full rounded-full bg-gold px-3 text-sm font-bold text-ink-gold disabled:opacity-60">Search available cars</button>
            </form>
            <p className="text-xs text-ink-500">Showing {when(new Date(searched.pickup).toISOString())} to {when(rentalEndAt(searched.pickup, searched.period, searched.hours, searched.days).toISOString())}.</p>
            {vehicles && vehicles.length > 0 && (
              <div className="filter-bar flex flex-wrap gap-1.5 pt-1">
                {[
                  { id: "all", label: `All (${vehicles.length})` },
                  { id: "vip", label: "👑 VIP Fleet (500k+)", isVip: true },
                  { id: "standard", label: "Standard (<500k)" },
                  { id: "suv", label: "SUVs & 4WD" },
                  { id: "van", label: "Vans & MPVs" },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFleetFilter(tab.id as typeof fleetFilter)}
                    className={`rounded-full px-3 py-1.5 text-xs font-bold transition-colors ${
                      fleetFilter === tab.id
                        ? tab.isVip ? "bg-gold text-ink-gold shadow-sm" : "bg-ink text-white dark:bg-white dark:text-black"
                        : "bg-ink/5 text-ink-500 hover:bg-ink/10 dark:bg-white/10 dark:text-ink-400"
                    }`}
                   data-active={fleetFilter === tab.id}>
                    {tab.label}
                  </button>
                ))}
              </div>
            )}
          </section>
          {vehicles === null && <div className="home-card text-sm text-ink-500">{searchFailed ? "Couldn’t load the cars. Use Search available cars to retry." : "Finding cars available for these times…"}</div>}
          {vehicles?.length === 0 && <div className="home-card space-y-1"><p className="font-semibold text-ink">No cars are available for these times.</p><p className="text-sm text-ink-500">Try a different pickup time or rental period.</p></div>}
          {vehicles?.filter((v) => {
            if (fleetFilter === "vip") return v.isVip || v.dailyPrice >= 500_000;
            if (fleetFilter === "standard") return !v.isVip && v.dailyPrice < 500_000;
            if (fleetFilter === "suv") return /suv|prado|cruiser|harrier|velar|g-wagon|gle|x-trail/i.test(`${v.category} ${v.name}`);
            if (fleetFilter === "van") return /van|mpv|minibus|commuter|wish|noah|alphard|safari/i.test(`${v.category} ${v.name}`);
            return true;
          }).map((v) => (
            <section key={v.id} className={`overflow-hidden rounded-[28px] border bg-[rgb(var(--surface-card))] shadow-[var(--shadow-card)] transition-all ${v.isVip || v.dailyPrice >= 500_000 ? "border-gold/50 shadow-[0_4px_20px_rgba(234,179,8,0.12)]" : "border-[var(--border-faint)]"}`}>
              <RentalVehicleGallery vehicleId={v.id} photoIds={v.photos ?? []} name={v.name} fallbackImage={v.image} />
              <div className="space-y-3 p-4">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-base font-bold text-ink">{v.name}</p>
                    {(v.isVip || v.dailyPrice >= 500_000) && (
                      <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-gold/15 px-2.5 py-0.5 text-xs font-black text-ink-gold border border-gold/40">
                        <Crown className="h-3 w-3 text-gold fill-gold" /> VIP FLEET
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                    {v.plate && (
                      <span className="inline-flex items-center rounded border border-amber-500 bg-amber-400 px-2 py-0.5 font-mono text-[11px] font-black text-black shadow-xs">
                        {v.plate}
                      </span>
                    )}
                    {v.modelNumber && (
                      <span className="rounded-md bg-ink/5 px-2 py-0.5 text-[11px] font-bold text-ink-500 dark:bg-white/10">
                        {v.modelNumber}
                      </span>
                    )}
                    {v.driverPolicy === "with_driver_only" ? (
                      <span className="rounded-md bg-amber-500/10 px-2 py-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                        Chauffeur Driven
                      </span>
                    ) : (
                      <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                        Self Drive
                      </span>
                    )}
                    <span className="text-ink-500">{v.category}{v.seats ? ` · ${v.seats} seats` : ""} · {v.serviceClass === "comfort" ? "Comfort" : "Convenient"}</span>
                  </div>
                </div>
                <div className="rounded-2xl bg-[rgb(var(--surface-muted))] p-3 space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-500">Town Run (Daily)</p>
                      <p className="text-lg font-black text-ink">{ugx(v.townDailyUgx ?? v.dailyPrice)}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-500">Upcountry (Daily)</p>
                      <p className={`text-base font-bold ${v.isVip || v.dailyPrice >= 500_000 ? "text-gold" : "text-ink"}`}>
                        {ugx(v.upcountryDailyUgx ?? Math.round(v.dailyPrice * 1.3))}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between border-t border-[var(--border-faint)] pt-2 text-xs text-ink-500">
                    <span>{v.hourlyPrice ? `${ugx(v.hourlyPrice)}/hr` : "Full-day booking"}</span>
                    <span>Refundable deposit: <b className="text-ink">{ugx(v.deposit)}</b></span>
                  </div>
                </div>
                <button type="button" onClick={() => request(v)} className="min-h-12 w-full rounded-full bg-gold px-4 font-bold text-ink-gold">Book this {v.isVip || v.dailyPrice >= 500_000 ? "VIP car" : "car"}</button>
              </div>
            </section>
          ))}
        </>
      )}

      {mine.length > 0 && <h2 className="pt-2 text-lg font-bold text-ink">My rentals</h2>}
      {mine.map((r) => (
        <section key={r.id} className="home-card space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-sm font-bold text-ink">{r.vehicle ?? r.plate} <span className="font-normal text-ink-500">· {r.status}</span></p>
              <p className="text-xs text-ink-500">{when(r.starts_at)} → {when(r.ends_at)} · owner {r.owner_name} · {r.period_type?.replace("_", " ") ?? "full day"}</p>
            </div>
            {r.deposit_status && !r.settlement_pending && (
              <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                r.deposit_status === "held"
                  ? "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                  : r.deposit_status === "released"
                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                  : "bg-red-100 text-red-800 dark:bg-red-950/40 dark:text-red-300"
              }`}>
                Deposit {r.deposit_status === "held" ? "in escrow" : r.deposit_status.replace("_", " ")}
              </span>
            )}
          </div>
          {r.handed_over_at && r.status === "active" && <p className="text-xs font-semibold text-ink">Timer: {Math.max(0, Math.floor((now - new Date(r.handed_over_at).getTime()) / 3_600_000))} hours elapsed since handover at {when(r.handed_over_at)}. Due {when(r.ends_at)}; the configured grace period applies{r.hourly_price ? `, then ${ugx(r.hourly_price)} per started hour.` : "."}</p>}
          {r.status === "active" && (r.vehicle_id.startsWith("demo-rent-") || r.vehicle_id.startsWith("practice-rent-")) && <button type="button" onClick={() => finishDemo(r.id)} className="min-h-10 w-full rounded-full bg-gold px-3 text-sm font-bold text-ink-gold">Return car and settle rental</button>}
          <p className="text-xs text-ink-500">Rent {ugx(r.rent_amount)} · deposit {ugx(r.deposit_amount)}</p>
          {r.settlement_pending && <p className="text-xs font-semibold text-ink">Settlement pending. Contact Peebee with rental reference {r.id} if it doesn’t update.</p>}
          {!r.settlement_pending && r.status === "completed" && r.refund_amount != null && <p className="text-xs font-semibold text-ink">Deposit returned: {ugx(r.refund_amount)}</p>}
          {r.status === "completed" && Number(r.overtime_amount ?? 0) > 0 && <p className="text-xs text-ink-500">Overtime fee settled: {ugx(Number(r.overtime_amount))}</p>}
          {r.status === "disputed" && (
            <div className="space-y-2 rounded-xl border border-[var(--border-faint)] p-3">
              <p className="text-xs text-ink-500">The owner reported a dispute{r.damage_claim > 0 ? ` (${ugx(r.damage_claim)} claimed)` : ""}. Peebee is reviewing it before your deposit is settled.</p>
              <p className="text-xs font-medium text-ink">{r.keys_returned_confirmed ? "Owner or Peebee recorded the physical vehicle and keys return. Settlement remains under review." : "Physical vehicle and key return is not yet confirmed."}</p>
              <button type="button" onClick={() => openInspection(r, "return", "own")} className="min-h-9 rounded-full bg-gold/15 px-3 text-xs font-bold text-ink">Add your own return evidence</button>
              {r.renter_dispute_note ? (
                <p className="text-xs font-medium text-ink">Your note: {r.renter_dispute_note}</p>
              ) : (
                <div className="flex gap-2">
                  <input value={disputeNotes[r.id] ?? ""} onChange={(e) => setDisputeNotes((p) => ({ ...p, [r.id]: e.target.value }))} placeholder="Add your response or counter-evidence" className={field} />
                  <button type="button" disabled={busy === `disp_${r.id}` || (disputeNotes[r.id] ?? "").trim().length < 5} onClick={() => submitDisputeNote(r.id)} className="min-h-9 shrink-0 rounded-full bg-gold px-3 text-xs font-bold text-ink-gold disabled:opacity-50">Send</button>
                </div>
              )}
            </div>
          )}
          {issuedPins[`${r.id}:pickup`] && r.status === "approved" && r.renter_handover_ack_at && currentPin(issuedPins[`${r.id}:pickup`], r.pickup_inspection_id, now) && (
            <p className="rounded-xl bg-gold/15 px-3 py-2 text-xs font-bold text-ink">Handover PIN: {issuedPins[`${r.id}:pickup`].pin} (share in person at pickup)</p>
          )}
          {issuedPins[`${r.id}:return`] && r.status === "active" && r.renter_return_ack_at && currentPin(issuedPins[`${r.id}:return`], r.return_inspection_id, now) && (
            <p className="rounded-xl bg-gold/15 px-3 py-2 text-xs font-bold text-ink">Return PIN: {issuedPins[`${r.id}:return`].pin} (share in person on return)</p>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            {(r.status === "approved" || r.status === "active") && (
              <button
                type="button"
                disabled={busy === `insp_${r.id}`}
                onClick={() => openInspection(r, "pickup")}
                className="min-h-9 rounded-full bg-gold/15 px-3 text-xs font-bold text-ink hover:bg-gold/25"
              >
                📸 Pickup Inspection (Photos)
              </button>
            )}
            {r.status === "approved" && <button type="button" onClick={() => openInspection(r, "pickup", "own")} className="min-h-9 rounded-full bg-gold/15 px-3 text-xs font-bold text-ink">Record your own pickup evidence</button>}
            {r.status === "approved" && r.pickup_inspection_id && (
              <button
                type="button"
                disabled={busy === `ack_${r.id}_pickup`}
                onClick={() => openInspection(r, "pickup", "review")}
                className="min-h-9 rounded-full bg-gold px-3 text-xs font-bold text-ink-gold"
              >
                Review pickup & get PIN
              </button>
            )}
            {r.status === "active" && (
              <>
                <button
                  type="button"
                  disabled={busy === `insp_${r.id}`}
                  onClick={() => openInspection(r, "return")}
                  className="min-h-9 rounded-full bg-gold/15 px-3 text-xs font-bold text-ink hover:bg-gold/25"
                >
                  📸 Return Inspection (Photos)
                </button>
                <button type="button" onClick={() => openInspection(r, "return", "own")} className="min-h-9 rounded-full bg-gold/15 px-3 text-xs font-bold text-ink">Record your own return evidence</button>
                {r.return_inspection_id && (
                  <button
                    type="button"
                    disabled={busy === `ack_${r.id}_return`}
                    onClick={() => openInspection(r, "return", "review")}
                    className="min-h-9 rounded-full bg-gold px-3 text-xs font-bold text-ink-gold"
                  >
                    Review return & get PIN
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIncidentOpen(incidentOpen === r.id ? null : r.id)}
                  className="min-h-9 rounded-full bg-red-50 px-3 text-xs font-bold text-red-700 dark:bg-red-950/40 dark:text-red-300"
                >
                  Report incident
                </button>
              </>
            )}
            {(extensions[r.id] ?? []).map((ext) => (
              <div key={ext.id} className="w-full rounded-xl border border-[var(--border-faint)] p-3 text-xs">
                <p className="font-bold text-ink">Extension to {when(ext.requested_ends_at)} · {ugx(ext.additional_rent)}</p>
                <p className="text-ink-500">{extensionStatus(ext.status, ext.expires_at, now)}</p>
              </div>
            ))}
            {r.status === "active" && (r.vehicle_id.startsWith("demo-rent-") || r.vehicle_id.startsWith("practice-rent-")) && <p className="w-full text-xs text-ink-500">Extension review is not available in this rental simulation.</p>}
            {r.status === "active" && !r.vehicle_id.startsWith("demo-rent-") && !r.vehicle_id.startsWith("practice-rent-") && (
              <div className="w-full space-y-2 pt-1">
                <div className="flex items-center gap-2">
                  <input type="number" min={1} max={72} step={1} value={extHours[r.id] ?? "2"}
                    disabled={busy === `ext_${r.id}`}
                    onChange={(e) => { setExtHours((p) => ({ ...p, [r.id]: e.target.value })); setExtensionReview(null); setExtensionAccepted(false); }}
                    aria-label="Extra hours" className="w-20 rounded-xl border border-[var(--border-faint)] px-2.5 py-1.5 text-xs" />
                  <button type="button" disabled={busy === `ext_${r.id}` || !extensionEnd(r.ends_at, extHours[r.id] ?? "2") || (extensions[r.id] ?? []).some((e) => e.status === "requested" && (!e.expires_at || Date.parse(e.expires_at) > now))}
                    onClick={() => reviewExtension(r)} className="min-h-9 rounded-full bg-gold/15 px-3 text-xs font-bold text-ink disabled:opacity-50">
                    Review extension price
                  </button>
                </div>
                {extensionReview && matchesExtensionReview(extensionReview, r, extHours[r.id] ?? "2") && (
                  <div className="space-y-2 rounded-xl border border-[var(--border-faint)] p-3 text-xs">
                    <p className="font-bold text-ink">Current return: {when(extensionReview.currentEndsAt)}</p>
                    <p className="font-bold text-ink">Requested return: {when(extensionReview.requestedEndsAt)}</p>
                    <p className="font-bold text-ink">Additional rent: {ugx(extensionReview.additionalRent)}</p>
                    <p className="text-ink-500">The price review does not reserve time. Availability is checked when requesting; the wallet is charged only on owner approval. Keep the original return time until approved.</p>
                    <label className="flex gap-2"><input type="checkbox" checked={extensionAccepted} onChange={(e) => setExtensionAccepted(e.target.checked)} /> I accept this additional rent and rental terms version {extensionReview.termsVersion}.</label>
                    <button type="button" disabled={!extensionAccepted || busy === `ext_${r.id}`} onClick={() => requestExtension(r)} className="min-h-10 w-full rounded-full bg-gold px-3 font-bold text-ink-gold disabled:opacity-50">Request reviewed extension</button>
                  </div>
                )}
              </div>
            )}
            {incidentOpen === r.id && (
              <div className="w-full space-y-2 rounded-xl border border-[var(--border-faint)] p-3">
                <Select value={incidentType} onValueChange={(v) => setIncidentType(v as typeof incidentType)} className={field}>
                  <option value="breakdown">Breakdown / Tow needed</option>
                  <option value="collision">Collision / Accident</option>
                  <option value="lost_keys">Lost keys</option>
                  <option value="replacement_requested">Request replacement car</option>
                </Select>
                <input value={incidentNote} onChange={(e) => setIncidentNote(e.target.value)} placeholder="Describe location and what happened" className={field} />
                <button type="button" disabled={busy === `inc_${r.id}` || incidentNote.trim().length < 3} onClick={() => submitIncident(r.id)} className="min-h-9 rounded-full bg-gold px-4 text-xs font-bold text-ink-gold disabled:opacity-50">Submit incident</button>
              </div>
            )}
            {(r.status === "completed" || r.status === "disputed") && (
              <button
                type="button"
                disabled={busy === `insp_${r.id}`}
                onClick={() => openInspection(r, "return")}
                className="min-h-9 rounded-full bg-gold/15 px-3 text-xs font-bold text-ink hover:bg-gold/25"
              >
                🔍 View Inspection Photos
              </button>
            )}
            {(r.status === "requested" || r.status === "approved") && (
              <button type="button" onClick={() => cancel(r.id)} className="text-sm font-bold text-gold">Cancel and get my money back</button>
            )}
          </div>
        </section>
      ))}

      {inspectionModal && (
        <InspectionWalkaroundModal
          rentalId={inspectionModal.rentalId}
          plate={inspectionModal.plate}
          vehicleName={inspectionModal.vehicleName}
          phase={inspectionModal.phase}
          readOnly={inspectionModal.readOnly}
          existingInspection={inspectionModal.existing}
          comparisonInspection={inspectionModal.comparison}
          onAcknowledge={inspectionModal.acknowledge && inspectionModal.existing ? () => acknowledgeInspection(inspectionModal.rentalId, inspectionModal.existing!) : undefined}
          onClose={() => setInspectionModal(null)}
          onSuccess={() => {
            loadMine();
          }}
        />
      )}
    </div>
  );
}
