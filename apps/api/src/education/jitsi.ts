import type { LearnSettings, LiveMeetingConfig } from "@peebee/shared";
import { importPKCS8, SignJWT } from "jose";
import { decryptSecret, encryptSecret, isCredentialsEncryptionConfigured } from "../lib/crypto.js";
import { getSetting, setSetting } from "../lib/settings.js";

const PRIVATE_KEY_SETTING = "learn_jitsi_private_key_enc";

/** Stores the JaaS PKCS#8 PEM private key encrypted at rest (or clears it when empty). */
export async function saveJitsiPrivateKey(pem: string | null): Promise<void> {
  const trimmed = (pem ?? "").trim();
  if (!trimmed) {
    await setSetting(PRIVATE_KEY_SETTING, "");
    return;
  }
  if (!trimmed.includes("BEGIN PRIVATE KEY") && !trimmed.includes("BEGIN RSA PRIVATE KEY")) {
    throw new Error("Paste or upload a valid PEM private key (.pk file).");
  }
  if (!isCredentialsEncryptionConfigured()) {
    throw new Error("CREDENTIALS_ENCRYPTION_KEY is not configured on the API server.");
  }
  const encrypted = await encryptSecret(trimmed);
  await setSetting(PRIVATE_KEY_SETTING, encrypted);
}

/** True when a JaaS private key is stored in Admin or provided via env secret. */
export async function hasJitsiPrivateKey(): Promise<boolean> {
  if (process.env.JITSI_JAAS_PRIVATE_KEY?.trim()) return true;
  const raw = await getSetting(PRIVATE_KEY_SETTING);
  return raw.trim().length > 0;
}

async function readJitsiPrivateKey(): Promise<string | null> {
  const stored = (await getSetting(PRIVATE_KEY_SETTING)).trim();
  if (stored && isCredentialsEncryptionConfigured()) {
    try {
      return await decryptSecret(stored);
    } catch {
      /* fall through to env */
    }
  }
  const envKey = process.env.JITSI_JAAS_PRIVATE_KEY?.trim();
  return envKey || null;
}

/**
 * Signs an 8x8 JaaS (Jitsi as a Service) RS256 JWT for a classroom participant.
 * Returns null if JaaS signing credentials (App ID, Key ID, Private Key) are not configured.
 */
async function signJaasJwt(opts: {
  appId: string;
  keyId: string;
  privateKeyPem: string;
  roomName: string;
  userId: string;
  displayName: string;
  email?: string;
  moderator: boolean;
}): Promise<string | null> {
  try {
    const cryptoKey = await importPKCS8(opts.privateKeyPem, "RS256");
    const kid = opts.keyId.includes("/") ? opts.keyId : `${opts.appId}/${opts.keyId}`;
    const now = Math.floor(Date.now() / 1000);
    return await new SignJWT({
      context: {
        user: {
          id: opts.userId,
          name: opts.displayName || "Peebee Learner",
          email: opts.email || "",
          moderator: opts.moderator ? "true" : "false",
        },
        features: {
          livestreaming: "false",
          recording: "false",
          transcription: "false",
          "outbound-call": "false",
        },
      },
      room: opts.roomName,
    })
      .setProtectedHeader({ alg: "RS256", kid, typ: "JWT" })
      .setAudience("jitsi")
      .setIssuer("chat")
      .setSubject(opts.appId)
      .setIssuedAt(now)
      .setNotBefore(now - 10)
      .setExpirationTime(now + 3 * 60 * 60)
      .sign(cryptoKey);
  } catch (err) {
    console.error("Failed to sign JaaS JWT:", err);
    return null;
  }
}

export async function buildClassroomMeeting(
  settings: LearnSettings,
  sessionId: string,
  user: { sub: string; name?: string; email?: string },
  moderator = false,
): Promise<LiveMeetingConfig | null> {
  if (!settings.jitsiEnabled) return null;
  const slug = `${settings.jitsiRoomPrefix}-${sessionId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const roomName = settings.jitsiAppId ? `${settings.jitsiAppId}/${slug}` : slug;
  let jwt: string | undefined;

  if (settings.jitsiAppId && settings.jitsiKeyId) {
    const pem = await readJitsiPrivateKey();
    if (pem) {
      const signed = await signJaasJwt({
        appId: settings.jitsiAppId,
        keyId: settings.jitsiKeyId,
        privateKeyPem: pem,
        roomName: slug,
        userId: user.sub,
        displayName: user.name || "Peebee Learner",
        email: user.email,
        moderator,
      });
      if (signed) jwt = signed;
    }
  }

  return {
    provider: "jitsi",
    domain: settings.jitsiDomain,
    roomName,
    startWithAudioMuted: settings.jitsiStartMuted,
    startWithVideoMuted: settings.jitsiStartVideoOff,
    ...(jwt ? { jwt } : {}),
  };
}
