import assert from "node:assert/strict";
import test from "node:test";
import { isDraftablePath } from "./auth-draft";

test("isDraftablePath allows normal customer routes and excludes auth routes", () => {
  assert.equal(isDraftablePath("/"), true);
  assert.equal(isDraftablePath("/cart"), true);
  assert.equal(isDraftablePath("/services/laundry/book?pickup=ntinda"), true);
  assert.equal(isDraftablePath("/restaurants/r1"), true);
  assert.equal(isDraftablePath("/login"), false);
  assert.equal(isDraftablePath("/login?next=/cart"), false);
  assert.equal(isDraftablePath("/verify"), false);
  assert.equal(isDraftablePath("/verify/confirmed"), false);
  assert.equal(isDraftablePath("/forgot-password"), false);
  assert.equal(isDraftablePath("/activate"), false);
  assert.equal(isDraftablePath("//evil.example"), false);
});
