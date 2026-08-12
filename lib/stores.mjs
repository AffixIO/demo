import { readFileSync } from "node:fs";
import { join } from "node:path";
import { openDataStore } from "@affix-io/sdk-light";
import { DATA_DIR } from "./config.mjs";
import { buildCheckQuery } from "./query-profile.mjs";

let _manifest;

export function loadManifest() {
  if (!_manifest) {
    _manifest = JSON.parse(readFileSync(join(DATA_DIR, "manifest.json"), "utf8"));
  }
  return _manifest;
}

export function openStoreFromManifest(entry) {
  const path = join(DATA_DIR, entry.path);
  const opts = { kind: entry.kind, path };
  if (entry.table) opts.table = entry.table;
  if (entry.idColumn) opts.idColumn = entry.idColumn;
  if (entry.idField) opts.idField = entry.idField;
  if (entry.fixedFields) opts.fixedFields = entry.fixedFields;
  if (entry.kind === "oracle") opts.dialect = "oracle";
  return openDataStore(opts);
}

export function sampleQuery(entry, required) {
  const policyRequired = required ?? entry.sample_required ?? "in_ed";
  return buildCheckQuery({ id: entry.sample_id }, policyRequired, "status");
}
