#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, DATA_DIR } from "../lib/config.mjs";
import { assertNoOutputPii, collectPiiLiterals } from "../lib/pii-guard.mjs";

const outputDir = process.argv[2] ?? join(ROOT, "output", "batch-codes");
const rows = JSON.parse(readFileSync(join(DATA_DIR, "modern/patients.json"), "utf8"));
const forbidden = collectPiiLiterals(rows, 80);

console.log(`Scanning ${outputDir} against ${forbidden.length} PII literals from data/…`);
assertNoOutputPii(outputDir, forbidden);
console.log("OK: no PII in outputs.");
