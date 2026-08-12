import test from "node:test";
import { runHugeBatch } from "../lib/batch-runner.mjs";
import { assertNoFalsePositive } from "../lib/batch-report.mjs";

test(
  "huge batch: all databases × codes × pass/fail controls",
  { timeout: 600_000 },
  async () => {
    const { report } = await runHugeBatch({ seed: 42 });
    assertNoFalsePositive(report);
    const c = report.counts;
    if (c.total < 100) {
      throw new Error(`expected large batch, only ${c.total} scenarios`);
    }
    if (c.pass < 40 || c.fail < 40) {
      throw new Error(`expected mix of pass/fail, got pass=${c.pass} fail=${c.fail}`);
    }
    console.log("\n  " + report.summaryLines().join("\n  "));
  },
);
