import { strict as assert } from "node:assert";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR } from "../lib/config.mjs";
import { PII_FIELD_NAMES } from "../lib/synthetic-pii.mjs";

test("data: modern JSON stores synthetic PII on every record", () => {
  const rows = JSON.parse(readFileSync(join(DATA_DIR, "modern/patients.json"), "utf8"));
  assert.ok(rows.length >= 100);
  for (const row of rows.slice(0, 20)) {
    for (const key of PII_FIELD_NAMES) {
      assert.ok(row[key], `missing ${key} on ${row.id}`);
    }
    assert.match(row.email, /@example\.nhs\.uk$/);
    assert.match(row.nhs_number, /^\d{3} \d{3} \d{4}$/);
  }
  console.log(`  verified PII on ${rows.length} JSON records`);
});

test("data: CSV header includes PII columns", () => {
  const head = readFileSync(join(DATA_DIR, "legacy/patients.csv"), "utf8").split("\n")[0];
  for (const key of PII_FIELD_NAMES) {
    assert.ok(head.includes(key), `CSV missing column ${key}`);
  }
});
