"use client";

import { ModuleState } from "../../../components/ModuleState";
import { Switch } from "../../../components/ui/Switch";
import { Select } from "../../../components/ui/Select";

import { useEffect, useState } from "react";
import type { TimeFeeSettings } from "@peebee/shared";
import { SettingsPageShell, SettingsSaveBar } from "../../../components/SettingsPageShell";
import { api, errorMessage } from "../../../lib/api";

export default function DeliveryPricingPage() {
  const [deliveryRatePerKm, setDeliveryRatePerKm] = useState("");
  const [minimumDeliveryFee, setMinimumDeliveryFee] = useState("");
  const [shoppingDeliveryFee, setShoppingDeliveryFee] = useState("");
  const [maxOrderValue, setMaxOrderValue] = useState("");
  const [defaultEta, setDefaultEta] = useState("");
  const [shortfallPolicy, setShortfallPolicy] = useState<"platform" | "customer_approval" | "support">("platform");
  const [noResponseAction, setNoResponseAction] = useState<"return_store" | "approved_holding" | "support">("return_store");
  const [bundleReturnFee,setBundleReturnFee] = useState("2000");
  const [bundleWaitRate,setBundleWaitRate] = useState("100");
  const [responseMinutes, setResponseMinutes] = useState("10");
  const [discountRefundPolicy, setDiscountRefundPolicy] = useState<"proportional" | "item_discount" | "support">("proportional");
  const [priceChanges, setPriceChanges] = useState<"before_funding" | "within_funded_amount">("within_funded_amount");
  const [rideRatePerKm, setRideRatePerKm] = useState("");
  const [rideMinimumFare, setRideMinimumFare] = useState("");
  const [rideForOtherEnabled, setRideForOtherEnabled] = useState(true);
  const [rideForOtherDistanceM, setRideForOtherDistanceM] = useState("");
  const [roadDistanceFactor, setRoadDistanceFactor] = useState("1.3");
  const [routingServerUrl, setRoutingServerUrl] = useState("");
  const [timeFees, setTimeFees] = useState<TimeFeeSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reviews,setReviews]=useState<Awaited<ReturnType<typeof api.listPickupReviews>>["issues"]>([]);
  const refreshReviews=()=>api.listPickupReviews().then(r=>setReviews(r.issues)).catch(err=>setError(errorMessage(err)));
  useEffect(()=>{void refreshReviews();},[]);
  async function review(id:string,action:Parameters<typeof api.reviewPickup>[1]){
    setBusy(true);
    try{await api.reviewPickup(id,action);await refreshReviews();}
    catch(err){setError(errorMessage(err));}
    finally{setBusy(false);}
  }
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    api
      .getSettings()
      .then(({ settings }) => {
        setDeliveryRatePerKm(String(settings.deliveryRatePerKm));
        setMinimumDeliveryFee(String(settings.minimumDeliveryFee));
        setShoppingDeliveryFee(String(settings.shoppingDeliveryFee));
        setMaxOrderValue(String(settings.maxOrderValue));
        setDefaultEta(String(settings.deliveryDefaultEtaMinutes));
        setShortfallPolicy(settings.bundleShortfallPolicy ?? "platform");
        setNoResponseAction(settings.bundleNoResponseAction ?? "return_store");
        setBundleReturnFee(String(settings.bundleReturnFee ?? 2000));
        setBundleWaitRate(String(settings.bundleWaitRate ?? 100));
        setResponseMinutes(String(settings.bundleResponseMinutes ?? 10));
        setDiscountRefundPolicy(settings.bundleDiscountRefundPolicy ?? "proportional");
        setPriceChanges(settings.conciergePriceChanges);
        setRideRatePerKm(String(settings.rideRatePerKm));
        setRideMinimumFare(String(settings.rideMinimumFare));
        setRideForOtherEnabled(settings.rideForOtherEnabled);
        setRideForOtherDistanceM(String(settings.rideForOtherDistanceM));
        setRoadDistanceFactor(String(settings.roadDistanceFactor ?? 1.3));
        setRoutingServerUrl(settings.routingServerUrl ?? "");
        setTimeFees(settings.timeFees);
      })
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false));
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const factor = Number(roadDistanceFactor);
    if (!roadDistanceFactor.trim() || !Number.isFinite(factor) || factor < 1 || factor > 3) {
      setSaved(false);
      setError("Road distance factor must be between 1.0 and 3.0.");
      return;
    }
    const routingUrl = routingServerUrl.trim();
    if (routingUrl && !/^https?:\/\/\S+$/i.test(routingUrl)) {
      setSaved(false);
      setError("Routing server must be empty or start with http:// or https://.");
      return;
    }
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const res = await api.adminUpdateSettings({
        deliveryRatePerKm: Number(deliveryRatePerKm),
        minimumDeliveryFee: Number(minimumDeliveryFee),
        shoppingDeliveryFee: Number(shoppingDeliveryFee),
        maxOrderValue: Number(maxOrderValue),
        deliveryDefaultEtaMinutes: Number(defaultEta),
        bundleShortfallPolicy: shortfallPolicy,
        bundleNoResponseAction: noResponseAction,
        bundleReturnFee: Number(bundleReturnFee),
        bundleWaitRate: Number(bundleWaitRate),
        bundleResponseMinutes: Number(responseMinutes),
        bundleDiscountRefundPolicy: discountRefundPolicy,
        conciergePriceChanges: priceChanges,
        rideRatePerKm: Number(rideRatePerKm),
        rideMinimumFare: Number(rideMinimumFare),
        rideForOtherEnabled,
        rideForOtherDistanceM: Number(rideForOtherDistanceM),
        roadDistanceFactor: factor,
        routingServerUrl: routingUrl,
        ...(timeFees ? { timeFees } : {}),
      });
      setDeliveryRatePerKm(String(res.settings.deliveryRatePerKm));
      setMinimumDeliveryFee(String(res.settings.minimumDeliveryFee));
      setShoppingDeliveryFee(String(res.settings.shoppingDeliveryFee));
      setMaxOrderValue(String(res.settings.maxOrderValue));
      setDefaultEta(String(res.settings.deliveryDefaultEtaMinutes));
      setShortfallPolicy(res.settings.bundleShortfallPolicy);
      setNoResponseAction(res.settings.bundleNoResponseAction);
      setBundleReturnFee(String(res.settings.bundleReturnFee));
      setBundleWaitRate(String(res.settings.bundleWaitRate));
      setResponseMinutes(String(res.settings.bundleResponseMinutes));
      setDiscountRefundPolicy(res.settings.bundleDiscountRefundPolicy);
      setPriceChanges(res.settings.conciergePriceChanges);
      setRideRatePerKm(String(res.settings.rideRatePerKm));
      setRideMinimumFare(String(res.settings.rideMinimumFare));
      setRideForOtherEnabled(res.settings.rideForOtherEnabled);
      setRideForOtherDistanceM(String(res.settings.rideForOtherDistanceM));
      setRoadDistanceFactor(String(res.settings.roadDistanceFactor ?? factor));
      setRoutingServerUrl(res.settings.routingServerUrl ?? routingUrl);
      setTimeFees(res.settings.timeFees);
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsPageShell title="Delivery pricing" loading={loading}>
      <section className="home-card mb-4 space-y-3">
        <h2 className="font-semibold text-ink">Open pickup issues · {reviews.length}</h2>
        <button type="button" onClick={()=>void refreshReviews()} className="font-bold text-gold underline">Refresh</button>
        {reviews.map(issue=><div key={issue.id} className="space-y-2 border-t border-[var(--border-faint)] py-3 text-sm">
          <p className="font-semibold">{issue.pickup_area} · {issue.order_id}</p>
          <p>{issue.detail} · {issue.no_response_action??"Customer decision"}</p>
          {["support","approved_holding"].includes(issue.no_response_action??"") && <button disabled={busy} onClick={()=>void review(issue.id,"return_store")} className="block text-gold underline">Direct rider back to original stores</button>}
          {issue.kind==="delay" && shortfallPolicy==="support" && !issue.funding_approved_by && <button disabled={busy} onClick={()=>void review(issue.id,"platform")} className="block text-gold underline">Allow Peebee to cover a separate trip</button>}
          {discountRefundPolicy==="support" && !issue.refund_review && <><button disabled={busy} onClick={()=>void review(issue.id,"proportional")} className="block text-gold underline">Approve proportional refund calculation</button>
          <button disabled={busy} onClick={()=>void review(issue.id,"item_discount")} className="block text-gold underline">Approve item discount calculation</button></>}
          {issue.funding_approved_by && <p>Peebee funding approved</p>}
          {issue.refund_review && <p>Refund reviewed · {issue.refund_review}</p>}
        </div>)}
      </section>
      <form onSubmit={onSubmit} className="space-y-5">
        <section className="home-card space-y-3">
          <h2 className="font-semibold text-ink">Combined delivery delays</h2>
          <p className="text-xs text-ink-500">Peebee pays for each confirmed store return after a timeout. Waiting pay is capped at the response window and paid after a confirmed return or a completed delivery. The original fare stays available for delivery.</p>
          <label className="block text-xs font-semibold text-ink-500">Waiting pay per minute (UGX)
            <input type="number" min={0} max={1000000} required value={bundleWaitRate} onChange={e=>setBundleWaitRate(e.target.value)} className="block w-full rounded-xl px-3 py-2.5 text-[15px]" />
          </label>
          <label className="block text-xs font-semibold text-ink-500">Collection and return pay (UGX)
            <input type="number" min={0} max={1000000} required value={bundleReturnFee} onChange={e=>setBundleReturnFee(e.target.value)} className="block w-full rounded-xl px-3 py-2.5 text-[15px]" />
          </label>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-ink-500" htmlFor="bundle-response-minutes">Customer response time (minutes)</label>
            <input id="bundle-response-minutes" type="number" min={1} max={1440} required value={responseMinutes} onChange={e => setResponseMinutes(e.target.value)} className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold" />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-ink-500" htmlFor="bundle-no-response">When the customer does not respond</label>
            <Select id="bundle-no-response" value={noResponseAction} onValueChange={value => setNoResponseAction(value as typeof noResponseAction)}>
              <option value="return_store">Arrange return to the original store</option>
              <option value="approved_holding">Arrange an approved holding location</option>
              <option value="support">Escalate to support</option>
            </Select>
            <p className="text-xs text-ink-500">The rider keeps custody until the receiving location confirms the handoff.</p>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-ink-500" htmlFor="bundle-shortfall">Separate delivery funding shortfall</label>
            <Select id="bundle-shortfall" value={shortfallPolicy} onValueChange={value => setShortfallPolicy(value as typeof shortfallPolicy)}>
              <option value="platform">Peebee covers the shortfall</option>
              <option value="customer_approval">Request customer approval</option>
              <option value="support">Escalate to support</option>
            </Select>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-ink-500" htmlFor="bundle-discount-refund">Discounted item refunds</label>
            <Select id="bundle-discount-refund" value={discountRefundPolicy} onValueChange={value => setDiscountRefundPolicy(value as typeof discountRefundPolicy)}>
              <option value="proportional">Share the store discount proportionally</option>
              <option value="item_discount">Use the item's specific discount</option>
              <option value="support">Send discounted refunds to support</option>
            </Select>
            <p className="text-xs text-ink-500">Older orders without item-level discount records require support review when using specific item discounts.</p>
          </div>
        </section>
        <section className="home-card space-y-3">
          <h2 className="font-semibold text-ink">Concierge safeguards</h2>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-ink-500" htmlFor="max-order-value">Maximum order value (UGX)</label>
            <input id="max-order-value" type="number" min={500} max={100000000} step={1} required value={maxOrderValue} onChange={e => setMaxOrderValue(e.target.value)} className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold" />
            <p className="text-xs text-ink-500">Applies to new shopping and other orders that use the platform order ceiling. Already accepted totals are preserved.</p>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-ink-500" htmlFor="delivery-default-eta">Default delivery ETA (minutes)</label>
            <input id="delivery-default-eta" type="number" min={1} max={1440} step={1} required value={defaultEta} onChange={e => setDefaultEta(e.target.value)} className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold" />
            <p className="text-xs text-ink-500">Used when the rider and order have no delivery estimate. An existing order estimate is kept.</p>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-ink-500" htmlFor="concierge-price-changes">Shopping price changes</label>
            <Select id="concierge-price-changes" value={priceChanges} onValueChange={value => setPriceChanges(value as typeof priceChanges)}>
              <option value="within_funded_amount">Allow changes within the paid budget</option>
              <option value="before_funding">Allow changes only before payment</option>
            </Select>
            <p className="text-xs text-ink-500">The customer approves changes. A paid shopping budget cannot be exceeded; unused shopping funds are returned when the order is settled. Discounted orders need a support review before their price changes.</p>
          </div>
        </section>
        <section className="home-card space-y-3">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-ink-500" htmlFor="rate">
              Rate per km (UGX)
            </label>
            <input
              id="rate"
              inputMode="numeric"
              value={deliveryRatePerKm}
              onChange={(e) => setDeliveryRatePerKm(e.target.value.replace(/[^\d]/g, ""))}
              placeholder="1000"
              className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold"
            />
            <p className="text-xs text-ink-500">
              A parcel&apos;s cost is distance (pickup → drop-off) × this rate, calculated automatically when both
              points are pinned on the map.
            </p>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-ink-500" htmlFor="road-distance-factor">
              Road distance factor
            </label>
            <input
              id="road-distance-factor"
              inputMode="decimal"
              value={roadDistanceFactor}
              onChange={(e) => setRoadDistanceFactor(e.target.value.replace(/[^\d.]/g, ""))}
              placeholder="1.3"
              className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold"
            />
            <p className="text-xs text-ink-500">
              Delivery prices follow the road. Without a routing server, each straight line is multiplied by this (about
              1.3 in town).
            </p>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-ink-500" htmlFor="routing-server-url">
              Routing server (optional)
            </label>
            <input
              id="routing-server-url"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={routingServerUrl}
              onChange={(e) => setRoutingServerUrl(e.target.value)}
              placeholder="https://router.example.com"
              className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold"
            />
            <p className="text-xs text-ink-500">
              An OSRM-compatible routing server for true road distances. Leave empty to use the road factor. Falls back
              to the factor if the server is slow or down.
            </p>
          </div>
          {timeFees && (
            <div className="space-y-4 border-t border-[var(--border-faint)] pt-4">
              <div>
                <h2 className="text-sm font-bold text-ink">Cancellation and waiting fees</h2>
                <p className="mt-1 text-xs text-ink-500">
                  Customers get a simple warning before a fee is charged. Flat fees must use UGX 500 increments, starting at UGX 500.
                </p>
              </div>
              {(["cancellation", "waiting"] as const).map((kind) => {
                const enabledKey = `${kind}Enabled` as const;
                const typeKey = `${kind}Type` as const;
                const valueKey = `${kind}Value` as const;
                return (
                  <div key={kind} className="space-y-2 rounded-xl border border-[var(--border-faint)] p-3">
                    <label className="flex items-center gap-2 text-sm font-semibold text-ink">
                      <Switch
                        checked={timeFees[enabledKey]}
                        onChange={(e) => setTimeFees({ ...timeFees, [enabledKey]: e.target.checked })}
                      />
                      {kind === "cancellation" ? "Cancellation fee" : "Waiting fee"}
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <Select aria-label={`${kind === "cancellation" ? "Cancellation" : "Waiting"} fee type`}
                        value={timeFees[typeKey]}
                        onValueChange={(value) => setTimeFees({ ...timeFees, [typeKey]: value as "flat" | "percent" })}
                        className="rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-sm"
                      >
                        <option value="flat">Flat UGX</option>
                        <option value="percent">Fare percentage</option>
                      </Select>
                      <input
                        inputMode="decimal"
                        value={timeFees[valueKey]}
                        onChange={(e) => setTimeFees({ ...timeFees, [valueKey]: Number(e.target.value.replace(/[^\d.]/g, "")) || 0 })}
                        className="rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-sm"
                        aria-label={`${kind} fee value`}
                      />
                    </div>
                  </div>
                );
              })}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-ink-500" htmlFor="free-waiting-minutes">Free waiting time (minutes)</label>
                <input
                  id="free-waiting-minutes"
                  inputMode="numeric"
                  value={timeFees.freeWaitingMinutes}
                  onChange={(e) => setTimeFees({ ...timeFees, freeWaitingMinutes: Number(e.target.value.replace(/[^\d]/g, "")) || 1 })}
                  className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold"
                />
                <p className="text-xs text-ink-500">Default: 5 free minutes, then one waiting fee.</p>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-ink-500" htmlFor="waiting-warning-minutes">Waiting fee warning before limit (minutes)</label>
                <input
                  id="waiting-warning-minutes"
                  inputMode="numeric"
                  value={timeFees.waitingWarningMinutes}
                  onChange={(e) => setTimeFees({ ...timeFees, waitingWarningMinutes: Number(e.target.value.replace(/[^\d]/g, "")) || 0 })}
                  className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold"
                />
                <p className="text-xs text-ink-500">Default: warn 2 minutes before the free waiting time ends. Set 0 to warn only when the fee starts.</p>
              </div>
            </div>
          )}
          <div className="space-y-1">
            <label className="text-xs font-semibold text-ink-500" htmlFor="minimum-delivery-fee">
              Minimum delivery fee (UGX)
            </label>
            <input
              id="minimum-delivery-fee"
              inputMode="numeric"
              value={minimumDeliveryFee}
              onChange={(e) => setMinimumDeliveryFee(e.target.value.replace(/[^\d]/g, ""))}
              placeholder="2000"
              className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold"
            />
            <p className="text-xs text-ink-500">
              A floor on the distance-priced fee above — a rider still has to go collect and deliver the item even
              on a very short ride, so this is never allowed to round down toward free.
            </p>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-ink-500" htmlFor="shopping-fee">
              Shopping delivery fee (UGX)
            </label>
            <input
              id="shopping-fee"
              inputMode="numeric"
              value={shoppingDeliveryFee}
              onChange={(e) => setShoppingDeliveryFee(e.target.value.replace(/[^\d]/g, ""))}
              placeholder="3000"
              className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold"
            />
            <p className="text-xs text-ink-500">
              A shopping order has no pickup point to price by distance the way a parcel does — this flat fee is
              added to the items cost instead.
            </p>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-ink-500" htmlFor="ride-rate">
              Ride rate per km (UGX)
            </label>
            <input
              id="ride-rate"
              inputMode="numeric"
              value={rideRatePerKm}
              onChange={(e) => setRideRatePerKm(e.target.value.replace(/[^\d]/g, ""))}
              placeholder="1500"
              className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold"
            />
            <p className="text-xs text-ink-500">
              A passenger ride (&quot;call a rider to pick you up and take you somewhere&quot;) is priced the same
              way as a parcel — distance × rate — but carrying a person is its own fare, tracked separately.
            </p>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-ink-500" htmlFor="ride-minimum-fare">
              Minimum ride fare (UGX)
            </label>
            <input
              id="ride-minimum-fare"
              inputMode="numeric"
              value={rideMinimumFare}
              onChange={(e) => setRideMinimumFare(e.target.value.replace(/[^\d]/g, ""))}
              placeholder="2500"
              className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold"
            />
          </div>
        </section>
        <section className="home-card space-y-3">
          <label className="flex items-center gap-2 text-sm font-bold text-ink">
            <ModuleState on={rideForOtherEnabled} />
            Let customers book a ride for someone else
          </label>
          <p className="text-xs text-ink-500">
            The customer pays and stays in charge; the passenger gets a private trip link and the driver sees their name
            and number. Needs migration 0071_ride_for_someone.sql applied.
          </p>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-ink-500" htmlFor="ride-for-other-distance">
              Ask &quot;is this ride for someone else?&quot; when the pickup is further than (metres) from the customer
            </label>
            <input
              id="ride-for-other-distance"
              inputMode="numeric"
              value={rideForOtherDistanceM}
              onChange={(e) => setRideForOtherDistanceM(e.target.value.replace(/[^\d]/g, ""))}
              placeholder="500"
              className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold"
            />
          </div>
        </section>
        <SettingsSaveBar busy={busy} error={error} saved={saved} />
      </form>
    </SettingsPageShell>
  );
}
