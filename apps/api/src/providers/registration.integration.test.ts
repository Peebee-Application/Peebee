import assert from "node:assert/strict";
import test from "node:test";
import { isRiderProfileComplete } from "@peebee/shared";
import { setup } from "../channels/test-harness.js";
import { setD1Binding } from "../db/client.js";
import { setR2Binding } from "../storage/r2.js";
import { getCarSettings, setCarSettings, setSetting } from "../lib/settings.js";
import { setWorkSettings } from "../work/settings.js";
import { enroll, enrollmentSchema } from "../onboarding/service.js";

test("provider applications reach the directory and respect service approval", async t => {
  const db = await setup({ sandbox: false });
  const previousEnvironment = process.env.ENVIRONMENT;
  const previousResendKey = process.env.RESEND_API_KEY;
  delete process.env.RESEND_API_KEY;
  process.env.ENVIRONMENT = "development";
  try {
    const admin = await db.mkUser("provider_test_admin", "admin");
    await setSetting("provider_app_enabled", "1");
    await setCarSettings({ ...await getCarSettings(), enabled: true });
    await db.configure(admin, { enabled: true });
    await setWorkSettings({ enabled: true, requireApproval: true });
    const call = async (path: string, options: Parameters<typeof db.call>[1], expected = 200) => {
      const response = await db.call(path, options);
      assert.equal(response.status, expected, path + " " + response.text);
      return response.json;
    };
    const password = "LocalFixtureOnly2026!";
    let nextAddress = 10;
    const register = async (kind: string) => {
      const email = kind + "@provider-test.invalid";
      const signedUp = await call("/auth/register", { headers: { "cf-connecting-ip": "192.0.2." + nextAddress++ }, body: { name: "Test " + kind, email, password, role: "customer" } }, 201);
      const session = await call("/auth/login", { body: { identifier: email, password, role: "customer" } });
      assert.equal(session.user.id, signedUp.user.id);
      const token: string = session.token;
      await call("/auth/verify/confirm", { token, body: { channel: "email", code: signedUp.verifyDevCode } });
      const scoped = await call("/providers/session", { token, body: { role: "customer" } });
      return { id: String(session.user.id), token: String(scoped.token) };
    };
    const directory = (token: string) => call("/providers/accounts", { token });
    const status = async (token: string, type: string, id: string, want: string, membership?: string) => {
      const { accounts } = await directory(token);
      const match = accounts.find((a: {type: string; id: string; membership: string}) => a.type === type && a.id === id && (!membership || a.membership === membership));
      assert.equal(match?.status, want, JSON.stringify(accounts));
    };
    const merchantApplication = async (token: string, displayName: string) => {
      const category = (await db.client.execute("SELECT id FROM merchant_categories WHERE active=1 LIMIT 1")).rows[0]!;
      const { merchant } = await call("/merchants/apply", { token, body: { legalName: displayName, displayName, outletName: displayName, categoryId: category.id, lat: 0.3, lng: 32.6 } }, 201);
      return merchant;
    };
    const activateMerchant = async (token: string, id: string) => {
      for (const type of ["owner-id", "business-registration"]) {
        await call("/merchants/" + id + "/kyc-documents/" + type, { token, form: db.picture() });
      }
      await call("/merchants/" + id + "/kyc", { token, body: { registrationNumber: "TEST-REG", taxId: "TEST-TAX", declarationAccepted: true } });
      await call("/admin/merchants/" + id + "/status", { token: admin, body: { status: "active" } });
    };
    await t.test("Merchant application, documents and approval", async () => {
      const { token } = await register("merchant");
      const { id, status: initial } = await merchantApplication(token, "Fixture Market");
      await status(token, "merchant", id, initial);
      await call("/admin/merchants/" + id + "/status", { token: admin, body: { status: "active" } }, 409);
      await activateMerchant(token, id);
      await status(token, "merchant", id, "active");
    });
    await t.test("Food business application and approval", async () => {
      const { token } = await register("food");
      const { restaurant } = await call("/restaurants/apply", { token, body: { name: "Fixture Kitchen", businessType: "kitchen", lat: 0.3, lng: 32.6 } }, 201);
      await status(token, "food", restaurant.id, "pending_approval");
      await call("/admin/restaurants/" + restaurant.id + "/status", { token: admin, body: { status: "active" } });
      await status(token, "food", restaurant.id, "active");
    });
    await t.test("Boda profile activation, application, upload and review", async () => {
      const fresh = await register("rider");
      await call("/providers/session", { token: fresh.token, body: { role: "rider" } }, 409);
      await call("/auth/profiles/activate", { token: fresh.token, body: { role: "rider", consent: true } });
      const { token } = await call("/providers/session", { token: fresh.token, body: { role: "rider" } });
      await call("/riders/apply", { token, body: {
        firstName: "Fixture", lastName: "Rider", area: "Kampala", vehicleInfo: "Test motorcycle",
        stageName: "Fixture Stage", stageAddress: "Fixture Road", homeAddress: "Fixture Home",
        stageLat: 0.3, stageLng: 32.6, stageChairmanName: "Test Chair", stageChairmanContact: "+256700000191",
        emergencyContactName: "Test Contact", emergencyContactPhone: "+256700000192",
      } });
      await call("/riders/id-document", { token, form: db.picture() });
      await call("/riders/profile-photo", { token, form: db.picture() });
      assert.ok(isRiderProfileComplete((await call("/riders/me", { token })).rider));
      await status(fresh.token, "rider", fresh.id, "pending_verification");
      await call("/admin/riders/" + fresh.id + "/verify", { token: admin, body: { verified: true } });
      await status(fresh.token, "rider", fresh.id, "verified");
    });
    await t.test("Car owner and driver applications are independent", async () => {
      const { id, token } = await register("car");
      for (const role of ["owner", "driver"]) {
        await call("/car/partner/apply", { token, body: { as: role, licenceExpiry: "2035-01-01" } }, 201);
        await status(token, "car", id, "pending", role);
      }
      for (const kind of ["national_id", "licence"]) {
        const form = db.picture();
        form.set("kind", kind);
        await call("/car/partner/documents", { token, form }, 201);
      }
      await call("/admin/car/partners/" + id + "/decision", { token: admin, body: { role: "owner", status: "approved" } });
      await status(token, "car", id, "approved", "owner");
      await status(token, "car", id, "pending", "driver");
      await call("/admin/car/partners/" + id + "/decision", { token: admin, body: { role: "driver", status: "approved" } });
      await status(token, "car", id, "approved", "driver");
    });
    await t.test("Work provider application and approval", async () => {
      const { token } = await register("work");
      const { provider } = await call("/work/provider/register", { token, body: {
        kind: "individual", displayName: "Fixture Work", serviceIds: ["wsv_fix_plumbing"],
        baseArea: "Kampala", idType: "national_id", idNumber: "TEST-ID-0123", experienceYears: 3,
      } }, 201);
      await status(token, "work", provider.id, provider.status);
      await call("/work/admin/providers/" + provider.id + "/approve", { token: admin, body: {} });
      const { provider: approved } = await call("/work/provider/me", { token });
      assert.notEqual(approved.status, provider.status);
      await status(token, "work", provider.id, approved.status);
    });
    await t.test("Learn school creation", async () => {
      const { token } = await register("learn");
      const { school } = await call("/education/studio/schools", { token, body: { name: "Fixture School", kind: "school", streams: ["foundations"] } }, 201);
      await status(token, "learn", school.id, school.status);
    });
    await t.test("Fuel station provisioning and manager login", async () => {
      const email = "station@provider-test.invalid";
      await enroll(enrollmentSchema.parse({ requestId: crypto.randomUUID(), accountType: "gas",
        name: "Fixture Fuel Manager", email, consent: true, profile: { stationBrand: "Fixture Fuel", managerPin: "5678" } }), "provider_test_admin");
      const manager = (await db.client.execute({ sql: "SELECT m.* FROM fuel_station_managers m JOIN users u ON u.id=m.user_id WHERE u.email=?", args: [email] })).rows[0]!;
      const gas = await call("/gas/manager/login", { body: { code: manager.manager_code, pin: "5678" } });
      await call("/gas/manager/me", { token: gas.token });
    });
    await t.test("Fuel station staff can provision an already-registered provider", async () => {
      const { id: userId, token } = await register("existing-fuel");
      const body = { requestId: crypto.randomUUID(), accountType: "gas", name: "Existing Fixture Manager",
        email: "existing-fuel@provider-test.invalid", consent: true, existingFuelAccount: true,
        profile: { stationBrand: "Existing Fixture Fuel", outletName: "Fixture Flagship" } };
      await call("/sales/onboarding", { token, body }, 403);
      await call("/sales/onboarding", { token: admin, body: { ...body, email: "unregistered@provider-test.invalid" } }, 409);
      const unverified = await call("/auth/register", {
        headers: { "cf-connecting-ip": "192.0.2.99" },
        body: { name: "Unverified manager", email: "unverified-fuel@provider-test.invalid", password },
      }, 201);
      await call("/sales/onboarding", { token: admin, body: { ...body, email: unverified.user.email } }, 409);
      const created = await call("/sales/onboarding", { token: admin, body }, 201);
      assert.equal(created.linkedExisting, true);
      assert.equal((await call("/sales/onboarding", { token: admin, body })).id, created.id);
      const account = (await directory(token)).accounts.find((a: {id: string}) => a.id === created.id);
      assert.equal(account?.type, "gas");
      assert.equal(account?.membership, "manager");
      const session = await call("/providers/fuel/session", { token, body: { accountId: created.id, kind: "manager" } });
      await call("/gas/manager/me", { token: session.token });
      await call("/providers/fuel/session", { token: unverified.token, body: { accountId: created.id, kind: "manager" } }, 403);
      assert.equal((await call("/auth/login", { body: { identifier: body.email, password, role: "customer" } })).user.id, userId);
    });
    await t.test("Pharmacy requires a linked store and staff licence approval", async () => {
      const { token } = await register("pharmacy");
      const merchant = await merchantApplication(token, "Fixture Pharmacy");
      const { store } = await call("/merchants/me/store", { token, body: { name: "Fixture Pharmacy", category: "stores" } });
      assert.equal(store.merchant_id, merchant.id);
      assert.ok(!(await directory(token)).accounts.some((a: {type: string}) => a.type === "pharmacy"));
      await call("/pharmacy/me", { token }, 403);
      await call("/pharmacy/admin/pharmacies/" + store.id + "/approve", { token: admin, body: { licenceNumber: "TEST-LICENCE" } });
      await status(token, "pharmacy", store.id, "pending_business_activation");
      await call("/pharmacy/me", { token }, 403);
      await activateMerchant(token, merchant.id);
      await status(token, "pharmacy", store.id, "approved");
      assert.equal((await call("/pharmacy/me", { token })).pharmacy.id, store.id);
    });
    await t.test("Creator Studio opens a channel for the signed-in provider", async () => {
      const { token } = await register("studio");
      const { channel } = await call("/channels", { token, body: { handle: "providerteststudio", displayName: "Provider Test Studio", ageConfirmed: true } }, 201);
      await status(token, "studio", channel.id, "active");
    });
  } finally {
    if (previousEnvironment === undefined) delete process.env.ENVIRONMENT;
    else process.env.ENVIRONMENT = previousEnvironment;
    if (previousResendKey !== undefined) process.env.RESEND_API_KEY = previousResendKey;
    setD1Binding(undefined);
    setR2Binding(undefined);
    db.client.close();
  }
});
