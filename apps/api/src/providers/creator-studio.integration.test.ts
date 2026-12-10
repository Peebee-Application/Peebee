import assert from "node:assert/strict";
import test from "node:test";
import { setup } from "../channels/test-harness.js";
import { setSetting } from "../lib/settings.js";
import { verifyToken } from "../auth/jwt.js";
import { setD1Binding } from "../db/client.js";
import { setR2Binding } from "../storage/r2.js";

test("Provider Studio uses the existing channel, Admin controls, and customer session", async () => {
  const t = await setup({sandbox: false});
  try {
    const admin = await t.mkUser("studio_admin", "admin");
    const owner = await t.mkUser("studio_owner");
    const other = await t.mkUser("studio_other");
    const directory = (token: string) => t.call("/providers/accounts", {token});
    await setSetting("provider_app_enabled", "1");
    assert.equal((await directory(owner)).json.enabled.studio, false);
    await t.configure(admin, {enabled:true});
    assert.equal((await directory(owner)).json.enabled.studio, true);
    assert.equal((await directory(owner)).json.accounts.filter((a: {type:string}) => a.type === "studio").length, 0);

    const scoped = await t.call("/providers/session", {token: owner, body:{role:"customer"}});
    assert.equal(scoped.status, 200, scoped.text);
    assert.equal((await verifyToken(scoped.json.token)).jti, (await verifyToken(owner)).jti);
    const open = await t.call("/channels", {token:scoped.json.token, body:{handle:"fixturestudio", displayName:"Fixture Studio", ageConfirmed:true}});
    assert.equal(open.status, 201, open.text);
    const id = open.json.channel.id;
    const existing = await t.call("/channels/me", {token:owner});
    assert.equal(existing.json.channel.id, id);
    assert.deepEqual((await directory(owner)).json.accounts.filter((a: {type:string}) => a.type === "studio"), [
      {id, type:"studio", name:"Fixture Studio", membership:"owner", status:"active"},
    ]);
    assert.equal((await directory(other)).json.accounts.some((a: {id:string}) => a.id === id), false);
    await setSetting("platform_environment", "sandbox");
    assert.equal((await directory(owner)).json.accounts.some((a: {id:string}) => a.id === id), false);
    await t.configure(admin, {enabled:false});
    assert.equal((await directory(owner)).json.enabled.studio, false);
  } finally {
    setD1Binding(undefined);
    setR2Binding(undefined);
    t.client.close();
  }
});

test("an unapplied Channels migration leaves Studio unavailable without breaking the directory", async () => {
  const t = await setup({migrate:false});
  try {
    const admin = await t.mkUser("studio_admin", "admin");
    const owner = await t.mkUser("studio_owner");
    await t.configure(admin, {enabled:true});
    const directory = await t.call("/providers/accounts", {token:owner});
    assert.equal(directory.status, 200, directory.text);
    assert.equal(directory.json.enabled.studio, false);
    assert.equal(directory.json.discovery.studio, "upgrade_pending");
  } finally {
    setD1Binding(undefined);
    setR2Binding(undefined);
    t.client.close();
  }
});
