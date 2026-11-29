import { createServer } from "node:http";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright";
import { handleRequest } from "../src/worker.mjs";
import { COOKIE_NAME, SESSION_MARKER } from "../src/session.mjs";
const { outputFiles } = await build({
  stdin: {
    contents: `import {createApiClient} from '../../packages/shared/src/api-client.ts';window.client=createApiClient({baseUrl:location.origin+'/api',getToken:()=>localStorage.getItem('token'),onUnauthorized:()=>window.unauthorized=true});`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: "iife",
  target: "es2022",
});
const source = outputFiles[0].text,
  originalFetch = globalThis.fetch,
  primary = "fixture.primary.backend-secret",
  strong = "fixture.mfa.backend-secret",
  user = { id: "customer", name: "Fixture", role: "customer" };
let verified = false,
  spent = false,
  spends = 0,
  checks = 0;
let parallelMode = false,
  primaryReads = 0,
  releaseLate;
globalThis.fetch = async (url, init) => {
  const auth = init.headers.get("authorization"),
    path = url.pathname;
  if (path === "/v1/auth/login") return Response.json({ token: primary, user });
  if (path === "/v1/security/challenges/session/verify") {
    assert.equal(auth, "Bearer " + primary);
    assert.equal(
      JSON.parse(await new Response(init.body).text()).value,
      "123456",
    );
    verified = true;
    checks++;
    return Response.json({ token: strong, user, ok: true });
  }
  if (path === "/v1/auth/me") {
    if (parallelMode && auth === "Bearer " + primary && ++primaryReads === 3) {
      await new Promise((resolve) => (releaseLate = resolve));
      return Response.json({ error: "session_ended" }, { status: 401 });
    }
    if (auth === "Bearer " + strong && verified) return Response.json({ user });
    return Response.json(
      {
        error: "security_verification_required",
        challenge: {
          id: "session",
          purpose: "session",
          methods: ["totp", "recovery"],
        },
      },
      { status: 428 },
    );
  }
  if (path === "/v1/security/challenges/payment/verify") {
    assert.equal(auth, "Bearer " + strong);
    return Response.json({ ok: true, grant: "fixture-one-use-approval" });
  }
  if (path === "/v1/wallet/transfer") {
    assert.equal(auth, "Bearer " + strong);
    if (
      init.headers.get("x-security-grant") === "fixture-one-use-approval" &&
      !spent
    ) {
      spent = true;
      spends++;
      return Response.json({ ok: true });
    }
    return Response.json(
      {
        error: "security_verification_required",
        challenge: {
          id: "payment",
          purpose: "payment",
          methods: ["totp"],
          action: {
            description: "Wallet transfer",
            amount: 2500,
            recipient: "Fixture recipient",
          },
        },
      },
      { status: 428 },
    );
  }
  return Response.json({ error: "not_found" }, { status: 404 });
};
const server = createServer(async (req, res) => {
  try {
    const body = [];
    for await (const part of req) body.push(part);
    const request = new Request(
      `http://localhost:${server.address().port}${req.url}`,
      {
        method: req.method,
        headers: req.headers,
        ...(!["GET", "HEAD"].includes(req.method)
          ? { body: Buffer.concat(body) }
          : {}),
      },
    );
    const response = await handleRequest(request, {
      ASSETS: {
        fetch: async () =>
          req.url === "/bundle.js"
            ? new Response(source, {
                headers: { "Content-Type": "application/javascript" },
              })
            : new Response(
                '<!doctype html><title>Security verification test</title><script src="/bundle.js" defer></script>',
                { headers: { "Content-Type": "text/html" } },
              ),
      },
    });
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (e) {
    res.writeHead(500);
    res.end(String(e));
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH }
    : {}),
  args: ["--no-sandbox"],
});
try {
  const context = await browser.newContext(),
    page = await context.newPage(),
    errors = [];
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`http://localhost:${server.address().port}`);
  console.log("Browser security fixture loaded");
  await page.evaluate(() => {
    window.done = window.client
      .login({ identifier: "fixture", password: "fixture", role: "customer" })
      .then((x) => {
        localStorage.setItem("token", x.token);
        window.result = x;
      })
      .catch((e) => (window.error = e.message));
  });
  await page.getByRole("dialog", { name: "Two-step verification" }).waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem("token")), null);
  await page
    .getByLabel("Fresh authenticator or unused recovery code")
    .fill("123456");
  await page.getByRole("button", { name: "Verify", exact: true }).click();
  await page.waitForFunction(() => window.result || window.error);
  assert.equal(await page.evaluate(() => window.error), undefined);
  const result = await page.evaluate(() => window.result);
  assert.ok(result.token.startsWith(SESSION_MARKER + ":"));
  assert.doesNotMatch(JSON.stringify(result), /backend-secret/);
  assert.equal(checks, 1);
  console.log("MFA login succeeded");
  const cookie = (await context.cookies()).find((c) => c.name === COOKIE_NAME);
  assert.equal(cookie.value, strong);
  assert.ok(cookie.secure && cookie.httpOnly);
  assert.equal(await page.evaluate(() => document.cookie), "");
  await page.evaluate(() => {
    window.payment = window.client
      .transferWallet({ amount: 2500, recipient: "Fixture recipient" })
      .then(() => (window.paid = true))
      .catch((e) => (window.error = e.message));
  });
  await page
    .getByRole("dialog", { name: "Confirm protected action" })
    .waitFor();
  assert.match(
    await page.getByRole("dialog").textContent(),
    /2,500.*Fixture recipient/,
  );
  await page
    .getByLabel("Fresh authenticator or unused recovery code")
    .fill("654321");
  await page.getByRole("button", { name: "Verify", exact: true }).click();
  await page.waitForFunction(() => window.paid || window.error);
  assert.equal(await page.evaluate(() => window.error), undefined);
  assert.equal(spends, 1);
  assert.deepEqual(errors, []);
  // Parallel reads share one proof. A late old-token 401 must not erase the
  // newly rotated cookie or sign out the now-verified account.
  parallelMode = true;
  verified = false;
  primaryReads = 0;
  await page.evaluate(async () => {
    const login = await (
      await fetch("/api/v1/auth/login", { method: "POST" })
    ).json();
    localStorage.setItem("token", login.token);
    window.parallelCompleted = 0;
    window.parallel = Promise.all(
      Array.from({ length: 3 }, () =>
        window.client.me().then((x) => {
          window.parallelCompleted++;
          return x;
        }),
      ),
    )
      .then(() => (window.parallelOk = true))
      .catch((e) => (window.parallelError = e.code || e.message));
  });
  await page.getByRole("dialog", { name: "Two-step verification" }).waitFor();
  await page
    .getByLabel("Fresh authenticator or unused recovery code")
    .fill("123456");
  await page.getByRole("button", { name: "Verify", exact: true }).click();
  await page.waitForFunction(
    (token) => localStorage.getItem("token") === token,
    result.token,
  );
  assert.equal(typeof releaseLate, "function");
  releaseLate();
  await page.waitForFunction(() => window.parallelOk || window.parallelError);
  assert.equal(await page.evaluate(() => window.parallelError), undefined);
  assert.equal(await page.evaluate(() => window.parallelCompleted), 3);
  assert.equal(
    (await context.cookies()).find((c) => c.name === COOKIE_NAME)?.value,
    strong,
  );
  assert.equal(await page.evaluate(() => window.unauthorized), undefined);
  // A pending MFA dialog must never overwrite a newer account login.
  verified = false;
  await page.evaluate(() => {
    window.race = window.client.me().catch((e) => (window.raceError = e.code));
  });
  await page.getByRole("dialog", { name: "Two-step verification" }).waitFor();
  await page.evaluate(() =>
    localStorage.setItem("token", "newer-account-session"),
  );
  await page
    .getByLabel("Fresh authenticator or unused recovery code")
    .fill("123456");
  await page.getByRole("button", { name: "Verify", exact: true }).click();
  await page.waitForFunction(() => window.raceError);
  assert.equal(await page.evaluate(() => window.raceError), "session_changed");
  assert.equal(
    await page.evaluate(() => localStorage.getItem("token")),
    "newer-account-session",
  );
  assert.equal(checks, 2);
  console.log(
    "PASS: MFA login before persistence, HttpOnly cookie rotation, exact payment prompt, grant forwarding and newer-account preservation",
  );
} finally {
  releaseLate?.();
  await browser.close();
  server.close();
  globalThis.fetch = originalFetch;
}
