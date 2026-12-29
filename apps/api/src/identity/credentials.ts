/**
 * Admin-editable API credentials for identity verification providers
 * (Laboremus STREAMLINE, Smile ID, Veriff, AWS Rekognition, NITA-U UGHub,
 * Direct MTN Uganda KYC, Direct Airtel Uganda KYC).
 *
 * Values are AES-256-GCM encrypted in `identity_credentials` using
 * CREDENTIALS_ENCRYPTION_KEY (see ../lib/crypto.ts). Every field also has an
 * env-var fallback so existing env-configured deployments (such as Veriff and
 * AWS Rekognition) keep working with zero changes.
 */

import { db } from "../db/client.js";
import { decryptSecret, encryptSecret, isCredentialsEncryptionConfigured } from "../lib/crypto.js";
import { hasTable } from "../lib/schema.js";

export type IdentityVendorId =
  | "laboremus"
  | "smile_id"
  | "veriff"
  | "aws"
  | "nita_ughub"
  | "mtn_kyc"
  | "airtel_kyc";

export const IDENTITY_VENDOR_IDS: readonly IdentityVendorId[] = [
  "laboremus",
  "smile_id",
  "veriff",
  "aws",
  "nita_ughub",
  "mtn_kyc",
  "airtel_kyc",
] as const;

export type IdentityCredentialFieldDef = {
  key: string;
  label: string;
  secret: boolean;
  required: boolean;
  placeholder?: string;
  helpText?: string;
  envVar: string;
};

export const IDENTITY_VENDOR_LABELS: Record<IdentityVendorId, string> = {
  laboremus: "Laboremus STREAMLINE (UG Registries: NIRA, MTN/Airtel, URA TIN, URSB, KCCA)",
  smile_id: "Smile ID (Document Forensics, Driving Permits, SmartSelfie Liveness & Face Dedup)",
  veriff: "Veriff (Toggleable Global Document & Selfie Verification)",
  aws: "AWS Rekognition (Ongoing Face Liveness & CompareFaces)",
  nita_ughub: "NITA-U UGHub (Long-Run Direct NIRA, URA & URSB Institutional API)",
  mtn_kyc: "MTN Uganda API-as-a-Service (Long-Run Direct SIM KYC & SIM Swap)",
  airtel_kyc: "Airtel Uganda KYC (Long-Run Direct Subscriber Verification)",
};

export const IDENTITY_CREDENTIAL_FIELDS: Record<IdentityVendorId, IdentityCredentialFieldDef[]> = {
  laboremus: [
    {
      key: "baseUrl",
      label: "API Base URL",
      secret: false,
      required: false,
      placeholder: "https://api-test.streamline.laboremus.ug",
      helpText: "Defaults to Laboremus Streamline sandbox if left blank.",
      envVar: "LABOREMUS_BASE_URL",
    },
    {
      key: "apiKey",
      label: "API Key / Subscription Key",
      secret: true,
      required: true,
      envVar: "LABOREMUS_API_KEY",
    },
    {
      key: "clientId",
      label: "Client ID",
      secret: false,
      required: false,
      envVar: "LABOREMUS_CLIENT_ID",
    },
    {
      key: "clientSecret",
      label: "Client Secret",
      secret: true,
      required: false,
      envVar: "LABOREMUS_CLIENT_SECRET",
    },
    {
      key: "webhookSecret",
      label: "Webhook Signing Secret",
      secret: true,
      required: false,
      envVar: "LABOREMUS_WEBHOOK_SECRET",
    },
    {
      key: "environment",
      label: "Target Environment",
      secret: false,
      required: false,
      placeholder: "sandbox",
      helpText: '"sandbox" or "production".',
      envVar: "LABOREMUS_ENV",
    },
  ],
  smile_id: [
    {
      key: "partnerId",
      label: "Partner ID",
      secret: false,
      required: true,
      envVar: "SMILE_ID_PARTNER_ID",
    },
    {
      key: "apiKey",
      label: "API Key",
      secret: true,
      required: true,
      envVar: "SMILE_ID_API_KEY",
    },
    {
      key: "callbackUrl",
      label: "Webhook Callback URL",
      secret: false,
      required: false,
      placeholder: "https://api.peebee.online/v1/identity/webhooks/smile-id",
      envVar: "SMILE_ID_CALLBACK_URL",
    },
    {
      key: "environment",
      label: "Target Environment",
      secret: false,
      required: false,
      placeholder: "sandbox",
      helpText: '"sandbox" (0) or "production" (1).',
      envVar: "SMILE_ID_ENV",
    },
  ],
  veriff: [
    {
      key: "baseUrl",
      label: "Veriff Base URL",
      secret: false,
      required: false,
      placeholder: "https://stationapi.veriff.com",
      envVar: "VERIFF_BASE_URL",
    },
    {
      key: "apiKey",
      label: "Veriff API Key",
      secret: true,
      required: true,
      envVar: "VERIFF_API_KEY",
    },
    {
      key: "sharedSecret",
      label: "Veriff Shared Secret",
      secret: true,
      required: true,
      envVar: "VERIFF_SHARED_SECRET",
    },
  ],
  aws: [
    {
      key: "region",
      label: "AWS Region",
      secret: false,
      required: true,
      placeholder: "eu-west-1",
      envVar: "IDENTITY_AWS_REGION",
    },
    {
      key: "accessKeyId",
      label: "AWS Access Key ID",
      secret: true,
      required: true,
      envVar: "IDENTITY_AWS_KEY",
    },
    {
      key: "secretAccessKey",
      label: "AWS Secret Access Key",
      secret: true,
      required: true,
      envVar: "IDENTITY_AWS_SECRET",
    },
    {
      key: "streamRoleArn",
      label: "STS Stream Role ARN",
      secret: false,
      required: true,
      envVar: "IDENTITY_AWS_STREAM_ROLE",
    },
  ],
  nita_ughub: [
    {
      key: "baseUrl",
      label: "UGHub Gateway Base URL",
      secret: false,
      required: true,
      placeholder: "https://api.ughub.go.ug",
      helpText: "NITA-U WSO2 API gateway endpoint assigned after MOU & VAPT onboarding.",
      envVar: "NITA_UGHUB_BASE_URL",
    },
    {
      key: "consumerKey",
      label: "WSO2 Consumer Key",
      secret: false,
      required: true,
      envVar: "NITA_UGHUB_CONSUMER_KEY",
    },
    {
      key: "consumerSecret",
      label: "WSO2 Consumer Secret",
      secret: true,
      required: true,
      envVar: "NITA_UGHUB_CONSUMER_SECRET",
    },
    {
      key: "niraOrgCode",
      label: "NIRA Institutional Org Code",
      secret: false,
      required: false,
      envVar: "NITA_UGHUB_NIRA_ORG_CODE",
    },
    {
      key: "uraClientId",
      label: "URA Taxpayer API Client ID",
      secret: false,
      required: false,
      envVar: "NITA_UGHUB_URA_CLIENT_ID",
    },
    {
      key: "ursbClientId",
      label: "URSB Registry API Client ID",
      secret: false,
      required: false,
      envVar: "NITA_UGHUB_URSB_CLIENT_ID",
    },
  ],
  mtn_kyc: [
    {
      key: "baseUrl",
      label: "MTN API-as-a-Service Base URL",
      secret: false,
      required: true,
      placeholder: "https://api.mtn.co.ug",
      envVar: "MTN_KYC_BASE_URL",
    },
    {
      key: "subscriptionKey",
      label: "Ocp-Apim-Subscription-Key",
      secret: true,
      required: true,
      envVar: "MTN_KYC_SUBSCRIPTION_KEY",
    },
    {
      key: "apiUser",
      label: "API User / Client ID",
      secret: false,
      required: true,
      envVar: "MTN_KYC_API_USER",
    },
    {
      key: "apiKey",
      label: "API Key / Client Secret",
      secret: true,
      required: true,
      envVar: "MTN_KYC_API_KEY",
    },
    {
      key: "targetEnv",
      label: "Target Environment",
      secret: false,
      required: false,
      placeholder: "sandbox",
      envVar: "MTN_KYC_TARGET_ENV",
    },
  ],
  airtel_kyc: [
    {
      key: "baseUrl",
      label: "Airtel Uganda KYC Base URL",
      secret: false,
      required: true,
      placeholder: "https://openapi.airtel.africa",
      envVar: "AIRTEL_KYC_BASE_URL",
    },
    {
      key: "clientId",
      label: "Client ID",
      secret: false,
      required: true,
      envVar: "AIRTEL_KYC_CLIENT_ID",
    },
    {
      key: "clientSecret",
      label: "Client Secret",
      secret: true,
      required: true,
      envVar: "AIRTEL_KYC_CLIENT_SECRET",
    },
    {
      key: "environment",
      label: "Target Environment",
      secret: false,
      required: false,
      placeholder: "sandbox",
      envVar: "AIRTEL_KYC_ENV",
    },
  ],
};

export async function identityCredentialsTableReady(): Promise<boolean> {
  return hasTable("identity_credentials");
}

export async function getIdentityVendorCredentials(vendor: IdentityVendorId): Promise<Record<string, string>> {
  const defs = IDENTITY_CREDENTIAL_FIELDS[vendor];
  const out: Record<string, string> = {};

  for (const def of defs) {
    const envVal = process.env[def.envVar]?.trim();
    if (envVal) out[def.key] = envVal;
  }

  if (!(await identityCredentialsTableReady())) return out;

  const res = await db.execute({
    sql: "SELECT field, value FROM identity_credentials WHERE provider = ?",
    args: [vendor],
  });

  for (const row of res.rows) {
    const field = String(row.field);
    const raw = String(row.value);
    if (!defs.some((d) => d.key === field)) continue;
    try {
      const decrypted = await decryptSecret(raw);
      if (decrypted.trim()) out[field] = decrypted.trim();
    } catch {
      // If encryption key rotated or row unreadable, fall back to env var rather than crashing.
    }
  }

  return out;
}

export async function isIdentityVendorConfigured(vendor: IdentityVendorId): Promise<boolean> {
  const defs = IDENTITY_CREDENTIAL_FIELDS[vendor];
  const creds = await getIdentityVendorCredentials(vendor);
  return defs.filter((d) => d.required).every((d) => Boolean(creds[d.key]?.trim()));
}

export async function getAllIdentityVendorStatuses(): Promise<
  Record<
    IdentityVendorId,
    {
      label: string;
      configured: boolean;
      fields: Array<{
        key: string;
        label: string;
        secret: boolean;
        required: boolean;
        placeholder?: string;
        helpText?: string;
        source: "db" | "env" | "unset";
        preview: string | null;
      }>;
    }
  >
> {
  const tableReady = await identityCredentialsTableReady();
  const dbRows = new Map<string, string>();

  if (tableReady) {
    const res = await db.execute({ sql: "SELECT provider, field, value FROM identity_credentials", args: [] });
    for (const row of res.rows) {
      dbRows.set(`${row.provider}:${row.field}`, String(row.value));
    }
  }

  const result = {} as Record<
    IdentityVendorId,
    {
      label: string;
      configured: boolean;
      fields: Array<{
        key: string;
        label: string;
        secret: boolean;
        required: boolean;
        placeholder?: string;
        helpText?: string;
        source: "db" | "env" | "unset";
        preview: string | null;
      }>;
    }
  >;

  for (const vendor of IDENTITY_VENDOR_IDS) {
    const defs = IDENTITY_CREDENTIAL_FIELDS[vendor];
    const fields = await Promise.all(
      defs.map(async (def) => {
        const dbCipher = dbRows.get(`${vendor}:${def.key}`);
        const envVal = process.env[def.envVar]?.trim();
        let source: "db" | "env" | "unset" = "unset";
        let resolved: string | null = null;
        if (dbCipher) {
          try {
            resolved = (await decryptSecret(dbCipher)).trim();
            if (resolved) source = "db";
          } catch {
            resolved = null;
          }
        }
        if (!resolved && envVal) {
          resolved = envVal;
          source = "env";
        }
        const preview =
          !resolved
            ? null
            : def.secret
              ? resolved.length > 6
                ? `${resolved.slice(0, 2)}••••${resolved.slice(-2)}`
                : "••••••"
              : resolved;
        return {
          key: def.key,
          label: def.label,
          secret: def.secret,
          required: def.required,
          placeholder: def.placeholder,
          helpText: def.helpText,
          source,
          preview,
        };
      }),
    );

    const configured = fields.filter((f) => f.required).every((f) => f.source !== "unset");
    result[vendor] = {
      label: IDENTITY_VENDOR_LABELS[vendor],
      configured,
      fields,
    };
  }

  return result;
}

export async function saveIdentityVendorCredentials(
  vendor: IdentityVendorId,
  updates: Record<string, string | null | undefined>,
): Promise<{ saved: string[]; cleared: string[] }> {
  if (!(await identityCredentialsTableReady())) {
    throw new Error("migration_pending: apply 0366_identity_platform_v2.sql before saving identity credentials.");
  }
  if (!isCredentialsEncryptionConfigured()) {
    throw new Error("CREDENTIALS_ENCRYPTION_KEY is not configured on the API worker.");
  }
  const defs = IDENTITY_CREDENTIAL_FIELDS[vendor];
  const allowed = new Set(defs.map((d) => d.key));
  const saved: string[] = [];
  const cleared: string[] = [];
  const nowIso = new Date().toISOString();

  for (const [key, value] of Object.entries(updates)) {
    if (!allowed.has(key) || value === undefined) continue;
    if (value === null || value.trim() === "") {
      await db.execute({
        sql: "DELETE FROM identity_credentials WHERE provider = ? AND field = ?",
        args: [vendor, key],
      });
      cleared.push(key);
      continue;
    }
    const encrypted = await encryptSecret(value.trim());
    await db.execute({
      sql: `INSERT INTO identity_credentials (provider, field, value, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(provider, field) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      args: [vendor, key, encrypted, nowIso],
    });
    saved.push(key);
  }

  return { saved, cleared };
}
