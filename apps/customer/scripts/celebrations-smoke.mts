// From apps/api, run node_modules/.bin/tsx ../customer/scripts/celebrations-smoke.mts
// against the local customer server on port 3110. All API requests are intercepted.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { setup, type Json } from "../../api/src/channels/test-harness.js";
import { change } from "../../api/src/celebrations/model.js";
import { mockCheckStatus } from "../../api/src/payments/yo/mock.js";
import { reconcile } from "../../api/src/celebrations/gifts.js";

const w = await setup();
const admin = await w.mkUser("admin", "admin");
const owner = await w.mkUser("amina", "customer", "Amina");
const partner = await w.mkUser("sam", "customer", "Sam");
const guest = await w.mkUser("rose", "customer", "Rose");
await w.configure(admin, {
  enabled: true,
  celebrations: { enabled: true, gifts: true },
});
await w.fund("amina", 0);
await w.client.execute(
  "UPDATE users SET phone_verified_at=datetime('now') WHERE id='amina'",
);
await w.client.execute(
  "INSERT INTO creator_kyc(user_id,full_name,id_type,id_number,date_of_birth,id_front_key,status,reviewed_at) VALUES('amina','Amina','nin','fixture','1970-04-03','test','approved',datetime('now'))",
);
const phone = "+256770123456";
let id = "";
async function act(token: string, action: string, fields: Json = {}) {
  const r = await w.call("/celebrations", {
    token,
    body: { action, id: id || undefined, ...fields },
  });
  assert.equal(r.status, 200, r.text);
  return r.json;
}
const day = "2032-08-21";
id = (
  await act(owner, "create", {
    day,
    message:
      "I’d love to hear your favourite memory of us. Thank you for being part of my year!",
  })
).id;
await act(owner, "publish");
await act(owner, "reader", { allow: true, account: "rose" });
await act(owner, "wish", { text: "Leave a little note or a photo below." });
const birthday = id;
id = "";
id = (
  await act(owner, "create", {
    day,
    template: "wedding",
    partner: "sam",
    message:
      "We’re getting married! Leave a note for us to read on our wedding morning.",
  })
).id;
await act(owner, "claim");
await act(partner, "claim");
await act(owner, "publish");
await act(owner, "reader", { allow: true, account: "rose" });
await act(owner, "party", {
  venue: "Garden Pavilion, Entebbe",
  time: day + "T14:30",
});
await act(owner, "invite", { name: "Rose", phone });
await act(owner, "propose", { payee: "amina", closes: "2032-08-20T16:00" });
const proposal = (await act(owner, "view")).giving.proposal.id;
await act(owner, "approve", { proposal });
await act(partner, "approve", { proposal });
const origin = "http://127.0.0.1:3110";
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH,
});
try {
  const ctx = await browser.newContext({
    viewport: { width: 360, height: 800 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "block",
  });
  let token = "",
    pass = "";
  await ctx.route("**/*", async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (
      url.pathname === "/v1/celebrations" ||
      url.pathname === "/v1/public/phone-proof/verify"
    ) {
      await new Promise((resolve) => setTimeout(resolve, 650));
      const r = await w.call(url.pathname.slice(3), {
        token,
        body: req.postDataJSON(),
      });
      console.log(req.postDataJSON().action || "verify", r.status);
      if (r.json.pass) pass = r.json.pass;
      await route.fulfill({ status: r.status, json: r.json });
      return;
    }
    if (url.origin !== origin || url.pathname.startsWith("/v1/"))
      return route.abort();
    await route.continue();
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  page.on("pageerror", (e) => console.error(e.message));
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  const capture = async (name: string) => {
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
    if (process.env.CAPTURE_DIR)
      await page.locator("main.celebrations").screenshot({
        style: "nextjs-portal{display:none!important}",
        path: process.env.CAPTURE_DIR + "/" + name + ".png",
        animations: "disabled",
      });
  };
  try {
    await page.goto(origin + "/guest/celebration?party=" + id, {
      waitUntil: "load",
    });
    await page.waitForTimeout(1200);
    await page.getByLabel("Invited phone number").fill(phone);
    await button("Request code");
    await page.getByLabel("Six-digit code").waitFor();
    const code = String(
      (
        await w.client.execute(
          "SELECT message FROM celebration_outbox ORDER BY id DESC LIMIT 1",
        )
      ).rows[0]!.message,
    );
    await page.getByLabel("Six-digit code").fill(code);
    await button("Verify number");
    await page.getByText("Garden Pavilion, Entebbe").waitFor();
    await capture("rsvp");
    await button("I’m coming");
    await button("Show my pass");
    await page.getByAltText("Live invitation pass").waitFor();
    await capture("pass");
    assert.equal((await act(owner, "scan", { pass })).result, "Valid");
    assert.equal(
      (await act(owner, "scan", { pass })).result,
      "Already checked in",
    );
    console.log(
      "Verified browser guest, RSVP and one admission without payment",
    );
    token = guest;
    await page.goto(origin + "/guest/celebration?card=" + birthday);
    await page.getByText("Happy birthday, Amina!").waitFor();
    assert.equal(await page.getByText("Pledge now, pay later").count(), 0);
    await capture("birthday");
    await page.emulateMedia({ colorScheme: "dark" });
    await page.addInitScript(() =>
      window.localStorage.setItem("peebee-theme", "dark"),
    );
    await page.goto(origin + "/guest/celebration?card=" + id);
    await page.getByText("Pledge now, pay later").click();
    await page.getByLabel("Pledge in UGX").fill("100000");
    await button("Make private pledge");
    await page.getByText(/Your open pledge/).waitFor();
    await page.getByLabel("Payment in UGX").fill("40000");
    await button("Pay installment · Sandbox");
    await page.getByRole("button", { name: "Check payment status" }).waitFor();
    await capture("pending");
    await change(id, async (c) => {
      const g = c.gifts[0];
      assert.ok(g);
      g.started -= 10000;
      while (
        mockCheckStatus(g.id, new Date(g.started).toISOString()) !== "SUCCEEDED"
      )
        g.id += "a";
    });
    await reconcile(id);
    await button("Check payment status");
    await page.getByText(/Your open pledge.*60,000/).waitFor();
    await capture("wedding");
    token = partner;
    await page.reload();
    await page.getByText(/Outstanding pledges.*60,000/).waitFor();
    await page.getByText(/Received.*40,000/).waitFor();
    await capture("hosts");
    console.log("Birthday isolated, wedding partial payment leaves UGX 60,000");
  } catch (e) {
    console.error((await page.locator("body").innerText()).slice(0, 600));
    throw e;
  }
} finally {
  await browser.close();
}
