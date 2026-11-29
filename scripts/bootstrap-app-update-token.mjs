import { randomBytes } from "node:crypto";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const ACCOUNT = "5b3ae942adb5457f1fa4d7f5effbf3ff";
/** A trusted main-branch publisher can provision a per-run credential using the
 * same scoped Cloudflare deployment access. Never print API error bodies or secrets. */
export async function bootstrapPublishToken(
  apiToken,
  accountId,
  fetchImpl = fetch,
) {
  if (!apiToken || accountId !== ACCOUNT)
    throw Error(
      "A Peebee Cloudflare deployment credential is required for app-update publishing.",
    );
  const token = randomBytes(32).toString("base64url");
  const response = await fetchImpl(
    `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/workers/scripts/peebee-api/secrets`,
    {
      method: "PUT",
      headers: {
        Authorization: "Bearer " + apiToken,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: "APP_UPDATES_PUBLISH_TOKEN",
        type: "secret_text",
        text: token,
      }),
    },
  );
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.success !== true)
    throw Error(
      `App-update credential provisioning failed (HTTP ${response.status}).`,
    );
  return token;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    if (!process.env.GITHUB_ENV)
      throw Error(
        "This helper must run in the trusted GitHub release workflow.",
      );
    const token = await bootstrapPublishToken(
      process.env.CLOUDFLARE_API_TOKEN,
      process.env.CLOUDFLARE_ACCOUNT_ID,
    );
    // GitHub masks this value before it is exposed to later build/publish steps.
    process.stdout.write(`::add-mask::${token}\n`);
    appendFileSync(
      process.env.GITHUB_ENV,
      `APP_UPDATES_PUBLISH_TOKEN=${token}\n`,
    );
    console.log("Provisioned a masked publishing credential for this release.");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
