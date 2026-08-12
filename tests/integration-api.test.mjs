import { strict as assert } from "node:assert";
import test from "node:test";
import { AffixLightSDK } from "@affix-io/sdk-light";
import { loadManifest, openStoreFromManifest, sampleQuery } from "../lib/stores.mjs";
import { RateLimiter } from "../lib/rate-limiter.mjs";
import { API_KEY, MAX_OPS_PER_SEC } from "../lib/config.mjs";

const limiter = new RateLimiter(MAX_OPS_PER_SEC, { allowBurst: false });

test("integration: licence check against Affix API", async () => {
  const sdk = new AffixLightSDK({
    apiKey: API_KEY,
    autoFlush: false,
    storageDir: "/tmp/affix-light-test-api",
  });
  try {
    const ok = await limiter.wrap(() => sdk.checkLicence(true));
    assert.equal(typeof ok, "boolean");
    console.log(`  licence check: ${ok ? "valid" : "offline/invalid"}`);
  } finally {
    sdk.dispose();
  }
});

test("integration: prove offline then flush to Affix (rate limited)", async () => {
  const sdk = new AffixLightSDK({
    apiKey: API_KEY,
    autoFlush: false,
    storageDir: "/tmp/affix-light-test-flush",
  });
  try {
    for (let i = 0; i < 5; i++) {
      await limiter.wrap(() =>
        sdk.prove({
          mode: "offline",
          circuitId: "simple_yesno",
          credential: { claim_value: "sync_test" },
          context: {
            secret: `0xflush${i}`,
            context_id: `0xflctx${i}`,
            required_claim_hash: "sync_test",
          },
          request_id: `flush-test-${i}`,
          queueForSync: true,
        }),
      );
    }
    const flush = await limiter.wrap(() =>
      sdk.flushOfflineQueue({ maxItems: 5, requestAttestation: true, digestsOnly: true }),
    );
    assert.ok(typeof flush.attempted === "number");
    assert.ok(typeof flush.synced === "number" || typeof flush.verified === "number");
    console.log(
      `  flush: attempted=${flush.attempted} synced=${flush.synced ?? flush.verified ?? 0} attested=${flush.attested ?? 0}`,
    );
  } finally {
    sdk.dispose();
  }
});

test("integration: proveFromCheckAndVerify on one record (online)", async () => {
  const sdk = new AffixLightSDK({
    apiKey: API_KEY,
    autoFlush: false,
    storageDir: "/tmp/affix-light-test-pfcv",
  });
  const manifest = loadManifest();
  const jsonEntry = manifest.stores.find((s) => s.kind === "json");
  const store = openStoreFromManifest(jsonEntry);
  const check = await store.lookup(sampleQuery(jsonEntry, "in_ed"));
  assert.ok(check);
  try {
    const online = await sdk.isOnline();
    if (!online) {
      console.log("  skipping remote verify (offline)");
      return;
    }
    const result = await limiter.wrap(() =>
      sdk.proveFromCheckAndVerify({
        check,
        mode: "online",
        verifyRemote: true,
        requestAttestation: true,
      }),
    );
    assert.ok(result.prove.proof_id);
    assert.ok(result.verify);
    assert.equal(result.prove.decision, "yes", "sample record should pass policy");
    assert.equal(result.verify.valid, true, "yes proofs should remote-verify");
    assert.ok(result.verify.attestation?.mldsa_signature_b64, "yes proofs should be ML-DSA attested");
    console.log(`  remote verify valid=${result.verify.valid} decision=${result.verify.decision} attested=yes`);
  } finally {
    sdk.dispose();
  }
});

test("integration: autoFlush status after start", async () => {
  const sdk = new AffixLightSDK({
    apiKey: API_KEY,
    autoFlush: false,
    storageDir: "/tmp/affix-light-test-autoflush",
  });
  try {
    assert.equal(sdk.isAutoFlushActive(), false);
    sdk.startAutoFlush(2000);
    assert.equal(sdk.isAutoFlushActive(), true);
    const status = await sdk.autoFlushStatus();
    assert.equal(status.active, true);
    assert.ok(status.interval_ms >= 1000);
    sdk.stopAutoFlush();
    assert.equal(sdk.isAutoFlushActive(), false);
  } finally {
    sdk.dispose();
  }
});
