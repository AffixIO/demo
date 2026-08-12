import { strict as assert } from "node:assert";
import test from "node:test";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { AffixLightSDK } from "@affix-io/sdk-light";
import { API_KEY, DATA_DIR, ROOT } from "../lib/config.mjs";
import { buildCheckQuery } from "../lib/query-profile.mjs";
import { openStoreFromManifest, loadManifest } from "../lib/stores.mjs";
import { assertNoOutputPii, collectPiiLiterals, scanFileForPii } from "../lib/pii-guard.mjs";

const OUT = join(ROOT, "output", "pii-boundary-test");

test("outputs: proofs and sidecars never contain database PII", async () => {
  const rows = JSON.parse(readFileSync(join(DATA_DIR, "modern/patients.json"), "utf8"));
  const forbidden = collectPiiLiterals(rows, 30);
  assert.ok(forbidden.length >= 20, "expected PII literals from data for scan");

  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });

  const manifest = loadManifest();
  const jsonEntry = manifest.stores.find((s) => s.kind === "json");
  const store = openStoreFromManifest(jsonEntry);
  const sample = rows.find((r) => r.status === "in_ed") ?? rows[0];
  const check = await store.lookup(buildCheckQuery(sample, "in_ed"));
  assert.ok(check?.fields.first_name, "check should surface PII from DB in memory only");

  const sdk = new AffixLightSDK({
    apiKey: API_KEY,
    autoFlush: false,
    storageDir: "/tmp/affix-pii-boundary-test",
  });

  try {
    const proved = await sdk.proveFromCheck({ check, mode: "offline", queueForSync: false });
    assert.ok(proved.fields.first_name, "prove result keeps fields in memory");
    const proofBody = JSON.parse(Buffer.from(proved.proof, "hex").toString("utf8"));
    for (const literal of forbidden) {
      assert.ok(!JSON.stringify(proofBody).includes(literal), `PII in proof body: ${literal}`);
    }

    const saveBase = join(OUT, sample.id, "qr-compact");
    mkdirSync(join(OUT, sample.id), { recursive: true });
    const code = await sdk.generateCodeFromCheck({
      check,
      mode: "offline",
      queueForSync: false,
      kind: "qr",
      embedProof: false,
      format: "svg",
      save: { path: saveBase, sidecar: true },
    });
    assert.equal(code.pii_free, true);

    if (code.files?.sidecar) {
      const hit = scanFileForPii(code.files.sidecar, forbidden);
      assert.equal(hit, null, hit?.reason ?? "sidecar clean");
    }
    if (code.files?.svg) {
      const hit = scanFileForPii(code.files.svg, forbidden);
      assert.equal(hit, null, hit?.reason ?? "svg clean");
    }

    assertNoOutputPii(OUT, forbidden);
    console.log(`  scanned outputs; ${forbidden.length} forbidden literals absent`);
  } finally {
    sdk.dispose();
  }
});
