import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { PII_FIELD_NAMES } from "./synthetic-pii.mjs";

const OUTPUT_PII_KEYS = new Set([...PII_FIELD_NAMES, "givenName", "sn", "mail", "telephoneNumber", "postalCode"]);

const EMAIL_RE = /@[a-z0-9.-]+\.[a-z]{2,}/i;
/** NHS numbers in source data use spaced groups (943 476 5919). */
const NHS_SPACED_RE = /\b\d{3} \d{3} \d{4}\b/;
const UK_POSTCODE_RE = /\b[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}\b/i;
const UK_MOBILE_RE = /\+447\d{9}/;

function stripProofHexForScan(text) {
  return text.replace(/"proof"\s*:\s*"[0-9a-f]+"/gi, '"proof":"[hex]"');
}

function humanReadableScanTargets(text) {
  const stripped = stripProofHexForScan(text);
  const targets = [stripped];
  const hexMatches = text.match(/"proof"\s*:\s*"([0-9a-f]{32,})"/gi) ?? [];
  for (const m of hexMatches) {
    const hex = m.replace(/^"proof"\s*:\s*"/i, "").replace(/"$/, "");
    try {
      const decoded = Buffer.from(hex, "hex").toString("utf8");
      if (decoded.includes("affix-light-v1")) {
        targets.push(stripProofHexForScan(decoded));
      }
    } catch {
      /* ignore */
    }
  }
  return targets;
}

function walkFiles(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const st = statSync(path);
    if (st.isDirectory()) walkFiles(path, out);
    else out.push(path);
  }
  return out;
}

function jsonHasPiiKeys(text) {
  try {
    const data = JSON.parse(text);
    const stack = [data];
    while (stack.length) {
      const node = stack.pop();
      if (!node || typeof node !== "object") continue;
      for (const [key, value] of Object.entries(node)) {
        if (OUTPUT_PII_KEYS.has(key)) {
          return `forbidden key "${key}" in JSON output`;
        }
        if (value && typeof value === "object") stack.push(value);
      }
    }
  } catch {
    /* not JSON */
  }
  return null;
}

/**
 * Scan file content for forbidden literals (names, NHS numbers, etc.).
 * Proofs may contain hashed values only; plaintext PII must never appear.
 */
export function scanTextForPii(text, forbiddenLiterals = []) {
  const haystacks = humanReadableScanTargets(text);
  for (const literal of forbiddenLiterals) {
    if (!literal || literal.length < 4) continue;
    for (const hay of haystacks) {
      if (hay.includes(literal)) {
        return `forbidden literal "${literal}" found in output`;
      }
    }
  }

  for (const hay of haystacks) {
    const keyHit = jsonHasPiiKeys(hay);
    if (keyHit) return keyHit;
    if (EMAIL_RE.test(hay)) return "email pattern found in output";
    if (NHS_SPACED_RE.test(hay)) return "NHS-number pattern found in output";
    if (UK_POSTCODE_RE.test(hay)) return "postcode pattern found in output";
    if (UK_MOBILE_RE.test(hay)) return "phone pattern found in output";
  }

  return null;
}

export function scanFileForPii(filePath, forbiddenLiterals = []) {
  const text = readFileSync(filePath, "utf8");
  const hit = scanTextForPii(text, forbiddenLiterals);
  if (hit) return { file: filePath, reason: hit };
  return null;
}

export function assertOutputTreePiiFree(outputDir, forbiddenLiterals = []) {
  const hits = [];
  let files = [];
  try {
    files = walkFiles(outputDir);
  } catch {
    return hits;
  }
  for (const file of files) {
    const hit = scanFileForPii(file, forbiddenLiterals);
    if (hit) hits.push(hit);
  }
  return hits;
}

export function assertNoOutputPii(outputDir, forbiddenLiterals = []) {
  const hits = assertOutputTreePiiFree(outputDir, forbiddenLiterals);
  if (hits.length) {
    const sample = hits
      .slice(0, 5)
      .map((h) => `${h.file}: ${h.reason}`)
      .join("\n");
    throw new Error(`${hits.length} output PII violation(s):\n${sample}`);
  }
}

/** Collect plaintext PII literals from generated database rows for output scanning. */
export function collectPiiLiterals(rows, limit = 50) {
  const literals = new Set();
  for (const row of rows.slice(0, limit)) {
    for (const key of PII_FIELD_NAMES) {
      if (row[key]) literals.add(String(row[key]));
    }
    if (row.first_name && row.last_name) {
      literals.add(`${row.first_name} ${row.last_name}`);
    }
  }
  return [...literals];
}
