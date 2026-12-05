import assert from "node:assert/strict";
import test from "node:test";
import { practiceTalentRequest } from "../../../packages/shared/src/practice-talent";

test("practice profiles ignore old unlocks and active hires; unlock attempts cannot reveal numbers", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  } } });
  try {
    const call = (id: string, method = "GET", suffix = "") => practiceTalentRequest(`/v1/talent/workers/${id}${suffix}`, method, {}, new URLSearchParams());
    await call("pw_moses").json();
    const state = JSON.parse(storage.get("peebee_practice_talent_v1")!);
    state.unlocked.push("pw_moses");
    storage.set("peebee_practice_talent_v1", JSON.stringify(state));
    for (const id of ["pw_moses", "pw_david"]) {
      // David already has a running hire in the sample state.
      const profile = await call(id).json();
      assert.equal(profile.worker.phone, null);
      assert.equal(profile.phoneLocked, true);
      const unlock = call(id, "POST", "/unlock-contact");
      assert.equal(unlock.status, 403);
      const body = await unlock.json();
      assert.equal(body.error, "profile_contact_private");
      assert.equal(body.phone, undefined);
    }
    const after = JSON.parse(storage.get("peebee_practice_talent_v1")!);
    assert.deepEqual(after.unlocked, ["pw_moses"]);
    assert.equal(after.wallet, state.wallet);
  } finally {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  }
});
