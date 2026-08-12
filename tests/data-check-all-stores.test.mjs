import { strict as assert } from "node:assert";
import test from "node:test";
import { openDataStore, runDataCheck, fieldsExactMatch, MongoDocumentStore } from "@affix-io/sdk-light";
import { readFileSync } from "node:fs";
import { loadManifest, openStoreFromManifest, sampleQuery } from "../lib/stores.mjs";
import { DATA_DIR } from "../lib/config.mjs";
import { join } from "node:path";

test("data-check: every manifest store returns a lookup", async () => {
  const manifest = loadManifest();
  let passed = 0;
  for (const entry of manifest.stores) {
    const store = openStoreFromManifest(entry);
    const query = sampleQuery(entry, "in_ed");
    const result = await runDataCheck(store, query);
    assert.ok(result, `no result for ${entry.kind} (${entry.path})`);
    assert.equal(typeof result.fields.claim, "string");
    assert.equal(typeof result.fields.required, "string");
    assert.equal(result.pass, result.fields.claim === result.fields.required);
    assert.ok(fieldsExactMatch(result.fields, result.fields));
    passed++;
  }
  console.log(`  checked ${passed} store adapters`);
});

test("data-check: NDJSON lines load via MongoDocumentStore", async () => {
  const text = readFileSync(join(DATA_DIR, "modern/patients.ndjson"), "utf8");
  const docs = text
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
  const store = new MongoDocumentStore(docs, "id");
  const result = await runDataCheck(store, {
    id: "M-0001",
    required: "in_ed",
    claimField: "status",
  });
  assert.ok(result);
  assert.equal(result.source, "mongo_document");
});

test("data-check: large XML file has hundreds of records", async () => {
  const store = openDataStore({
    kind: "xml",
    path: join(DATA_DIR, "patients-large.xml"),
    recordTag: "patient",
  });
  const hits = [];
  for (let i = 1; i <= 10; i++) {
    const id = `XL-${String(i).padStart(4, "0")}`;
    const r = await store.lookup({ id, required: "in_ed", claimField: "status" });
    if (r) hits.push(r);
  }
  assert.ok(hits.length >= 1, "expected at least one XL record");
  const tail = await store.lookup({
    id: "XL-0600",
    required: "declined",
    claimField: "status",
  });
  assert.ok(tail, "XL-0600 should exist in large XML");
});

test("data-check: miss returns null", async () => {
  const manifest = loadManifest();
  const jsonEntry = manifest.stores.find((s) => s.kind === "json");
  const store = openStoreFromManifest(jsonEntry);
  const miss = await runDataCheck(store, {
    id: "DOES-NOT-EXIST-9999",
    required: "in_ed",
    claimField: "status",
  });
  assert.equal(miss, null);
});

test("data-check: key_value scalar and object shapes", async () => {
  const manifest = loadManifest();
  const kvEntry = manifest.stores.find((s) => s.kind === "key_value");
  const store = openStoreFromManifest(kvEntry);
  const obj = await runDataCheck(store, {
    id: "P-0001",
    required: "in_ed",
    claimField: "status",
  });
  assert.ok(obj);
  const scalar = await runDataCheck(store, {
    id: "KV-SCALAR-01",
    required: "held",
    claimField: "claim",
  });
  assert.ok(scalar?.pass);
});
