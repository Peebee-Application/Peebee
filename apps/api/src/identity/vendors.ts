import { AwsClient } from "aws4fetch";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Policy } from "./policy.js";

const env = () => process.env;
const base = () => env().VERIFF_BASE_URL || "https://stationapi.veriff.com";
const region = () => env().IDENTITY_AWS_REGION!;
const origin = () => env().PROVIDER_APP_URL || "https://provider.peebee.online";
export function configured() {
  const e = env();
  return {
    veriff: !!(
      e.VERIFF_API_KEY &&
      e.VERIFF_SHARED_SECRET &&
      e.IDENTITY_HASH_SECRET &&
      /^https:\/\/[a-z0-9.-]+\.veriff\.(com|me)$/.test(base())
    ),
    aws: !!(
      e.IDENTITY_AWS_REGION &&
      /^[a-z]{2}-[a-z]+-\d+$/.test(region()) &&
      e.IDENTITY_AWS_KEY &&
      e.IDENTITY_AWS_SECRET &&
      e.IDENTITY_AWS_STREAM_ROLE
    ),
  };
}
const sign = (s: string) => createHmac("sha256", env().VERIFF_SHARED_SECRET!).update(s).digest("hex");
export function authentic(client: string | undefined, signature: string | undefined, raw: string) {
  return (
    configured().veriff &&
    client === env().VERIFF_API_KEY &&
    !!signature &&
    /^[0-9a-f]{64}$/i.test(signature) &&
    timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(sign(raw), "hex"))
  );
}
export function fingerprint(country: string, type: string, number: string) {
  return createHmac("sha256", env().IDENTITY_HASH_SECRET!)
    .update([country, type, number].map((s) => s.toUpperCase().replace(/\s/g, "")).join(":"))
    .digest("hex");
}
async function veriff(path: string, id?: string, body?: string) {
  if (!configured().veriff) throw Error("Veriff unavailable");
  const res = await fetch(base() + "/v1/" + path, {
    method: body ? "POST" : "GET",
    redirect: "error",
    headers: {
      "X-AUTH-CLIENT": env().VERIFF_API_KEY!,
      "Content-Type": "application/json",
      ...(id ? { "X-HMAC-SIGNATURE": sign(id) } : {}),
    },
    body,
  });
  if (!res.ok) throw Error("Veriff request failed");
  return res;
}
export async function documentSession(id: string) {
  const res = await veriff(
    "sessions",
    undefined,
    JSON.stringify({ verification: { vendorData: id, callback: origin().replace(/\/$/, "") + "/identity" } }),
  );
  const { verification } = z
    .object({ verification: z.object({ id: z.string().uuid(), url: z.string().url() }) })
    .parse(await res.json());
  if (!/^https:\/\/[a-z0-9.-]+\.veriff\.(com|me)\//i.test(verification.url)) throw Error("Invalid launch URL");
  return verification;
}
// Fetch the approved attempt only. Keep the reference image in request memory.
async function selfie(attempt: string) {
  z.string().uuid().parse(attempt);
  const response = await veriff("attempts/" + attempt + "/media", attempt);
  const { images } = z
    .object({ images: z.array(z.object({ id: z.string().uuid(), context: z.string().optional(), name: z.string().optional() })) })
    .parse(await response.json());
  const face = images.find((i) => (i.context ?? i.name) === "face");
  if (!face) throw Error("No reference");
  const image = await veriff("media/" + face.id, face.id);
  const bytes = Buffer.from(await image.arrayBuffer());
  if (!bytes.length || bytes.length > 5242880) throw Error("Invalid reference");
  return bytes.toString("base64");
}
function aws(service: string) {
  if (!configured().aws) throw Error("AWS unavailable");
  return new AwsClient({
    service,
    region: region(),
    accessKeyId: env().IDENTITY_AWS_KEY!,
    secretAccessKey: env().IDENTITY_AWS_SECRET!,
    retries: 0,
  });
}
async function rek(operation: string, body: unknown) {
  const res = await aws("rekognition").fetch("https://rekognition." + region() + ".amazonaws.com/", {
    method: "POST",
    headers: { "Content-Type": "application/x-amz-json-1.1", "X-Amz-Target": "RekognitionService." + operation },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw Error("Rekognition request failed");
  return res.json();
}
export async function liveSession(id: string) {
  // STS minimum session duration. The browser cannot read scores or create sessions.
  const res = await aws("sts").fetch("https://sts." + region() + ".amazonaws.com/", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      Action: "AssumeRole",
      Version: "2011-06-15",
      RoleArn: env().IDENTITY_AWS_STREAM_ROLE!,
      RoleSessionName: id,
      DurationSeconds: "900",
      Policy: JSON.stringify({
        Version: "2012-10-17",
        Statement: [{ Effect: "Allow", Action: "rekognition:StartFaceLivenessSession", Resource: "*" }],
      }),
    }).toString(),
  });
  if (!res.ok) throw Error("Streaming unavailable");
  const xml = await res.text();
  function field(name: string) {
    const value = xml.split("<" + name + ">")[1]?.split("</" + name + ">")[0];
    if (!value) throw Error("STS unavailable");
    return value;
  }
  const credentials = {
    accessKeyId: field("AccessKeyId"),
    secretAccessKey: field("SecretAccessKey"),
    sessionToken: field("SessionToken"),
  };
  const { SessionId } = z
    .object({ SessionId: z.string().min(1) })
    .parse(await rek("CreateFaceLivenessSession", { ClientRequestToken: id, Settings: { AuditImagesLimit: 0 } }));
  return { id: SessionId, credentials, region: region() };
}
export async function liveDecision(id: string, attempt: string, p: Policy) {
  const data = z
    .object({ Status: z.string(), Confidence: z.number().optional(), ReferenceImage: z.object({ Bytes: z.string() }).optional() })
    .parse(await rek("GetFaceLivenessSessionResults", { SessionId: id }));
  if (["IN_PROGRESS", "CREATED"].includes(data.Status)) return "pending";
  if (data.Status !== "SUCCEEDED" || data.Confidence == null || data.Confidence < p.liveness || !data.ReferenceImage?.Bytes)
    return "declined";
  const source = await selfie(attempt);
  const result = z
    .object({ FaceMatches: z.array(z.object({ Similarity: z.number() })), UnmatchedFaces: z.array(z.unknown()).optional() })
    .parse(
      await rek("CompareFaces", {
        SourceImage: { Bytes: source },
        TargetImage: { Bytes: data.ReferenceImage.Bytes },
        SimilarityThreshold: p.similarity,
      }),
    );
  return result.FaceMatches.length === 1 && !result.UnmatchedFaces?.length && result.FaceMatches[0].Similarity >= p.similarity
    ? "approved"
    : "review";
}
