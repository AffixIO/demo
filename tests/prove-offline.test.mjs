import { strict as assert } from "node:assert";
import test from "node:test";
import {
  AffixLightSDK,
  localVerify,
  isLightProofHex,
  deriveLightSecretFromApiKey,
} from "@affix-io/sdk-light";
import { RateLimiter } from "../lib/rate-limiter.mjs";
import { API_KEY, MAX_OPS_PER_SEC } from "../lib/config.mjs";

const limiter = new RateLimiter(MAX_OPS_PER_SEC, { allowBurst: false });

function makeSdk() {
  return new AffixLightSDK({
    apiKey: API_KEY,
    autoFlush: false,
    storageDir: "/tmp/affix-light-test-offline",
  });
}

test("prove: offline mode produces light proof hex", async () => {
  const sdk = makeSdk();
  try {
    const result = await limiter.wrap(() =>
      sdk.prove({
        mode: "offline",
        circuitId: "simple_yesno",
        credential: { claim_value: "approved" },
        context: {
          secret: "0xtest",
          context_id: "0xctx1",
          required_claim_hash: "approved",
        },
      }),
    );
    assert.ok(result.proof_id);
    assert.ok(isLightProofHex(result.proof));
    assert.equal(result.decision, "yes");
    const local = await localVerify("simple_yesno", result.proof, {
      secret: deriveLightSecretFromApiKey(API_KEY),
    });
    assert.equal(local.valid, true);
    assert.equal(local.decision, "yes");
  } finally {
    sdk.dispose();
  }
});

test("prove: no decision when claim mismatches required", async () => {
  const sdk = makeSdk();
  try {
    const result = await limiter.wrap(() =>
      sdk.prove({
        mode: "offline",
        circuitId: "simple_yesno",
        credential: { claim_value: "declined" },
        context: {
          secret: "0xtest2",
          context_id: "0xctx2",
          required_claim_hash: "approved",
        },
      }),
    );
    assert.equal(result.decision, "no");
    const local = await localVerify("simple_yesno", result.proof, {
      secret: deriveLightSecretFromApiKey(API_KEY),
    });
    assert.equal(local.decision, "no");
  } finally {
    sdk.dispose();
  }
});

test("prove: batch of 20 proofs respects rate limit timing", async () => {
  const sdk = makeSdk();
  const started = Date.now();
  try {
    for (let i = 0; i < 20; i++) {
      await limiter.wrap(() =>
        sdk.prove({
          mode: "offline",
          circuitId: "simple_yesno",
          credential: { claim_value: i % 2 === 0 ? "yes" : "no" },
          context: {
            secret: `0xsec${i}`,
            context_id: `0xctx${i}`,
            required_claim_hash: "yes",
          },
          request_id: `batch-${i}`,
        }),
      );
    }
    const elapsed = Date.now() - started;
    assert.ok(elapsed >= 1800, `20 strict-rate ops should take ~2s, took ${elapsed}ms`);
    const pending = await sdk.listPendingSync();
    assert.ok(pending.length >= 20);
  } finally {
    sdk.dispose();
  }
});
