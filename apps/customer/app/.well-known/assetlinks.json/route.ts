export const dynamic = "force-static";

export function GET() {
  const certificates = (process.env.PLAY_APP_SIGNING_SHA256 || "")
    .split(",").map(value => value.trim().toUpperCase()).filter(Boolean);
  if (certificates.some(value => !/^([A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(value)))
    throw Error("Invalid Play signing fingerprint");
  return Response.json(certificates.length ? [{
    relation: ["delegate_permission/common.handle_all_urls"],
    target: { namespace: "android_app", package_name: "online.peebee.customer",
      sha256_cert_fingerprints: certificates },
  }] : []);
}
