#!/usr/bin/env node
import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const TEST_DIR = join(ROOT, "tests");

async function runStep(label, cmd, args) {
  console.log(`\n=== ${label} ===`);
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: "inherit", cwd: ROOT, env: process.env });
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${label} failed with exit ${code}`));
    });
  });
}

async function main() {
  console.log("AffixIO SDK-Light test harness");
  console.log(`Root: ${ROOT}`);
  console.log("Rate limit: max 4 operations/sec (demo key quota)\n");

  await runStep("Generate databases", "node", ["scripts/generate-databases.mjs"]);

  const testFiles = readdirSync(TEST_DIR)
    .filter((f) => f.endsWith(".test.mjs"))
    .sort()
    .map((f) => join(TEST_DIR, f));

  for (const file of testFiles) {
    await runStep(`Test ${file.split("/").pop()}`, "node", ["--test", file]);
  }

  console.log("\n=== All steps completed ===");
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
