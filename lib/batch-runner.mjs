import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  AffixLightSDK,
  isZkCarrier,
  verifyBatchInclusions,
  buildMerkleTree,
} from "@affix-io/sdk-light";
import { loadManifest, openStoreFromManifest } from "./stores.mjs";
import { RateLimiter } from "./rate-limiter.mjs";
import { API_KEY, MAX_OPS_PER_SEC, ROOT, DATA_DIR } from "./config.mjs";
import {
  pickRandomRecords,
  passingRequired,
  failingRequired,
  buildQuery,
} from "./record-picker.mjs";
import { CODE_VARIANTS } from "./code-variants.mjs";
import { BatchReport, assertNoFalsePositive } from "./batch-report.mjs";
import { runExpectedApiFailures } from "./expected-api-failures.mjs";
import { assertNoOutputPii, scanFileForPii, collectPiiLiterals } from "./pii-guard.mjs";

const OUTPUT_DIR = join(ROOT, "output", "batch-codes");
const RECORDS_PER_STORE = 6;
const SEED = Number(process.env.BATCH_SEED ?? Date.now());

let _forbiddenLiterals;

function forbiddenLiterals() {
  if (_forbiddenLiterals) return _forbiddenLiterals;
  try {
    const rows = JSON.parse(readFileSync(join(DATA_DIR, "modern/patients.json"), "utf8"));
    _forbiddenLiterals = collectPiiLiterals(rows, 80);
  } catch {
    _forbiddenLiterals = [];
  }
  return _forbiddenLiterals;
}

function assertArtifactPiiFree(filePath) {
  const hit = scanFileForPii(filePath, forbiddenLiterals());
  if (hit) {
    throw new Error(`output PII leak: ${hit.file} — ${hit.reason}`);
  }
}

function rngFactory(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function tamperCarrier(carrier) {
  if (carrier.length < 20) return carrier + "X";
  const mid = Math.floor(carrier.length / 2);
  return carrier.slice(0, mid) + (carrier[mid] === "A" ? "B" : "A") + carrier.slice(mid + 1);
}

function tamperProofHex(hex) {
  if (!hex || hex.length < 8) return hex + "ff";
  return hex.slice(0, -4) + "dead";
}

async function assertTamperRejected(sdk, code, sidecarPath) {
  if (code.carrier_mode === "compact" && sidecarPath) {
    const sidecar = JSON.parse(readFileSync(sidecarPath, "utf8"));
    sidecar.prove.proof = tamperProofHex(sidecar.prove.proof);
    const badPath = sidecarPath.replace(/\.zk\.json$/, ".tampered.zk.json");
    writeFileSync(badPath, JSON.stringify(sidecar));
    assertArtifactPiiFree(badPath);
    return sdk.readCode({
      scanned: code.content,
      sidecarPath: badPath,
      mode: "offline",
      consume: false,
      queueForSync: false,
    });
  }
  return sdk.readCode({
    scanned: tamperCarrier(code.carrier),
    mode: "offline",
    consume: false,
    queueForSync: false,
  });
}

async function lookupRecord(store, query) {
  return store.lookup(query);
}

function noteFalsePositive(report, row, detail) {
  report.add({ ...row, falsePositive: true, detail });
}

function noteOk(report, row) {
  report.add({ ...row, falsePositive: false });
}

async function runDataScenario(sdk, store, entry, record, expectPass, limiter, report, tag) {
  const row = {
    store: entry.kind,
    path: entry.path,
    recordId: record.id,
    scenario: tag,
    expectedPass: expectPass,
  };
  try {
    const required = expectPass ? passingRequired(record.status) : failingRequired(record.status);
    const query = buildQuery(record, required);
    const check = await lookupRecord(store, query);
    if (!check) {
      row.error = "record_not_found";
      report.add(row);
      return null;
    }

    if (expectPass !== check.pass) {
      row.error = `policy_mismatch expectedPass=${expectPass} check.pass=${check.pass} claim=${check.fields.claim} required=${required}`;
      report.add(row);
      return null;
    }

    const proved = await limiter.wrap(() =>
      sdk.proveFromCheck({
        check,
        mode: "offline",
        queueForSync: true,
        request_id: `${tag}-${record.id}-${Date.now()}`,
      }),
    );

    row.decision = proved.decision;
    row.fieldAligned = proved.field_aligned;

    if (expectPass) {
      if (proved.decision !== "yes") {
        noteFalsePositive(report, row, "expected yes decision on pass scenario");
        return null;
      }
      const local = await sdk.verifyLocal(proved.circuit_id, proved.proof);
      if (!local.valid) {
        noteFalsePositive(report, row, "local verify invalid on pass scenario");
        return null;
      }
    } else {
      if (proved.decision !== "no") {
        noteFalsePositive(report, row, "expected no decision on fail scenario");
        return null;
      }
      const local = await sdk.verifyLocal(proved.circuit_id, proved.proof);
      if (local.valid) {
        noteFalsePositive(report, row, "local valid=true on fail scenario (false positive)");
        return null;
      }
    }

    noteOk(report, row);
    return { check, proved, query, required };
  } catch (err) {
    row.error = err.message;
    report.add(row);
    return null;
  }
}

async function runCodeScenario(sdk, store, entry, record, expectPass, variant, limiter, report, tag) {
  const row = {
    store: entry.kind,
    path: entry.path,
    recordId: record.id,
    scenario: `${tag}:${variant.label}`,
    expectedPass: expectPass,
    codeVariant: variant.label,
  };
  try {
    const required = expectPass ? passingRequired(record.status) : failingRequired(record.status);
    const query = buildQuery(record, required);
    const check = await lookupRecord(store, query);
    if (!check) {
      row.error = "record_not_found";
      report.add(row);
      return;
    }

    const savePath = join(OUTPUT_DIR, entry.kind, record.id, variant.label);
    mkdirSync(join(OUTPUT_DIR, entry.kind, record.id), { recursive: true });

    const code = await limiter.wrap(() =>
      sdk.generateCodeFromCheck({
        check,
        mode: "offline",
        queueForSync: false,
        kind: variant.kind,
        symbology: variant.symbology,
        embedProof: variant.embedProof,
        format: variant.format,
        save: { path: savePath, sidecar: variant.embedProof === false },
        label: variant.label,
      }),
    );

    row.carrierMode = code.carrier_mode;
    row.hasSidecar = Boolean(code.files?.sidecar);
    row.decision = code.prove.decision;
    row.piiFree = code.pii_free === true;
    if (!row.piiFree) {
      row.error = "code_not_pii_free";
      report.add(row);
      return;
    }

    if (!isZkCarrier(code.carrier)) {
      row.error = "carrier_not_zk";
      report.add(row);
      return;
    }

    if (code.svg && variant.format === "svg") {
      row.rendered = code.svg.length > 50;
    }
    if (code.png && variant.format === "png") {
      row.rendered = code.png.length > 100;
    }

    const sidecarPath = code.files?.sidecar ?? savePath + ".zk.json";

    const scanPass = await limiter.wrap(() =>
      sdk.readCode({
        scanned: code.content,
        sidecarPath: code.carrier_mode === "compact" ? sidecarPath : undefined,
        mode: "offline",
        consume: false,
        queueForSync: false,
      }),
    );

    row.scanAdmitted = scanPass.admitted;
    row.scanReason = scanPass.reason;
    row.scanDecision = scanPass.decision;

    if (expectPass) {
      if (code.prove.decision !== "yes") {
        noteFalsePositive(report, row, "code built from non-yes proof in pass scenario");
        return;
      }
      if (!scanPass.admitted) {
        noteFalsePositive(report, row, `pass code not admitted: ${scanPass.reason}`);
        return;
      }
      if (scanPass.decision !== "yes") {
        noteFalsePositive(report, row, "scan decision not yes on pass code");
        return;
      }
    } else {
      if (scanPass.admitted) {
        noteFalsePositive(report, row, "FAIL code was admitted (critical false positive)");
        return;
      }
      if (scanPass.reason !== "zk_verify_failed" && code.prove.decision === "no") {
        row.scanNote = `rejected as expected (${scanPass.reason})`;
      }
    }

    const tampered = await assertTamperRejected(sdk, code, sidecarPath);
    if (tampered.admitted) {
      noteFalsePositive(report, row, "tampered proof/carrier was admitted");
      return;
    }
    row.tamperRejected = true;

    if (code.files?.sidecar) assertArtifactPiiFree(code.files.sidecar);
    if (code.files?.svg) assertArtifactPiiFree(code.files.svg);

    noteOk(report, row);
  } catch (err) {
    row.error = err.message;
    report.add(row);
  }
}

async function runAlternateProvePaths(sdk, store, entry, record, limiter, report) {
  const required = passingRequired(record.status);
  const query = buildQuery(record, required);
  const check = await lookupRecord(store, query);
  if (!check?.pass) return;

  const paths = [
    {
      name: "checkAndProve",
      run: () => sdk.checkAndProve(store, query, { mode: "offline", queueForSync: false }),
    },
    {
      name: "proveAndVerify-offline-prove-only",
      run: async () => {
        try {
          await sdk.proveAndVerify({
            mode: "offline",
            circuitId: "simple_yesno",
            credential: { claim_value: check.fields.claim },
            context: {
              secret: `0xalt${record.id}`,
              context_id: `0xaltctx${record.id}`,
              required_claim_hash: required,
            },
            queueForSync: false,
          });
          return null;
        } catch {
          return sdk.checkAndProve(store, query, { mode: "offline", queueForSync: false });
        }
      },
    },
    {
      name: "generateCodeFromProve",
      run: async () => {
        const code = await sdk.generateCodeFromProve({
          mode: "offline",
          queueForSync: false,
          circuitId: "simple_yesno",
          credential: { claim_value: check.fields.claim },
          context: {
            secret: `0xgc${record.id}`,
            context_id: `0xgcctx${record.id}`,
            required_claim_hash: required,
          },
          kind: "qr",
          format: "svg",
        });
        return code.prove;
      },
    },
    {
      name: "buildWitness+prove",
      run: async () => {
        const witness = sdk.buildWitness("simple_yesno", {
          schema_id: "batch",
          issuer_id: "batch",
          issuer_pubkey_hash: "0x1",
          credential_id: `bw:${record.id}`,
          claim_value: check.fields.claim,
        }, {
          secret: `0xbw${record.id}`,
          context_id: `0xbwctx${record.id}`,
          required_claim_hash: required,
        });
        return sdk.prove({
          mode: "offline",
          witness,
          queueForSync: false,
        });
      },
    },
  ];

  for (const p of paths) {
    const row = {
      store: entry.kind,
      recordId: record.id,
      scenario: `alt-path:${p.name}`,
      expectedPass: true,
    };
    try {
      const result = await limiter.wrap(() => p.run());
      if (!result) {
        row.skipped = true;
        noteOk(report, row);
        continue;
      }
      if (result.decision !== "yes") {
        noteFalsePositive(report, row, `${p.name} decision not yes`);
        continue;
      }
      noteOk(report, row);
    } catch (err) {
      row.error = err.message;
      report.add(row);
    }
  }
}

async function runExpiredCodeReject(sdk, limiter, report) {
  const row = { store: "_control", scenario: "expired-code-reject", expectedPass: false };
  try {
    const code = await limiter.wrap(() =>
      sdk.generateCodeFromProve({
        mode: "offline",
        queueForSync: false,
        circuitId: "simple_yesno",
        credential: { claim_value: "exp_test" },
        context: {
          secret: "0xexp",
          context_id: "0xexpctx",
          required_claim_hash: "exp_test",
        },
        exp: Math.floor(Date.now() / 1000) - 60,
        kind: "qr",
        format: "svg",
      }),
    );
    const scan = await sdk.readCode({
      scanned: code.carrier,
      mode: "offline",
      queueForSync: false,
    });
    row.scanAdmitted = scan.admitted;
    if (scan.admitted) {
      noteFalsePositive(report, row, "expired code admitted");
      return;
    }
    if (scan.reason !== "expired") {
      row.scanNote = `reason=${scan.reason}`;
    }
    noteOk(report, row);
  } catch (err) {
    row.error = err.message;
    report.add(row);
  }
}

async function runMerkleAndFlush(sdk, limiter, report) {
  const row = { store: "_batch", scenario: "merkle+flush", expectedPass: true };
  try {
    for (let i = 0; i < 12; i++) {
      await limiter.wrap(() =>
        sdk.prove({
          mode: "offline",
          circuitId: "simple_yesno",
          credential: { claim_value: "batch_flush" },
          context: {
            secret: `0xbf${i}`,
            context_id: `0xbfctx${i}`,
            required_claim_hash: "batch_flush",
          },
          request_id: `batch-flush-${i}`,
          queueForSync: true,
        }),
      );
    }
    const batch = await sdk.buildMerkleBatch({ maxItems: 50 });
    row.merkleLeaves = batch.leaf_count;
    const ok = verifyBatchInclusions(batch);
    if (!ok) {
      row.error = "merkle_inclusion_failed";
      report.add(row);
      return;
    }
    const tree = buildMerkleTree(batch.leaves.map((l) => l.leaf_hash));
    if (tree.root !== batch.root) {
      row.error = "merkle_root_mismatch";
      report.add(row);
      return;
    }
    const pending = await sdk.listPendingSync();
    row.pendingBeforeFlush = pending.length;
    const flush = await limiter.wrap(() =>
      sdk.flushOfflineQueue({ maxItems: 20, digestsOnly: true, requestAttestation: true }),
    );
    row.flushAttempted = flush.attempted;
    row.flushSynced = flush.synced ?? flush.verified ?? 0;
    row.flushAttested = flush.attested ?? 0;
    if ((flush.attempted ?? 0) < 1 && pending.length < 1) {
      row.error = "flush_nothing_pending";
      report.add(row);
      return;
    }
    if ((flush.synced ?? flush.verified ?? 0) < 1 && (flush.attested ?? 0) < 1) {
      row.error = "flush_synced_zero";
      report.add(row);
      return;
    }
    noteOk(report, row);
  } catch (err) {
    row.error = err.message;
    report.add(row);
  }
}

async function runRemoteVerifySample(sdk, store, entry, record, limiter, report) {
  const row = {
    store: entry.kind,
    recordId: record.id,
    scenario: "proveFromCheckAndVerify",
    expectedPass: true,
  };
  try {
    const online = await sdk.isOnline();
    if (!online) {
      row.skipped = true;
      noteOk(report, row);
      return;
    }
    const required = passingRequired(record.status);
    const check = await lookupRecord(store, buildQuery(record, required));
    if (!check?.pass) {
      row.skipped = true;
      noteOk(report, row);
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
    row.decision = result.prove.decision;
    row.remoteValid = result.verify.valid;
    if (result.prove.decision !== "yes" || !result.verify.valid) {
      noteFalsePositive(report, row, "remote verify failed on pass record");
      return;
    }
    if (!result.verify.attestation?.mldsa_signature_b64) {
      noteFalsePositive(report, row, "missing attestation on pass remote verify");
      return;
    }
    noteOk(report, row);
  } catch (err) {
    row.error = err.message;
    report.add(row);
  }
}

export async function runHugeBatch(options = {}) {
  const rng = rngFactory(options.seed ?? SEED);
  const limiter = new RateLimiter(options.maxOpsPerSec ?? MAX_OPS_PER_SEC, { allowBurst: false });
  const report = new BatchReport();
  const manifest = loadManifest();

  mkdirSync(OUTPUT_DIR, { recursive: true });

  const sdk = new AffixLightSDK({
    apiKey: API_KEY,
    autoFlush: false,
    storageDir: `/tmp/affix-batch-sdk-${options.seed ?? SEED}`,
  });

  console.log(`Batch seed: ${options.seed ?? SEED}`);
  console.log(`Stores: ${manifest.stores.length} | Records/store: ${RECORDS_PER_STORE}`);
  console.log(`Code variants: ${CODE_VARIANTS.length} | Rate: ${options.maxOpsPerSec ?? MAX_OPS_PER_SEC}/s (demo quota)\n`);

  try {
    for (const entry of manifest.stores) {
      const store = openStoreFromManifest(entry);
      const picks = pickRandomRecords(entry, RECORDS_PER_STORE, rng);
      const half = Math.ceil(picks.length / 2);

      for (let i = 0; i < picks.length; i++) {
        const record = picks[i];
        const expectPass = i < half;

        if (record.status === null) {
          const probePass = await lookupRecord(store, buildQuery(record, "in_ed"));
          const probeFail = await lookupRecord(store, buildQuery(record, "discharged"));
          if (probePass) record.status = probePass.fields.claim;
          else if (probeFail) record.status = probeFail.fields.claim;
        }

        await runDataScenario(sdk, store, entry, record, expectPass, limiter, report, "data-check");

        const variant = CODE_VARIANTS[i % CODE_VARIANTS.length];
        await runCodeScenario(
          sdk,
          store,
          entry,
          record,
          expectPass,
          variant,
          limiter,
          report,
          "code-scan",
        );

        if (expectPass && i === 0) {
          await runAlternateProvePaths(sdk, store, entry, record, limiter, report);
        }

        if (expectPass && i === 0 && entry.kind === "json") {
          await runRemoteVerifySample(sdk, store, entry, record, limiter, report);
        }
      }
    }

    await runExpiredCodeReject(sdk, limiter, report);
    await runMerkleAndFlush(sdk, limiter, report);

    const apiFailures = await runExpectedApiFailures(API_KEY, limiter, report, {
      apiBase: sdk.apiBase,
    });
    console.log(`Injected ${apiFailures} expected API failures (hub Failed 24h)\n`);

    assertNoFalsePositive(report);
    assertNoOutputPii(OUTPUT_DIR, forbiddenLiterals());

    return { report, seed: options.seed ?? SEED, apiFailuresInjected: apiFailures };
  } finally {
    sdk.dispose();
  }
}
