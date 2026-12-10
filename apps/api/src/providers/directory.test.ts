import test from "node:test";
import assert from "node:assert/strict";
import { createClient, type InArgs } from "@libsql/client/node";
import { setD1Binding, type D1Database } from "../db/client.js";
import { resetSchemaCache } from "../lib/schema.js";
import { providerDirectory } from "./directory.js";
import { providerWorkspaceRoutes } from "./routes.js";
import { signToken, verifyToken } from "../auth/jwt.js";
import { authRoutes } from "../auth/routes.js";
import { addPeebeeRole } from "../auth/roles.js";
import { setSetting } from "../lib/settings.js";
import { restaurantRoutes } from "../restaurants/routes.js";
import { providerWorkspaceScope } from "./scope.js";
import { requireAuth } from "../auth/middleware.js";
import { providerFor } from "../work/service.js";
import { gasRoutes } from "../gas/routes.js";
import { signGasToken } from "../gas/auth.js";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { splitSqlStatements } from "../db/split-sql.js";
import { Hono } from "hono";

test("provider directory isolates identity, environment and memberships without elevating approval", async () => {
  const client = createClient({ url: "file::memory:" });
  setD1Binding({ prepare(sql: string) {
    let args: unknown[] = [];
    return { bind(...values: unknown[]) { args = values; return this; }, async all() {
      const result = await client.execute({ sql, args: args as InArgs });
      return { results: result.rows, success: true, meta: { changes: result.rowsAffected, last_row_id: 0 } };
    } };
  } } as unknown as D1Database);
  resetSchemaCache();
  try {
    await client.executeMultiple(`
      CREATE TABLE merchants (id TEXT, display_name TEXT, status TEXT, environment TEXT);
      CREATE TABLE merchant_members (merchant_id TEXT, user_id TEXT, role TEXT, status TEXT);
      INSERT INTO merchants VALUES ('m1','Shop one','active','live'), ('m2','Shop two','suspended','live'),
        ('m3','Other person','active','live'), ('m4','Practice shop','active','sandbox'), ('m5','Revoked','active','live');
      INSERT INTO merchant_members VALUES ('m1','alice','owner','active'),('m2','alice','manager','active'),
        ('m3','bob','owner','active'),('m4','alice','owner','active'),('m5','alice','cashier','revoked');
      CREATE TABLE restaurants (id TEXT, owner_id TEXT, name TEXT, status TEXT, environment TEXT);
      INSERT INTO restaurants VALUES ('f1','alice','Kitchen','pending_approval','live'),('f2','bob','Private kitchen','active','live');
      CREATE TABLE riders (user_id TEXT, verified INTEGER);
      INSERT INTO riders VALUES ('alice',0),('bob',1);
      CREATE TABLE car_partners (user_id TEXT, owner_status TEXT, driver_status TEXT);
      INSERT INTO car_partners VALUES ('alice','approved','pending'),('bob','approved','none');
      CREATE TABLE work_providers (id TEXT, user_id TEXT, display_name TEXT, status TEXT, environment TEXT);
      CREATE TABLE work_provider_members (provider_id TEXT, user_id TEXT, status TEXT);
      INSERT INTO work_providers VALUES ('w1','alice','My services','pending','live'),('w2','bob','Team','approved','live'),
        ('w3','bob','Revoked team','approved','live'),('w4','bob','Practice team','approved','sandbox');
      INSERT INTO work_provider_members VALUES ('w1','alice','active'),('w2','alice','active'),('w3','alice','revoked'),('w4','alice','active');
      CREATE TABLE edu_schools (id TEXT, owner_id TEXT, name TEXT, status TEXT);
      INSERT INTO edu_schools VALUES ('s1','alice','My school','suspended'),('s2','bob','Other school','active');
      CREATE TABLE stores (id TEXT, name TEXT, merchant_id TEXT, status TEXT DEFAULT 'active');
      CREATE TABLE pharmacy_approvals (store_id TEXT, status TEXT);
      INSERT INTO stores (id,name,merchant_id) VALUES ('p1','Pharmacy','m1'),('p2','Other pharmacy','m3'),('p3','Revoked pharmacy','m5');
      INSERT INTO pharmacy_approvals VALUES ('p1','pending'),('p2','approved'),('p3','approved');
    `);
    const live = await providerDirectory("alice", "live");
    assert.deepEqual(live.accounts.filter(a => a.type === "merchant").map(a => a.id), ["m1", "m2"]);
    assert.equal(live.accounts.find(a => a.id === "m2")?.status, "suspended");
    assert.equal(live.accounts.find(a => a.id === "f1")?.status, "pending_approval");
    assert.equal(live.accounts.find(a => a.type === "rider")?.status, "pending_verification");
    assert.deepEqual(live.accounts.filter(a => a.type === "car").map(a => [a.membership, a.status]), [["owner", "approved"], ["driver", "pending"]]);
    assert.deepEqual(live.accounts.filter(a => a.type === "work").map(a => a.id), ["w1", "w2"]);
    assert.deepEqual(live.accounts.filter(a => a.type === "learn").map(a => a.id), ["s1"]);
    assert.deepEqual(live.accounts.filter(a => a.type === "pharmacy").map(a => [a.id, a.status]), [["p1", "pending"]]);
    assert.equal(live.discovery.gas, "separate_login");
    const sandbox = await providerDirectory("alice", "sandbox");
    assert.deepEqual(sandbox.accounts.filter(a => a.type === "merchant").map(a => a.id), ["m4"]);
    assert.deepEqual(sandbox.accounts.filter(a => a.type === "work").map(a => a.id), ["w4"]);
    assert.equal(sandbox.accounts.some(a => a.id === "f1"), false);
    assert.equal((await client.execute("SELECT verified FROM riders WHERE user_id='alice'")).rows[0].verified, 0);
    // New directory code also works before any optional provider migration lands.
    await client.executeMultiple("DROP TABLE restaurants; DROP TABLE pharmacy_approvals;");
    resetSchemaCache();
    const partial = await providerDirectory("alice", "live");
    assert.equal(partial.discovery.food, "upgrade_pending");
    assert.equal(partial.discovery.pharmacy, "upgrade_pending");
    assert.equal(partial.accounts.filter(a => a.type === "merchant").length, 2);
    assert.equal((await providerDirectory("unknown", "live")).accounts.length, 0);
  } finally { setD1Binding(undefined); resetSchemaCache(); client.close(); }
});

test("provider account route rejects anonymous, invalid and guest-scoped sessions before discovery", async () => {
  process.env.JWT_SECRET = "provider-directory-test-secret";
  const missing = await providerWorkspaceRoutes.request("/providers/accounts");
  assert.equal(missing.status, 401);
  const invalid = await providerWorkspaceRoutes.request("/providers/accounts", { headers: { Authorization: "Bearer invalid" } });
  assert.equal(invalid.status, 401);
  const guest = await signToken({ sub: "alice", role: "customer", guestOrderId: "order-one" });
  const scoped = await providerWorkspaceRoutes.request("/providers/accounts", { headers: { Authorization: `Bearer ${guest}` } });
  assert.equal(scoped.status, 403);
});

test("authenticated provider route uses Admin availability and never accepts another user's ID", async () => {
  const client = createClient({ url: "file::memory:" });
  const migrations = join(process.cwd(), "src/db/migrations");
  for (const file of readdirSync(migrations).filter(file => file.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(join(migrations, file), "utf8"))) await client.execute(sql);
  }
  setD1Binding({ prepare(sql: string) {
    let args: unknown[] = [];
    return { bind(...values: unknown[]) { args = values; return this; }, async all() {
      const result = await client.execute({ sql, args: args as InArgs });
      return { results: result.rows, success: true, meta: { changes: result.rowsAffected, last_row_id: 0 } };
    } };
  } } as unknown as D1Database);
  resetSchemaCache();
  try {
    await client.execute("INSERT INTO users (id,phone,name,password_hash,role) VALUES ('alice','0700000001','Alice','unused','customer'),('bob','0700000002','Bob','unused','customer')");
    await client.execute("INSERT INTO restaurants (id,owner_id,name,status,environment) VALUES ('f1','alice','Alice kitchen','pending_approval','live'),('f2','bob','Bob kitchen','active','live')");
    await client.execute("INSERT INTO settings (key,value) VALUES ('platform_environment','live') ON CONFLICT(key) DO UPDATE SET value='live'");
    await client.execute("INSERT INTO settings (key,value) VALUES ('service_food_enabled','0') ON CONFLICT(key) DO UPDATE SET value='0'");
    const api = new Hono();
    api.use('/v1/*', providerWorkspaceScope);
    api.route("/v1", providerWorkspaceRoutes);
    api.route('/v1/auth', authRoutes);
    api.route('/v1', restaurantRoutes);
    api.route('/v1/gas', gasRoutes);
    api.get('/v1/work-scope', requireAuth, async c=>c.json(await providerFor(c.get('user').sub)));
    const token = await signToken({ sub: "alice", role: "customer" });
    const response = await api.request("/v1/providers/accounts?userId=bob", { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    const body = await response.json();
    assert.deepEqual(body.accounts.filter((a: { type: string }) => a.type === "food").map((a: { id: string }) => a.id), ["f1"]);
    assert.equal(body.enabled.food, false);
    assert.equal(body.discovery.gas, "available");
    assert.equal(body.providerEnabled, false);
    const sessionRequest = (role: string) => api.request('/v1/providers/session', {method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({role})});
    assert.equal((await sessionRequest('rider')).status,503);
    await setSetting('provider_app_enabled','1');
    assert.equal((await sessionRequest('rider')).status,409);
    assert.equal((await client.execute("SELECT 1 FROM riders WHERE user_id='alice'")).rows.length,0);
    await addPeebeeRole('alice','rider');
    const switched = await sessionRequest('rider');
    assert.equal(switched.status,200,await switched.clone().text());
    const sibling = (await switched.json()).token;
    const parentClaims = await verifyToken(token), siblingClaims = await verifyToken(sibling);
    assert.equal(siblingClaims.sub,'alice');
    assert.equal(siblingClaims.role,'rider');
    assert.equal(siblingClaims.jti,parentClaims.jti);
    assert.equal(siblingClaims.exp,parentClaims.exp);
    assert.equal((await sessionRequest('admin')).status,400);
    const scopeHeaders = (service:string,id:string)=>({Authorization:`Bearer ${token}`,'X-Provider-Service':service,'X-Provider-Account':id});
    const mine = await api.request('/v1/restaurants/me',{headers:scopeHeaders('food','f1')});
    assert.equal(mine.status,200,await mine.clone().text());
    assert.equal((await mine.json()).restaurant.id,'f1');
    assert.equal((await api.request('/v1/restaurants/me',{headers:scopeHeaders('food','f2')})).status,404);
    await client.execute("INSERT INTO work_providers (id,user_id,kind,display_name,environment) VALUES ('w1','alice','individual','Alice work','live'),('w2','bob','company','Bob team','live')");
    await client.execute("INSERT INTO work_provider_members (provider_id,user_id,role,status) VALUES ('w1','alice','owner','active'),('w2','alice','staff','active')");
    const team = await api.request('/v1/work-scope',{headers:scopeHeaders('work','w2')});
    assert.equal(team.status,200);
    assert.equal((await team.json()).role,'staff');
    await client.execute("UPDATE work_provider_members SET status='revoked' WHERE provider_id='w2' AND user_id='alice'");
    assert.equal(await (await api.request('/v1/work-scope',{headers:scopeHeaders('work','w2')})).json(),null);
    await client.execute("INSERT INTO fuel_stations(id,brand_name,company_name) VALUES ('test_station','Test Station','Test Company')");
    await client.execute("INSERT INTO fuel_station_outlets(id,station_id,name,code) VALUES ('test_outlet','test_station','Test Outlet','TEST-OUTLET')");
    await client.execute("INSERT INTO fuel_station_managers(id,outlet_id,manager_code,full_name,phone,pin) VALUES ('test_manager','test_outlet','TEST-MANAGER','Test Manager','0700000003','unused')");
    const post = (path:string,body:unknown) => api.request(path,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body)});
    assert.equal((await post('/v1/providers/fuel/session',{accountId:'test_manager',kind:'manager'})).status,403);
    assert.equal((await post('/v1/providers/fuel/connect',{fuelToken:'invalid',consent:true})).status,401);
    const proof=await signGasToken({kind:'manager',id:'test_manager',outletId:'test_outlet'});
    assert.equal((await post('/v1/providers/fuel/connect',{fuelToken:proof})).status,400);
    const practiceProof=await signGasToken({kind:'manager',id:'test_manager',outletId:'test_outlet',practice:true});
    assert.equal((await post('/v1/providers/fuel/connect',{fuelToken:practiceProof,consent:true})).status,403);
    const connected=await post('/v1/providers/fuel/connect',{fuelToken:proof,consent:true});
    assert.equal(connected.status,200,await connected.clone().text());
    const fuel=await post('/v1/providers/fuel/session',{accountId:'test_manager',kind:'manager'});
    assert.equal(fuel.status,200,await fuel.clone().text());
    const fuelToken=(await fuel.json()).token;
    assert.equal((await api.request('/v1/gas/manager/me',{headers:{Authorization:`Bearer ${fuelToken}`}})).status,200);
    const bob=await signToken({sub:'bob',role:'customer'});
    assert.equal((await api.request('/v1/providers/fuel/connect',{method:'POST',headers:{Authorization:`Bearer ${bob}`,'Content-Type':'application/json'},body:JSON.stringify({fuelToken:proof,consent:true})})).status,409);
    await api.request('/v1/auth/logout',{method:'POST',headers:{Authorization:`Bearer ${token}`}});
    assert.equal((await api.request('/v1/providers/accounts',{headers:{Authorization:`Bearer ${sibling}`}})).status,401);
    assert.equal((await api.request('/v1/gas/manager/me',{headers:{Authorization:`Bearer ${fuelToken}`}})).status,401);
  } finally { setD1Binding(undefined); resetSchemaCache(); client.close(); }
});
