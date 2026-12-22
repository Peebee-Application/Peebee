import {
  sanitizeClarionCircleMeetingsConfig,
  clarionJaasIdentityIssue,
  type ClarionCircleMeetingMediaCredentials,
  type ClarionCircleMeetingsConfig,
  type ClarionCircleMeetingsReadiness,
} from "@peebee/shared";
import { createPrivateKey } from "node:crypto";
import { importPKCS8, SignJWT } from "jose";
import { decryptSecret, encryptSecret, isCredentialsEncryptionConfigured } from "../lib/crypto.js";
import { getSetting, invalidateSettingsCache } from "../lib/settings.js";
import { executeBatch, type DbStatement } from "../db/client.js";
import { inPractice } from "../db/practice-context.js";

const CONFIG_SETTING_KEY = "clarion_circle_meetings_config" as const;
const PRIVATE_KEY_SETTING = "clarion_jaas_private_key_enc" as const;
const REMOVED_KEY = "removed";

/** Only fixed messages from this class may be returned by the credential endpoint. */
export class CircleCredentialError extends Error {
  constructor(readonly code: string, message: string, readonly status: 400 | 403 | 503 = 400, readonly field?: string) { super(message); }
}

// Accept unencrypted PKCS#8 and PKCS#1 RSA only. Never expose parser errors:
// provider/library errors may include input. Normalize PKCS#1 for jose/Workers.
function parsePrivateKey(pem: string): string {
  try {
    if (pem.length > 16000 || !/^-----BEGIN (PRIVATE KEY|RSA PRIVATE KEY)-----\r?\n[A-Za-z0-9+/=\r\n]+-----END \1-----$/.test(pem.trim())) throw new Error();
    const key = createPrivateKey(pem.trim());
    const bits = key.asymmetricKeyDetails?.modulusLength ?? 0;
    if (key.asymmetricKeyType !== "rsa" || bits < 2048 || bits > 8192) throw new Error();
    return key.export({ format: "pem", type: "pkcs8" }).toString();
  } catch {
    throw new CircleCredentialError("invalid_circles_private_key", "The selected file is not a supported unencrypted RSA private key (.pk / PEM, 2048–8192 bits). Upload the private key file downloaded from 8x8.", 400, "jitsiPrivateKey");
  }
}

function validIdentity(cfg: Pick<ClarionCircleMeetingsConfig, "jitsiDomain" | "jitsiAppId" | "jitsiKeyId">): boolean {
  return clarionJaasIdentityIssue(cfg) === null;
}

function identity(cfg: ClarionCircleMeetingsConfig): string {
  const kid = cfg.jitsiKeyId.includes("/") ? cfg.jitsiKeyId : `${cfg.jitsiAppId}/${cfg.jitsiKeyId}`;
  return JSON.stringify([cfg.jitsiDomain, cfg.jitsiAppId, kid]);
}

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
  privateKey?: string | null,
): Promise<{ before: ClarionCircleMeetingsConfig; after: ClarionCircleMeetingsConfig }> {
  if (inPractice()) throw new CircleCredentialError("circles_practice_read_only", "Circles credentials cannot be changed in Practice.", 403);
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
  const writes: DbStatement[] = [];
  if (privateKey !== undefined) {
    let stored = REMOVED_KEY;
    if (privateKey !== null) {
      const issue = clarionJaasIdentityIssue(after);
      if (issue) throw new CircleCredentialError("invalid_circles_configuration", issue.message, 400, issue.field);
      if (!isCredentialsEncryptionConfigured()) throw new CircleCredentialError("circles_encryption_unavailable", "Secure credential storage is unavailable. The API administrator must configure CREDENTIALS_ENCRYPTION_KEY before a private key can be saved.", 503);
      const pem = parsePrivateKey(privateKey);
      stored = await encryptSecret(JSON.stringify({ identity: identity(after), pem }));
    }
    writes.push(settingWrite(PRIVATE_KEY_SETTING, stored));
  }
  writes.push(settingWrite(CONFIG_SETTING_KEY, JSON.stringify(after)));
  // Config and uploaded key change together; a failed write cannot mix pairs.
  await executeBatch(writes);
  invalidateSettingsCache();
  return { before, after };
}

function settingWrite(key: string, value: string): DbStatement {
  return {
    sql: `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    args: [key, value],
  };
}

async function readCirclePrivateKey(cfg: ClarionCircleMeetingsConfig): Promise<{
  pem: string | null; hasPrivateKey: boolean; source: "admin" | "worker" | "none";
}> {
  const stored = (await getSetting(PRIVATE_KEY_SETTING)).trim();
  if (stored === REMOVED_KEY) return { pem: null, hasPrivateKey: false, source: "none" };
  const source = stored ? "admin" : process.env.CLARION_JAAS_PRIVATE_KEY?.trim() ? "worker" : "none";
  if (source === "none") return { pem: null, hasPrivateKey: false, source };
  try {
    let pem: string;
    if (stored) {
      const envelope = JSON.parse(await decryptSecret(stored));
      if (envelope.identity !== identity(cfg) || typeof envelope.pem !== "string") throw new Error();
      pem = envelope.pem;
    } else {
      pem = process.env.CLARION_JAAS_PRIVATE_KEY!;
    }
    return { pem: parsePrivateKey(pem), hasPrivateKey: true, source };
  } catch {
    // Corrupt/undecryptable/mismatched Admin keys must never fall back to env.
    return { pem: null, hasPrivateKey: true, source };
  }
}

export interface ResolvedCircleJaasProvider {
  domain: string;
  appId: string;
  keyId: string;
  privateKeyPem: string | null;
  roomPrefix: string;
  hasPrivateKey: boolean;
  privateKeySource: "admin" | "worker" | "none";
  identityValid: boolean;
}

export async function resolveCircleJaasProvider(
  config?: ClarionCircleMeetingsConfig,
): Promise<ResolvedCircleJaasProvider> {
  const cfg = config ?? (await getClarionCircleMeetingsConfig());
  const key = await readCirclePrivateKey(cfg);
  return {
    domain: cfg.jitsiDomain.trim(),
    appId: cfg.jitsiAppId.trim(),
    keyId: cfg.jitsiKeyId.trim(),
    privateKeyPem: key.pem,
    hasPrivateKey: key.hasPrivateKey,
    privateKeySource: key.source,
    identityValid: validIdentity(cfg),
    roomPrefix: cfg.jitsiRoomPrefix || "peebee-circle",
  };
}

export async function getCircleMeetingsReadiness(
  config?: ClarionCircleMeetingsConfig,
): Promise<ClarionCircleMeetingsReadiness> {
  const provider = await resolveCircleJaasProvider(config);
  const hasAppId = provider.appId.length > 0;
  const hasKeyId = provider.keyId.length > 0;
  const hasPrivateKey = provider.hasPrivateKey;
  const privateKeyValid = Boolean(provider.privateKeyPem);
  const credentialsConfigured = provider.identityValid && privateKeyValid;
  const pushReady = Boolean(process.env.VAPID_PUBLIC_KEY?.trim() && process.env.VAPID_PRIVATE_KEY?.trim());

  const missing: string[] = [];
  if (!provider.domain) missing.push("Circles JaaS domain");
  if (!hasAppId) missing.push("Circles JaaS App ID");
  if (!hasKeyId) missing.push("Circles JaaS Key ID");
  if (!provider.identityValid) missing.push("Valid Circles domain, App ID and matching Key ID prefix");
  if (!hasPrivateKey) missing.push("Circles RSA private key (.pk / PEM here or CLARION_JAAS_PRIVATE_KEY Worker secret)");
  else if (!privateKeyValid) missing.push("Valid, decryptable RSA key bound to this Circles configuration (re-upload after changing provider IDs/domain)");
  if (!pushReady) missing.push("Web Push VAPID_PRIVATE_KEY / VAPID_PUBLIC_KEY");

  return {
    provider: "jitsi_jaas",
    domain: provider.domain,
    hasAppId,
    hasKeyId,
    hasPrivateKey,
    privateKeyValid,
    privateKeySource: provider.privateKeySource,
    credentialsConfigured,
    providerConnectivity: "unverified",
    audioReady: credentialsConfigured,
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
  if (inPractice()) return { credentials: null, unavailableReason: "practice_mode" };
  if (!opts.config.enabled) {
    return { credentials: null, unavailableReason: "feature_disabled" };
  }
  const provider = await resolveCircleJaasProvider(opts.config);
  if (!provider.identityValid || !provider.privateKeyPem) {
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
  } catch {
    // Do not log library errors or key material.
    return { credentials: null, unavailableReason: "signing_error" };
  }
}
