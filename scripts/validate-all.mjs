#!/usr/bin/env node
/**
 * Report local prove, local verify, and remote attest for every manifest store.
 * valid=false with decision=no means policy rejected (claim != required), not a broken proof.
 */
import { AffixLightSDK } from "@affix-io/sdk-light";
import { loadManifest, openStoreFromManifest, sampleQuery } from "../lib/stores.mjs";
import { RateLimiter } from "../lib/rate-limiter.mjs";
import { API_KEY, MAX_OPS_PER_SEC } from "../lib/config.mjs";

const limiter = new RateLimiter(MAX_OPS_PER_SEC, { allowBurst: false });

const sdk = new AffixLightSDK({
  apiKey: API_KEY,
  autoFlush: false,
  storageDir: "/tmp/affix-validate-all",
});

const manifest = loadManifest();
let yesRemote = 0;
let noPolicy = 0;
let errors = 0;

console.log("store            sample_id    claim      required   decision  local  remote  attested");
console.log("-".repeat(88));

for (const entry of manifest.stores) {
  try {
    const store = openStoreFromManifest(entry);
    const query = sampleQuery(entry);
    const check = await store.lookup(query);
    if (!check) {
      console.log(`${entry.kind.padEnd(16)} ${entry.sample_id.padEnd(11)} MISSING`);
      errors++;
      continue;
    }
    const proved = await limiter.wrap(() =>
      sdk.proveFromCheck({ check, mode: "offline", queueForSync: false }),
    );
    const local = await sdk.verifyLocal(proved.circuit_id, proved.proof);
    let remoteValid = "-";
    let attested = "-";
    if (proved.decision === "yes") {
      const remote = await limiter.wrap(() =>
        sdk.verify(proved.circuit_id, proved.proof, true, {
          proofId: proved.proof_id,
          proofDigest: proved.proof_digest,
        }),
      );
      remoteValid = remote.valid ? "yes" : "no";
      attested = remote.attestation?.mldsa_signature_b64 ? "yes" : "no";
      if (remote.valid) yesRemote++;
    } else {
      noPolicy++;
    }
    console.log(
      `${entry.kind.padEnd(16)} ${entry.sample_id.padEnd(11)} ${check.fields.claim.padEnd(10)} ${query.required.padEnd(10)} ${proved.decision.padEnd(8)} ${local.valid ? "yes" : "no".padEnd(5)} ${String(remoteValid).padEnd(6)} ${attested}`,
    );
  } catch (err) {
    console.log(`${entry.kind.padEnd(16)} ERROR ${err.message}`);
    errors++;
  }
}

console.log("-".repeat(88));
console.log(`Remote attested (decision=yes): ${yesRemote}/${manifest.stores.length}`);
console.log(`Policy no (decision=no, valid=false is expected): ${noPolicy}`);
console.log(`Errors: ${errors}`);
console.log("");
console.log("Note: SDK-Light sets verify.valid=false when decision=no (policy fail).");
console.log("      HMAC integrity is still intact; Affix only attests yes proofs via verify().");

sdk.dispose();
