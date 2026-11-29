import { test } from "node:test";
import assert from "node:assert/strict";
import { bootstrapPublishToken } from "./bootstrap-app-update-token.mjs";
const account = "5b3ae942adb5457f1fa4d7f5effbf3ff";
test("publisher provisions a high-entropy credential only in the intended Worker account", async () => {
  let seen;
  const token = await bootstrapPublishToken(
    "fixture-cloudflare-token",
    account,
    async (url, init) => {
      seen = { url, init };
      return Response.json({ success: true });
    },
  );
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(
    seen.url,
    `https://api.cloudflare.com/client/v4/accounts/${account}/workers/scripts/peebee-api/secrets`,
  );
  assert.equal(
    seen.init.headers.Authorization,
    "Bearer fixture-cloudflare-token",
  );
  assert.deepEqual(JSON.parse(seen.init.body), {
    name: "APP_UPDATES_PUBLISH_TOKEN",
    type: "secret_text",
    text: token,
  });
  let called = false;
  await assert.rejects(() =>
    bootstrapPublishToken("fixture", "wrong-account", async () => {
      called = true;
    }),
  );
  assert.equal(called, false);
});
test("failed secret provisioning aborts and never reflects response bodies or credentials", async () => {
  await assert.rejects(
    () =>
      bootstrapPublishToken("fixture", account, async () =>
        Response.json(
          { success: false, errors: ["private-data"] },
          { status: 403 },
        ),
      ),
    { message: "App-update credential provisioning failed (HTTP 403)." },
  );
});
