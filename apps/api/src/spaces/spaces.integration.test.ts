import { workRoutes } from "../work/routes.js";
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
    assert.equal((await call("/media","POST",host,{image:image+"AAAA"})).status,400,"trailing image bytes rejected");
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
    assert.equal((await bookings(other))[0].access, undefined, "future access stays private");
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
    assert.equal((await act(rival, "intake", {photo:handover.id,count:"6",temperature:"cold",condition:"clean"})).status,409,"future intake blocked");
    await client.execute({sql:"UPDATE space_bookings SET starts=? WHERE id=?",args:[Date.now()-1000,booking]});
    assert.equal((await bookings(other)).find((b: {id:string})=>b.id===booking).access.exact_lat,"1.234");
    assert.equal((await act(rival,"intake",{photo:handover.id,count:"999",temperature:"cold",condition:"clean"})).status,409);

    assert.equal(
      (await act(rival, "intake", { photo: handover.id, count: "6", temperature: "cold", condition: "clean" }))
        .status,
      200,
    );
    const event = (await bookings(rival))[0].events[0].id;
    assert.equal((await act(host, "confirm", { event })).status, 409);
    assert.equal((await act(other, "confirm", { event })).status, 200);
    await client.execute("INSERT OR IGNORE INTO personal_wallets(user_id) VALUES ('other')");
    await client.execute("UPDATE users SET wallet_balance_sandbox=50000 WHERE id='other'");
    await setSetting(
      "spaces_config",
      JSON.stringify({
        ...spacesDefaults,
        enabled: true,
        sandboxPayment: true,
        pickupServiceId: "wsv_clean_house_standard",
      }),
    );
    const work = new Hono().route("/v1/work", workRoutes);
    const pickup = (destination: string, expectedCharge: number) =>
      work.request("/v1/work/jobs", {
        method: "POST",
        headers: { Authorization: "Bearer " + other, "Content-Type": "application/json" },
        body: JSON.stringify({
          serviceId: "wsv_clean_house_standard",
          address: "Storage pickup",
          spacePickup: { booking, destination, expectedCharge },
        }),
      });
    assert.equal((await pickup("Call 0700000000", 35000)).status, 409);
    assert.equal((await pickup("Town", 1)).status, 409);
    const created = await pickup("Town", 35000);
    const job = await created.json();
    assert.equal(created.status, 201, JSON.stringify(job));
    assert.equal((await (await pickup("Town", 35000)).json()).job.id, job.job.id);
    assert.equal(
      (await client.execute("SELECT wallet_balance_sandbox FROM users WHERE id='other'")).rows[0]
        .wallet_balance_sandbox,
      15000,
    );
    assert.equal(
      (await bookings(other)).find((b: { id: string }) => b.id === booking).detail.pickup_job,
      job.job.id,
    );
    assert.equal((await act(rival,"release",{photo:handover.id,count:"6",temperature:"cold",condition:"clean"})).status,409,"cannot release goods while linked Work pickup is active");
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
    const homeFields = {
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
    };
    const home = await approve("homes", homeFields);
    const lease = { space: home, kind: "booking", start: "2035-01-31T10:00", units: 3, kit: "cutlery" };
    assert.equal((await post("/bookings", other, { ...lease, units: 1 })).status, 400);
    const retryLease = { ...lease, requestKey: "bf079fef-7698-4f5c-8550-af55bbb2cd1a" };
    const requestResults = await Promise.all([post("/bookings", other, retryLease), post("/bookings", other, retryLease)]);
    assert.ok(requestResults.every(response => response.ok));
    const [leaseId, duplicateId] = await Promise.all(requestResults.map(async response => (await response.json()).id));
    assert.equal(duplicateId, leaseId);
    assert.equal((await post("/bookings", other, { ...retryLease, units: 4 })).status, 409);
    const requests = (await bookings(other)).filter((row: { id: string }) => row.id === leaseId);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].detail.booking_request_fingerprint, undefined);
    assert.equal(requests[0].detail.total, "7000");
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
    // Exercise the production branch against isolated SQLite balances, never a real provider.
    await setSetting("platform_environment", "live");
    await setSetting("spaces_config", JSON.stringify({ ...spacesDefaults, enabled: true, feeBps: 500 }));
    await client.execute("INSERT OR IGNORE INTO personal_wallets(user_id) VALUES ('other'),('host')");
    await client.execute("UPDATE users SET wallet_balance=20000 WHERE id='other'");
    await client.execute("UPDATE space_media SET environment='live'");
    assert.equal((await post("/media",other,{image,booking})).status,404,"live upload cannot link to a sandbox booking");
    assert.equal(await (await call("/media/"+handover.id+"/private","GET",other)).json(),null,"wrong-world media cannot be read even if its media row is incorrectly labelled live");
    const usd = await approve("homes", { ...homeFields, pricing_currency: "USD" });
    assert.equal((await post("/bookings", other, { ...lease, space: usd })).status, 409);
    await setSetting(
      "spaces_config",
      JSON.stringify({ ...spacesDefaults, enabled: true, feeBps: 500, ugxPerUsd: 3600 }),
    );
    assert.equal((await post("/bookings", other, { ...lease, space: usd })).status, 200);
    assert.equal((await bookings(other))[0].detail.total, "25200000");
    const liveHome = await approve("homes", homeFields);
    const liveLease = async (start: string) => {
      const response = await post("/bookings", other, { ...lease, space: liveHome, start });
      assert.equal(response.status, 200);
      const { id } = await response.json();
      assert.equal((await post("/bookings/" + id, host, { kind: "accept", payload: {} })).status, 200);
      return id;
    };
    const booked = await liveLease("2036-01-01T11:00");
    const conflict = await liveLease("2036-02-01T11:00");
    const path = "/checkout/" + booked;
    const pay = { item: "initial", amount: 7000 };
    const balance = async (id: string) =>
      (await client.execute({ sql: "SELECT wallet_balance FROM users WHERE id=?", args: [id] })).rows[0]
        .wallet_balance;
    assert.equal((await call(path, "GET", host)).status, 409);
    assert.equal((await post(path, rival, pay)).status, 409);
    assert.equal((await post(path, other, { ...pay, amount: 1 })).status, 409);
    await client.execute("UPDATE users SET primary_wallet_frozen_at=CURRENT_TIMESTAMP WHERE id='other'");
    assert.equal((await post(path, other, pay)).status, 409);
    await client.execute("UPDATE users SET primary_wallet_frozen_at=NULL WHERE id='other'");
    assert.equal((await post(path, other, pay)).status, 200);
    assert.equal((await post(path, other, pay)).status, 200);
    assert.equal((await post(path, other, {...pay,amount:1})).status,409);
    assert.equal((await post("/checkout/" + conflict, other, pay)).status, 409);
    assert.equal(await balance("other"), 13000);
    const receipt = "receipt_" + booked;
    const resolve = (who: string, action: string) => post(path + "/resolve", who, { receipt, action });
    assert.equal((await resolve(rival, "release")).status, 404);
    assert.equal((await resolve(host, "release")).status, 404);
    assert.equal((await resolve(other, "release")).status, 409);
    await client.execute({
      sql: "UPDATE space_bookings SET starts=? WHERE id=?",
      args: [Date.now() - 1000, booked],
    });
    assert.equal((await resolve(other, "release")).status, 409, "time alone does not prove delivery");
    const movePhoto = (await (await post("/media",host,{image,booking:booked})).json()).id;
    const move = (token:string,kind:string,payload:unknown) => post("/bookings/"+booked,token,{kind,payload});
    assert.equal((await move(host,"intake",{photo:movePhoto,inventory:"Bed frame",yaka:"1",water:"1"})).status,200);
    const moveEvent = (await bookings(other)).find((b:{id:string})=>b.id===booked).events.find((e:{kind:string})=>e.kind==="intake");
    assert.equal((await move(other,"confirm",{event:moveEvent.id})).status,200);
    assert.equal((await move(other,"support",{message:"Check rent receipt"})).status,200);
    assert.equal((await resolve(other,"release")).status,409);
    const rentTicket=(await (await call("/support","GET",admin)).json())[0];
    assert.equal((await post("/support/"+rentTicket.id,admin,{message:"Resolved with evidence"})).status,200);
    assert.equal((await resolve(other, "release")).status, 200);
    assert.equal((await resolve(other, "release")).status, 200);
    assert.equal((await resolve(host, "refund")).status, 409);
    assert.equal(await balance("host"), 4750);
    assert.equal((await resolve(host, "return_deposit")).status, 200);
    assert.equal(await balance("other"), 15000);
    assert.equal(
      (await client.execute("SELECT COUNT(*) n FROM wallet_ledger WHERE environment='live'")).rows[0].n,
      3,
    );
    const cancelled = await liveLease("2037-01-01T11:00");
    const refundPath = "/checkout/" + cancelled;
    assert.equal((await post(refundPath, other, pay)).status, 200);
    const reverse = (action: string) =>
      post(refundPath + "/resolve", host, { receipt: "receipt_" + cancelled, action });
    assert.equal((await reverse("refund")).status, 409);
    await setSetting("spaces_config",JSON.stringify({...spacesDefaults,enabled:false,feeBps:500}));
    assert.equal((await call("?cluster=homes")).status,503);
    assert.equal((await post("/bookings",other,{...lease,space:liveHome})).status,503);
    assert.equal((await call("/bookings","GET",other)).status,200);
    assert.equal((await (await call(refundPath,"GET",other)).json()).paid,true);
    assert.equal((await reverse("return_deposit")).status, 200);
    assert.equal((await reverse("refund")).status, 200);
    assert.equal((await bookings(other))[0].status, "cancelled");
    assert.equal(await balance("other"), 15000);
    assert.equal((await client.execute("SELECT sum(amount) n FROM ledger_entries")).rows[0].n, 0);
    assert.equal(
      (
        await client.execute(
          "SELECT sum(amount) n FROM ledger_entries e JOIN ledger_accounts a ON a.id=e.account_id WHERE a.purpose='service_escrow'",
        )
      ).rows[0].n,
      0,
    );
    await setSetting("spaces_config",JSON.stringify({...spacesDefaults,enabled:true,feeBps:500}));
    await client.execute("UPDATE users SET wallet_balance=200000 WHERE id='other'");
    const adjustment=await liveLease("2038-01-01T12:00");
    const adjust=(token:string,kind:string,payload:unknown={})=>post("/bookings/"+adjustment,token,{kind,payload});
    const adjustResolution=(action:string)=>post("/checkout/"+adjustment+"/resolve",host,{receipt:"receipt_"+adjustment,action});
    assert.equal((await post("/checkout/"+adjustment,other,pay)).status,200);
    await client.execute({sql:"UPDATE space_bookings SET starts=? WHERE id=?",args:[Date.now()-1000,adjustment]});
    const homePhoto=(await (await post("/media",host,{image,booking:adjustment})).json()).id;
    const homeEvidence={photo:homePhoto,inventory:"Bed frame",yaka:"1",water:"1"};
    assert.equal((await adjust(host,"intake",homeEvidence)).status,200);
    const homeIntake=(await bookings(other)).find((b:{id:string})=>b.id===adjustment).events.find((e:{kind:string})=>e.kind==="intake");
    assert.equal((await adjust(other,"confirm",{event:homeIntake.id})).status,200);
    assert.equal((await adjustResolution("refund")).status,200);
    assert.equal((await adjustResolution("return_deposit")).status,200);
    const activeTenant=(await bookings(other)).find((b:{id:string})=>b.id===adjustment);
    assert.equal(activeTenant.status,"confirmed","financial refund alone must not evict tenant");
    assert.equal(activeTenant.initialPaymentRefunded,true);
    assert.equal(activeTenant.occupancyStatus,"in_possession");
    assert.equal((await adjust(other,"close")).status,409);
    assert.equal((await adjust(host,"release",homeEvidence)).status,200);
    const homeRelease=(await bookings(other)).find((b:{id:string})=>b.id===adjustment).events.find((e:{kind:string})=>e.kind==="release");
    assert.equal((await adjust(other,"confirm",{event:homeRelease.id})).status,200);
    assert.equal((await adjust(other,"close")).status,200);
    assert.equal((await bookings(other)).find((b:{id:string})=>b.id===adjustment).access,undefined);
    assert.equal(await balance("other"),200000);
    const liveOffice=await approve("offices",{
      format:"meeting_room",unit:"half_day",sqm:"25",seats:"8",fibre_mbps:"100",cooling:"air_conditioned",
      security_24h:"yes",access_hours:"Daytime",parking_slots:"2",projector:"500",refreshments:"1000",extra_hour:"100"
    });
    const officeResponse=await post("/bookings",other,{space:liveOffice,kind:"booking",start:"2038-03-01T12:00",units:2,projector:"yes",extra:1});
    assert.equal(officeResponse.status,200);
    const officeId=(await officeResponse.json()).id;
    assert.equal((await post("/bookings/"+officeId,host,{kind:"accept",payload:{}})).status,200);
    const officeDue=(await (await call("/checkout/"+officeId,"GET",other)).json()).amount;
    assert.ok(officeDue>10000);
    assert.equal((await post("/checkout/"+officeId,other,{amount:officeDue})).status,200);
    await setSetting("spaces_config",JSON.stringify({...spacesDefaults,enabled:false,feeBps:500}));
    assert.equal((await post("/checkout/"+officeId+"/resolve",host,{receipt:"receipt_"+officeId,action:"refund"})).status,200);
    assert.equal(await balance("other"),200000);
    await setSetting("spaces_config",JSON.stringify({...spacesDefaults,enabled:true,feeBps:500}));
    const liveStorage=await approve("storage",Object.fromEntries(Object.entries(data).filter(([k])=>!Object.hasOwn(base,k))));
    const cargoId=(await (await post("/bookings",other,{...request,space:liveStorage})).json()).id;
    const cargo=(token:string,kind:string,payload:unknown={})=>post("/bookings/"+cargoId,token,{kind,payload});
    assert.equal((await cargo(host,"accept")).status,200);
    assert.equal((await post("/checkout/"+cargoId,other,{amount:60000})).status,200);
    const cargoPhoto=(await (await post("/media",host,{image,booking:cargoId})).json()).id;
    assert.equal((await cargo(host,"intake",{photo:cargoPhoto,count:"6",temperature:"cold",condition:"clean"})).status,409);
    await client.execute({sql:"UPDATE space_bookings SET starts=? WHERE id=?",args:[Date.now()-1000,cargoId]});
    assert.equal((await cargo(host,"intake",{photo:cargoPhoto,count:"999",temperature:"cold",condition:"clean"})).status,409);
    assert.equal((await cargo(host,"intake",{photo:cargoPhoto,count:"6",temperature:"cold",condition:"clean"})).status,200);
    const cargoReceipt="receipt_"+cargoId;
    const cargoRefund=()=>post("/checkout/"+cargoId+"/resolve",host,{receipt:cargoReceipt,action:"refund"});
    assert.equal((await cargoRefund()).status,409,"unconfirmed custody is not safe to abandon either");
    const intakeEvent=(await bookings(other)).find((b:{id:string})=>b.id===cargoId).events.find((e:{kind:string})=>e.kind==="intake");
    assert.equal((await cargo(other,"confirm",{event:intakeEvent.id})).status,200);
    assert.equal((await cargoRefund()).status,409);
    assert.equal((await cargo(host,"release",{photo:cargoPhoto,count:"5",temperature:"cold",condition:"clean"})).status,409);
    await setSetting("spaces_config",JSON.stringify({...spacesDefaults,enabled:false,feeBps:500}));
    assert.equal((await cargo(host,"release",{photo:cargoPhoto,count:"6",temperature:"cold",condition:"clean"})).status,200);
    const releaseEvent=(await bookings(other)).find((b:{id:string})=>b.id===cargoId).events.find((e:{kind:string})=>e.kind==="release");
    assert.equal((await cargo(other,"confirm",{event:releaseEvent.id})).status,200);
    assert.equal((await cargoRefund()).status,200);
    const adjusted=(await bookings(other)).find((b:{id:string})=>b.id===cargoId);
    assert.equal(adjusted.status,"confirmed");
    assert.equal(adjusted.initialPaymentRefunded,true);
    assert.equal(adjusted.access,undefined);
    assert.equal((await cargo(other,"close")).status,200);
    assert.equal((await bookings(other)).find((b:{id:string})=>b.id===cargoId).status,"closed");
    assert.equal(await balance("other"),200000);
    assert.equal((await client.execute("SELECT sum(amount) n FROM ledger_entries")).rows[0].n,0);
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
