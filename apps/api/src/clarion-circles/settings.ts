import {
  sanitizeClarionCircleMeetingsConfig,
  type ClarionCircleMeetingMediaCredentials,
  type ClarionCircleMeetingsConfig,
  type ClarionCircleMeetingsReadiness,
} from "@peebee/shared";
import { importPKCS8, SignJWT } from "jose";
import { decryptSecret, isCredentialsEncryptionConfigured } from "../lib/crypto.js";
import { getSetting, setSetting } from "../lib/settings.js";

const CONFIG_SETTING_KEY = "clarion_circle_meetings_config" as const;
const LEARN_JITSI_PRIVATE_KEY_SETTING = "learn_jitsi_private_key_enc" as const;

export async function getClarionCircleMeetingsConfig(): Promise<ClarionCircleMeetingsConfig> {
  const raw = await getSetting(CONFIG_SETTING_KEY);
  try {
    return sanitizeClarionCircleMeetingsConfig(raw ? JSON.parse(raw) : {});
  } catch {
    return sanitizeClarionCircleMeetingsConfig({});
  }
}

export async function saveClarionCircleMeetingsConfig(
  patch: Partial<ClarionCircleMeetingsConfig>,
): Promise<{ before: ClarionCircleMeetingsConfig; after: ClarionCircleMeetingsConfig }> {
  const before = await getClarionCircleMeetingsConfig();
  const merged = {
    ...before,
    ...patch,
    reminderChannels: {
      ...before.reminderChannels,
      ...(patch.reminderChannels ?? {}),
    },
  };
  const after = sanitizeClarionCircleMeetingsConfig(merged);
  await setSetting(CONFIG_SETTING_KEY, JSON.stringify(after));
  return { before, after };
}

async function readSharedJitsiPrivateKey(): Promise<string | null> {
  const stored = (await getSetting(LEARN_JITSI_PRIVATE_KEY_SETTING)).trim();
  if (stored && isCredentialsEncryptionConfigured()) {
    try {
      return await decryptSecret(stored);
    } catch {
      /* fall through to env secret */
    }
  }
  const envKey = process.env.JITSI_JAAS_PRIVATE_KEY?.trim();
  return envKey || null;
}

export interface ResolvedCircleJaasProvider {
  domain: string;
  appId: string;
  keyId: string;
  privateKeyPem: string | null;
  roomPrefix: string;
}

export async function resolveCircleJaasProvider(
  config?: ClarionCircleMeetingsConfig,
): Promise<ResolvedCircleJaasProvider> {
  const cfg = config ?? (await getClarionCircleMeetingsConfig());
  const [learnDomain, learnAppId, learnKeyId, privateKeyPem] = await Promise.all([
    getSetting("learn_jitsi_domain"),
    getSetting("learn_jitsi_app_id"),
    getSetting("learn_jitsi_key_id"),
    readSharedJitsiPrivateKey(),
  ]);

  return {
    domain: (cfg.jitsiDomain || learnDomain || "8x8.vc").trim(),
    appId: (cfg.jitsiAppId || learnAppId || "").trim(),
    keyId: (cfg.jitsiKeyId || learnKeyId || "").trim(),
    privateKeyPem,
    roomPrefix: cfg.jitsiRoomPrefix || "peebee-circle",
  };
}

export async function getCircleMeetingsReadiness(
  config?: ClarionCircleMeetingsConfig,
): Promise<ClarionCircleMeetingsReadiness> {
  const provider = await resolveCircleJaasProvider(config);
  const hasAppId = provider.appId.length > 0;
  const hasKeyId = provider.keyId.length > 0;
  const hasPrivateKey = Boolean(provider.privateKeyPem);
  const pushReady = Boolean(process.env.VAPID_PUBLIC_KEY?.trim() && process.env.VAPID_PRIVATE_KEY?.trim());

  const missing: string[] = [];
  if (!hasAppId) missing.push("8x8 JaaS App ID (learn_jitsi_app_id or Circle override)");
  if (!hasKeyId) missing.push("8x8 JaaS Key ID (learn_jitsi_key_id or Circle override)");
  if (!hasPrivateKey) missing.push("8x8 JaaS RS256 Private Key (.pk via Admin Learn settings or JITSI_JAAS_PRIVATE_KEY secret)");
  if (!pushReady) missing.push("Web Push VAPID_PRIVATE_KEY / VAPID_PUBLIC_KEY");

  return {
    provider: "jitsi_jaas",
    domain: provider.domain,
    hasAppId,
    hasKeyId,
    hasPrivateKey,
    audioReady: hasAppId && hasKeyId && hasPrivateKey,
    pushReady,
    missing,
  };
}

function sanitizeRoomSegment(value: string, maxLen: number): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, maxLen);
}

/**
 * Signs a short-lived, unguessable, room- and role-scoped 8x8 JaaS RS256 JWT.
 * Fails closed (returns null) if live Circle meetings are disabled or signing
 * credentials are missing — never falls back to unsigned public rooms.
 */
export async function issueCircleMeetingCredentials(opts: {
  config: ClarionCircleMeetingsConfig;
  circleId: string;
  meetingId: string;
  roomSecret: string;
  userId: string;
  displayName: string;
  moderator: boolean;
  now?: Date;
}): Promise<{
  credentials: ClarionCircleMeetingMediaCredentials | null;
  unavailableReason: string | null;
}> {
  if (!opts.config.enabled) {
    return { credentials: null, unavailableReason: "feature_disabled" };
  }
  const provider = await resolveCircleJaasProvider(opts.config);
  if (!provider.appId || !provider.keyId || !provider.privateKeyPem) {
    return { credentials: null, unavailableReason: "provider_not_configured" };
  }
  if (!opts.roomSecret || opts.roomSecret.length < 16) {
    return { credentials: null, unavailableReason: "room_revoked" };
  }

  const circleSeg = sanitizeRoomSegment(opts.circleId, 16);
  const meetingSeg = sanitizeRoomSegment(opts.meetingId, 16);
  const secretSeg = sanitizeRoomSegment(opts.roomSecret, 32);
  const slug = `${provider.roomPrefix}-${circleSeg}-${meetingSeg}-${secretSeg}`;
  const roomName = `${provider.appId}/${slug}`;

  const nowMs = (opts.now ?? new Date()).getTime();
  const nowSec = Math.floor(nowMs / 1000);
  const ttlSec = Math.max(5, Math.min(60, opts.config.tokenTtlMinutes)) * 60;
  const expSec = nowSec + ttlSec;

  try {
    const cryptoKey = await importPKCS8(provider.privateKeyPem, "RS256");
    const kid = provider.keyId.includes("/") ? provider.keyId : `${provider.appId}/${provider.keyId}`;

    const jwt = await new SignJWT({
      context: {
        user: {
          id: opts.userId,
          name: opts.displayName || "Circle Member",
          moderator: opts.moderator ? "true" : "false",
          "hidden-from-recorder": "true",
        },
        features: {
          livestreaming: "false",
          recording: "false",
          transcription: "false",
          "outbound-call": "false",
        },
      },
      room: slug,
      peebee_circle_id: opts.circleId,
      peebee_meeting_id: opts.meetingId,
    })
      .setProtectedHeader({ alg: "RS256", kid, typ: "JWT" })
      .setAudience("jitsi")
      .setIssuer("chat")
      .setSubject(provider.appId)
      .setIssuedAt(nowSec)
      .setNotBefore(nowSec - 10)
      .setExpirationTime(expSec)
      .sign(cryptoKey);

    return {
      credentials: {
        provider: "jitsi_jaas",
        domain: provider.domain,
        roomName,
        jwt,
        expiresAt: new Date(expSec * 1000).toISOString(),
        moderator: opts.moderator,
        startWithAudioMuted: true,
        startWithVideoMuted: true,
        audioOnly: true,
      },
      unavailableReason: null,
    };
  } catch (err) {
    console.error("Failed to sign Clarion Circle meeting JaaS JWT:", err);
    return { credentials: null, unavailableReason: "signing_error" };
  }
}
