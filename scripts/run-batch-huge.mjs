#!/usr/bin/env node
import { runHugeBatch } from "../lib/batch-runner.mjs";

const started = Date.now();

try {
  const { report, seed } = await runHugeBatch({
    seed: process.env.BATCH_SEED ? Number(process.env.BATCH_SEED) : undefined,
  });

  console.log("\n" + "=".repeat(60));
  for (const line of report.summaryLines()) {
    console.log(line);
  }
  console.log(`Seed: ${seed}`);
  console.log(`Elapsed: ${((Date.now() - started) / 1000).toFixed(1)}s`);
  console.log("=".repeat(60));

  const apiFailRows = report.rows().filter((r) => r.expectedApiFailure);
  if (apiFailRows.length) {
    console.log("\nExpected API failures injected:");
    for (const r of apiFailRows) {
      console.log(`  ${r.scenario.replace("expected-api-failure:", "")} → HTTP ${r.httpStatus}`);
    }
  }

  const errors = report.rows().filter((r) => r.error && !r.expectedApiFailure);
  if (errors.length) {
    console.log(`\nNon-fatal errors (${errors.length}):`);
    for (const e of errors.slice(0, 10)) {
      console.log(`  ${e.store} ${e.scenario} ${e.recordId ?? ""}: ${e.error}`);
    }
  }

  console.log("\nBatch PASSED — no false positives.");
} catch (err) {
  console.error("\nBatch FAILED:", err.message);
  process.exit(1);
}
