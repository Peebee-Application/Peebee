import { simulate } from "./hooks.js";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { createClient, type InArgs } from "@libsql/client/node";
import { Hono } from "hono";

import { signToken } from "../auth/jwt.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";

import { resetSchemaCache } from "../lib/schema.js";
import { invalidateSettingsCache, setSetting } from "../lib/settings.js";
import { sweepSpaces } from "./scheduled.js";
import { spacesRoutes } from "./routes.js";
import { spacesDefaults } from "@peebee/shared";
test("Verification, booking and custody boundaries", async () => {
  process.env.JWT_SECRET = "test-stay-only-local-signing-secret";
  const client = createClient({ url: "file::memory:" });
  const folder = new URL("../db/migrations/", import.meta.url);
  try {
    for (const file of readdirSync(folder)
      .filter((f) => f.endsWith(".sql"))
      .sort()) {
      for (const sql of splitSqlStatements(readFileSync(new URL(file, folder), "utf8"))) await client.execute(sql);
    }
    setD1Binding({
      prepare(sql: string) {
        return {
          bind(...args: unknown[]) {
            return {
              sql,
              args,
              async all() {
                const result = await client.execute({ sql, args: args as InArgs });
                return {
                  results: result.rows,
                  success: true,
                  meta: { changes: result.rowsAffected, last_row_id: 0 },
                };
              },
            };
          },
        };
      },
      async batch(statements: { sql: string; args: InArgs }[]) {
        const results = await client.batch(statements, "write");
        return results.map((result) => ({
          results: result.rows,
          success: true,
          meta: { changes: result.rowsAffected, last_row_id: 0 },
        }));
      },
    } as unknown as D1Database);
    resetSchemaCache();
    invalidateSettingsCache();
    await client.execute(
      "INSERT INTO users (id,phone,name,password_hash,role,admin_role) VALUES ('host','stay-host','Host','h','customer',NULL),('other','stay-other','Other','h','customer',NULL),('rival','stay-rival','Rival','h','customer',NULL),('admin','stay-admin','Admin','h','admin','super_admin')",
    );
    const [host, other, admin, rival] = await Promise.all([
      signToken({ sub: "host", role: "customer" }),
      signToken({ sub: "other", role: "customer" }),
      signToken({ sub: "admin", role: "admin" }),
      signToken({ sub: "rival", role: "customer" }),
    ]);
    const app = new Hono().route("/v1/spaces", spacesRoutes);
    const call = (path: string, method = "GET", token?: string, body?: unknown) =>
      app.request(`/v1/spaces${path}`, {
        method,
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), "Content-Type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });

    await setSetting("platform_environment", "sandbox");
    await setSetting("spaces_config", JSON.stringify({ ...spacesDefaults, enabled: true, sandboxPayment: true }));
    const image = "data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";
    const photo = await (await call("/media", "POST", host, { image })).json();
    assert.ok(photo.id);
    const data = {
      title: "Cold store",
      description: "Near market",
      photos: "Outside:" + photo.id,
      house_rules: "Clean",
      district: "Wakiso",
      division: "Central",
      parish: "Hill",
      zone: "Town",
      public_radius_meters: "500",
      power_tier: "standby_generator",
      internet_tier: "Fibre",
      water_reserve: "Tank",
      security_tier: "Guard",
      pricing_currency: "UGX",
      is_efris_ready: "yes",
      rate: "5000",
      environment: "freezer",
      unit: "week",
      capacity_unit: "crate_box",
      capacity: "10",
      temperature_range: "Below zero",
      monitoring: "Daily",
      security_24h: "yes",
      cctv: "yes",
      locks: "Key",
      access_hours: "Daytime",
    };
    const doc = await (await call("/media", "POST", host, { image, document: true })).json();
    assert.equal((await call("/media/" + doc.id)).status, 404);
    const privateData = {
      owner_type: "individual",
      phone: "+256777777777",
      email: "example@example.org",
      exact_lat: "1.234",
      exact_lng: "32",
      access_notes: "Private gate",
      plot_unit: "Secret plot",
      legal_name: "Owner",
      identity_reference: doc.id,
      ownership_proof: doc.id,
      bank_account: "privateToken",
      manager_id: "rival",
    };
    const submission = { data, privateData, cluster: "storage" };
    const post = (path: string, token: string, body: unknown) => call(path, "POST", token, body);
    const draft = await post("", host, { ...submission, draft: true });
    assert.equal(draft.status, 200);
    assert.equal((await (await call("/mine", "GET", host)).json())[0].status, "draft");
    const submitted = await post("", host, submission);
    assert.equal(submitted.status, 200);
    const { id } = await submitted.json();
    const listings = async () => (await call("?cluster=storage")).json();
    assert.deepEqual(await listings(), []);
    const review = "/admin/" + id;
    assert.equal((await post(review, other, { decision: "review", revision: 0, evidence: {} })).status, 403);
    assert.equal((await post(review, admin, { decision: "review", revision: 0, evidence: {} })).status, 200);
    const evidence = {
      independent_phone: "+256777777777",
      ownership: "yes",
      authorized: "yes",
      available_and_price: "yes",
      payout_match: "yes",
      nira_id_check_status: "passed",
      ursb_company_check_status: "not_applicable",
      mlhud_ugnlis_title_check: "not_applicable",
      proprietor_match: "not_applicable",
      caveats: "none",
      utb_licence_status: "not_applicable",
      trading_licence: "ok",
      physical_site_verification_status: "passed",
      notes: "called",
      off_platform_collection: "no",
    };
    assert.equal((await post(review, admin, { decision: "approve", revision: 1, evidence })).status, 200);
    const publicRows = await listings();
    assert.equal(publicRows.length, 1);
    assert.doesNotMatch(JSON.stringify(publicRows), /Secret|privateToken|exact_lat|777777/);
    const request = {
      space: id,
      kind: "booking",
      start: "2035-04-05T12:00",
      units: 2,
      quantity: 6,
      category: "fish",
      permitted: "yes",
    };
    assert.equal((await post("/bookings", other, { ...request, category: "flammable" })).status, 400);
    const booking = (await (await post("/bookings", other, request)).json()).id;
    assert.ok(booking);
    const act = (token: string, kind: string, payload = {}) =>
      post("/bookings/" + booking, token, { kind, payload });
    const bookings = async (token: string) => (await call("/bookings", "GET", token)).json();
    assert.deepEqual(await bookings(rival), []);
    assert.equal((await bookings(other))[0].access, undefined);
    assert.equal((await act(other, "chat", { message: "call me on +256 713-123-456" })).status, 409);
    assert.equal((await act(other, "support", { message: "Check this booking" })).status, 200);
    const ticket = (await (await call("/support", "GET", admin)).json())[0];
    assert.equal((await post("/support/" + ticket.id, admin, { message: "Checked" })).status, 200);
    assert.doesNotMatch(JSON.stringify(await bookings(host)), /Checked|Check this booking/);
    assert.equal((await act(host, "accept")).status, 200);
    assert.equal((await act(other, "pay", { method: "Bank EFT" })).status, 200);
    assert.equal((await bookings(other))[0].access.exact_lat, "1.234");
    assert.doesNotMatch(JSON.stringify(await bookings(rival)), /privateToken|total|payment/);
    assert.equal((await post("/bookings", other, request)).status, 409);
    assert.equal((await post("/bookings", other, { ...request, quantity: 4 })).status, 200);
    assert.equal((await call("/bookings", "GET", admin)).status, 200);
    assert.deepEqual(await bookings(admin), []);
    assert.equal((await act(other, "extension", { units: "1" })).status, 200);
    const extension = (await bookings(other))
      .find((b: { id: string }) => b.id === booking)
      .events.find((e: { kind: string }) => e.kind === "extension");
    const supplement = { event: extension.id, method: "Bank EFT" };
    assert.equal((await act(other, "settle", supplement)).status, 409);
    assert.equal((await act(host, "approve_extension", { event: extension.id })).status, 200);
    assert.equal((await act(other, "settle", supplement)).status, 200);
    assert.equal((await act(other, "settle", supplement)).status, 409);
    const handover = await (await post("/media", rival, { image, booking })).json();
    assert.equal(
      (await act(rival, "intake", { photo: handover.id, count: "6", temperature: "cold", condition: "clean" }))
        .status,
      200,
    );
    const event = (await bookings(rival))[0].events[0].id;
    assert.equal((await act(host, "confirm", { event })).status, 409);
    assert.equal((await act(other, "confirm", { event })).status, 200);
    assert.equal((await act(other, "report", { message: "Incorrect location" })).status, 200);
    assert.deepEqual(await listings(), []);
    const {
      title,
      description,
      photos,
      house_rules,
      district,
      division,
      parish,
      zone,
      public_radius_meters,
      power_tier,
      internet_tier,
      water_reserve,
      security_tier,
      pricing_currency,
      is_efris_ready,
      rate,
    } = data;
    const base = {
      title,
      description,
      photos,
      house_rules,
      district,
      division,
      parish,
      zone,
      public_radius_meters,
      power_tier,
      internet_tier,
      water_reserve,
      security_tier,
      pricing_currency,
      is_efris_ready,
      rate,
    };
    async function approve(cluster: string, fields: Record<string, string>) {
      const res = await post("", host, { cluster, privateData, data: { ...base, ...fields } });
      assert.equal(res.status, 200);
      const { id } = await res.json();
      assert.equal(
        (await post("/admin/" + id, admin, { decision: "review", revision: 0, evidence: {} })).status,
        200,
      );
      assert.equal(
        (await post("/admin/" + id, admin, { decision: "approve", revision: 1, evidence })).status,
        200,
      );
      return id;
    }
    const home = await approve("homes", {
      furnishing: "semi_furnished",
      sleeping: "frame_only",
      kitchen: "gas_only",
      bath: "fixtures_only",
      bulky_inventory: "Bed frame",
      tenant_brings: "Bedding",
      yaka: "shared_prepaid",
      water_billing: "metered",
      garbage_security: "included",
      internet: "fibre_ready_tenant_activates",
      cleaning: "tenant",
      move_out_cleaning: "0",
      minimum_months: "3",
      deposit: "2000",
    });
    const lease = { space: home, kind: "booking", start: "2035-01-31T10:00", units: 3, kit: "cutlery" };
    assert.equal((await post("/bookings", other, { ...lease, units: 1 })).status, 400);
    const leaseId = (await (await post("/bookings", other, lease)).json()).id;
    assert.equal((await bookings(other))[0].detail.total, "7000");
    assert.equal((await post("/bookings/" + leaseId, host, { kind: "accept", payload: {} })).status, 200);
    assert.equal(
      (await post("/bookings/" + leaseId, other, { kind: "pay", payload: { method: "MTN MoMo" } })).status,
      200,
    );
    const now = Date.parse("2035-02-27T00:00:00Z");
    await sweepSpaces(now);
    await sweepSpaces(now);
    assert.equal(
      (await bookings(other))[0].events.filter((e: { kind: string }) => e.kind === "rent_invoice").length,
      1,
    );
    const office = await approve("offices", {
      format: "meeting_room",
      unit: "half_day",
      sqm: "25",
      seats: "8",
      fibre_mbps: "100",
      cooling: "air_conditioned",
      security_24h: "yes",
      access_hours: "Daytime",
      parking_slots: "2",
      projector: "500",
      refreshments: "1000",
      extra_hour: "100",
    });
    assert.equal(
      (
        await post("/bookings", other, {
          space: office,
          kind: "booking",
          start: "2035-02-10T10:00",
          units: 2,
          projector: "yes",
          extra: 1,
          company: "Company",
          tin: "123456789",
        })
      ).status,
      200,
    );
    const invoice = (await bookings(other))[0];
    assert.equal(invoice.detail.total, "10600");
    assert.equal(invoice.ends - invoice.starts, 9 * 3600000);
  } finally {
    setD1Binding(undefined);
    resetSchemaCache();
    invalidateSettingsCache();
    client.close();
  }
});

test("Only definite unavailability permits aggregator failover", async () => {
  const intent = { reference: "test", method: "Airtel Money", amount: 500, currency: "UGX" };
  for (const result of ["unavailable", "unknown", "declined"] as const) {
    const output = await simulate(intent, [
      { rail: "Flutterwave", authorize: async () => result },
      { rail: "Pesapal 3.0", authorize: async () => "simulated" },
    ]);
    assert.equal(output.rail, result === "unavailable" ? "Pesapal 3.0" : "Flutterwave");
  }
});
