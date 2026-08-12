import { strict as assert } from "node:assert";
import test from "node:test";
import { AffixLightSDK } from "@affix-io/sdk-light";
import { loadManifest, openStoreFromManifest, sampleQuery } from "../lib/stores.mjs";
import { RateLimiter } from "../lib/rate-limiter.mjs";
import { API_KEY, MAX_OPS_PER_SEC } from "../lib/config.mjs";

const limiter = new RateLimiter(MAX_OPS_PER_SEC, { allowBurst: false });

test("proveFromCheck: one proof per store lookup", async () => {
  const sdk = new AffixLightSDK({
    apiKey: API_KEY,
    autoFlush: false,
    storageDir: "/tmp/affix-light-test-check",
  });
  const manifest = loadManifest();
  let count = 0;
  try {
    for (const entry of manifest.stores) {
      const store = openStoreFromManifest(entry);
      const check = await store.lookup(sampleQuery(entry, "in_ed"));
      if (!check) continue;
      const proved = await limiter.wrap(() =>
        sdk.proveFromCheck({
          check,
          mode: "offline",
          queueForSync: true,
        }),
      );
      assert.ok(proved.proof_id);
      assert.equal(proved.field_aligned, check.pass === (proved.decision === "yes"));
      assert.deepEqual(proved.fields, check.fields);
      count++;
    }
    assert.ok(count >= 10, `expected many proveFromCheck results, got ${count}`);
    console.log(`  proveFromCheck across ${count} stores`);
  } finally {
    sdk.dispose();
  }
});

test("checkAndProve: combined lookup + prove", async () => {
  const sdk = new AffixLightSDK({
    apiKey: API_KEY,
    autoFlush: false,
    storageDir: "/tmp/affix-light-test-cap",
  });
  const manifest = loadManifest();
  const csv = manifest.stores.find((s) => s.kind === "csv");
  try {
    const store = openStoreFromManifest(csv);
    const result = await limiter.wrap(() =>
      sdk.checkAndProve(store, sampleQuery(csv, "in_ed"), { mode: "offline" }),
    );
    assert.ok(result.proof_id);
    assert.ok(result.check);
  } finally {
    sdk.dispose();
  }
});
