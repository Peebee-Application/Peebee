import { DEFAULT_WHOLESALE_SETTINGS, type WholesaleSettingsDto } from "@peebee/shared";
import { getSetting, setSetting } from "../lib/settings.js";

const nonNegNum = (value: string | null, fallback: number, max?: number) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return max != null ? Math.min(max, n) : n;
};

const posInt = (value: string | null, fallback: number, max?: number) => {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return max != null ? Math.min(max, n) : n;
};

export async function getWholesaleSettings(): Promise<WholesaleSettingsDto> {
  const [
    enabled,
    featuredOnBuy,
    buyNavPriority,
    acceptableVariancePct,
    relayDwellHours,
    certRenewalAlertDays,
    defaultCommissionPct,
    rescuePushEnabled,
    rescuePushRadiusKm,
    poolingEnabled,
    poolWindowHours,
    ussdVoicePostingEnabled,
    intercityBusRelayEnabled,
    relayPerLegSettlementEnabled,
    busDefaultDwellHours,
  ] = await Promise.all([
    getSetting("wholesale_enabled"),
    getSetting("wholesale_featured_on_buy"),
    getSetting("wholesale_buy_nav_priority"),
    getSetting("wholesale_acceptable_variance_pct"),
    getSetting("wholesale_relay_dwell_hours"),
    getSetting("wholesale_cert_renewal_alert_days"),
    getSetting("wholesale_default_commission_pct"),
    getSetting("wholesale_rescue_push_enabled"),
    getSetting("wholesale_rescue_push_radius_km"),
    getSetting("wholesale_pooling_enabled"),
    getSetting("wholesale_pool_window_hours"),
    getSetting("wholesale_ussd_voice_posting_enabled"),
    getSetting("wholesale_intercity_bus_relay_enabled"),
    getSetting("wholesale_relay_per_leg_settlement_enabled"),
    getSetting("wholesale_bus_default_dwell_hours"),
  ]);

  return {
    enabled: enabled === "1",
    featuredOnBuy: featuredOnBuy === "1",
    buyNavPriority: posInt(buyNavPriority, DEFAULT_WHOLESALE_SETTINGS.buyNavPriority, 99),
    acceptableVariancePct: nonNegNum(acceptableVariancePct, DEFAULT_WHOLESALE_SETTINGS.acceptableVariancePct, 25),
    relayDwellHours: nonNegNum(relayDwellHours, DEFAULT_WHOLESALE_SETTINGS.relayDwellHours, 48),
    certRenewalAlertDays: posInt(certRenewalAlertDays, DEFAULT_WHOLESALE_SETTINGS.certRenewalAlertDays, 365),
    defaultCommissionPct: nonNegNum(defaultCommissionPct, DEFAULT_WHOLESALE_SETTINGS.defaultCommissionPct, 30),
    rescuePushEnabled: rescuePushEnabled === "1",
    rescuePushRadiusKm: posInt(rescuePushRadiusKm, DEFAULT_WHOLESALE_SETTINGS.rescuePushRadiusKm, 100),
    poolingEnabled: poolingEnabled === "1",
    poolWindowHours: posInt(poolWindowHours, DEFAULT_WHOLESALE_SETTINGS.poolWindowHours, 168),
    ussdVoicePostingEnabled: ussdVoicePostingEnabled === "1",
    intercityBusRelayEnabled: intercityBusRelayEnabled === "1",
    relayPerLegSettlementEnabled: relayPerLegSettlementEnabled === "1",
    busDefaultDwellHours: nonNegNum(busDefaultDwellHours, DEFAULT_WHOLESALE_SETTINGS.busDefaultDwellHours, 48),
  };
}

export async function setWholesaleSettings(next: Partial<WholesaleSettingsDto>): Promise<void> {
  if (next.enabled != null) await setSetting("wholesale_enabled", next.enabled ? "1" : "0");
  if (next.featuredOnBuy != null) await setSetting("wholesale_featured_on_buy", next.featuredOnBuy ? "1" : "0");
  if (next.buyNavPriority != null) await setSetting("wholesale_buy_nav_priority", String(Math.round(next.buyNavPriority)));
  if (next.acceptableVariancePct != null) await setSetting("wholesale_acceptable_variance_pct", String(next.acceptableVariancePct));
  if (next.relayDwellHours != null) await setSetting("wholesale_relay_dwell_hours", String(next.relayDwellHours));
  if (next.certRenewalAlertDays != null) await setSetting("wholesale_cert_renewal_alert_days", String(Math.round(next.certRenewalAlertDays)));
  if (next.defaultCommissionPct != null) await setSetting("wholesale_default_commission_pct", String(next.defaultCommissionPct));
  if (next.rescuePushEnabled != null) await setSetting("wholesale_rescue_push_enabled", next.rescuePushEnabled ? "1" : "0");
  if (next.rescuePushRadiusKm != null) await setSetting("wholesale_rescue_push_radius_km", String(Math.round(next.rescuePushRadiusKm)));
  if (next.poolingEnabled != null) await setSetting("wholesale_pooling_enabled", next.poolingEnabled ? "1" : "0");
  if (next.poolWindowHours != null) await setSetting("wholesale_pool_window_hours", String(Math.round(next.poolWindowHours)));
  if (next.ussdVoicePostingEnabled != null) await setSetting("wholesale_ussd_voice_posting_enabled", next.ussdVoicePostingEnabled ? "1" : "0");
  if (next.intercityBusRelayEnabled != null) await setSetting("wholesale_intercity_bus_relay_enabled", next.intercityBusRelayEnabled ? "1" : "0");
  if (next.relayPerLegSettlementEnabled != null) await setSetting("wholesale_relay_per_leg_settlement_enabled", next.relayPerLegSettlementEnabled ? "1" : "0");
  if (next.busDefaultDwellHours != null) await setSetting("wholesale_bus_default_dwell_hours", String(next.busDefaultDwellHours));
}
