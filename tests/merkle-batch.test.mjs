import { strict as assert } from "node:assert";
import test from "node:test";
import {
  AffixLightSDK,
  buildMerkleTree,
  verifyMerkleProof,
} from "@affix-io/sdk-light";
import { RateLimiter } from "../lib/rate-limiter.mjs";
import { API_KEY, MAX_OPS_PER_SEC } from "../lib/config.mjs";

const limiter = new RateLimiter(MAX_OPS_PER_SEC, { allowBurst: false });

test("merkle: build batch from stored proofs", async () => {
  const sdk = new AffixLightSDK({
    apiKey: API_KEY,
    autoFlush: false,
    storageDir: "/tmp/affix-light-test-merkle",
  });
  try {
    for (let i = 0; i < 8; i++) {
      await limiter.wrap(() =>
        sdk.prove({
          mode: "offline",
          circuitId: "simple_yesno",
          credential: { claim_value: "ok" },
          context: {
            secret: `0xm${i}`,
            context_id: `0xmc${i}`,
            required_claim_hash: "ok",
          },
          request_id: `merkle-${i}`,
        }),
      );
    }
    const batch = await sdk.buildMerkleBatch({ maxItems: 50, includeProofBytes: false });
    assert.ok(batch.root);
    assert.ok(batch.leaves.length >= 8);
    const leafHashes = batch.leaves.map((l) => l.leaf_hash);
    const tree = buildMerkleTree(leafHashes);
    assert.equal(tree.root, batch.root);
    const first = batch.leaves[0];
    assert.equal(verifyMerkleProof(first.leaf_hash, batch.root, first.inclusion), true);
  } finally {
    sdk.dispose();
  }
});

test("merkle: standalone tree round-trip", () => {
  const digests = [
    "a".repeat(64),
    "b".repeat(64),
    "c".repeat(64),
    "d".repeat(64),
  ];
  const tree = buildMerkleTree(digests);
  assert.ok(tree.root.length === 64);
  assert.equal(tree.layers[0].length, 4);
});
