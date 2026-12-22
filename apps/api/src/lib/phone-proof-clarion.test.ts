import assert from "node:assert/strict";
import { test } from "node:test";
import { makeChallenge, redeemChallenge, proofIsValid, phoneChallengeIdentity } from "./phone-proof.js";

test("Celebration email, Petition phone and Practice Petition phone proofs remain mutually scoped", async () => {
  process.env.JWT_SECRET = "test-clarion-cross-module-proof-secret";
  const code = "123456";
  const email = "SYNTHETIC@EXAMPLE.TEST";
  const phone = "+256700000001";
  const purposes = ["celebration_guest", "clarion_petition", "clarion_petition_practice"] as const;
  const emailChallenge = await makeChallenge(email, "celebration_guest_email", code);
  assert.ok(phoneChallengeIdentity(emailChallenge.challenge));
  const emailProof = await redeemChallenge(emailChallenge.challenge, code);
  assert.ok(emailProof.ok);
  assert.equal(await proofIsValid(emailProof.proof, "synthetic@example.test", "celebration_guest_email"), true);
  for (const purpose of purposes) {
    const challenge = await makeChallenge(phone, purpose, code);
    assert.ok(phoneChallengeIdentity(challenge.challenge));
    const result = await redeemChallenge(challenge.challenge, code);
    assert.ok(result.ok);
    assert.equal(await proofIsValid(result.proof, phone, purpose), true);
    for (const other of purposes.filter(p => p !== purpose)) {
      assert.equal(await proofIsValid(result.proof, phone, other), false);
    }
    assert.equal(await proofIsValid(result.proof, email, "celebration_guest_email"), false);
    assert.equal(await proofIsValid(emailProof.proof, phone, purpose), false);
  }
});
