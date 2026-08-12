import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR } from "./config.mjs";
import { buildCheckQuery } from "./query-profile.mjs";

const PREFIX_BY_KIND = {
  json: "P",
  key_value: "P",
  mongo: "M",
  redis_export: "R",
  csv: "C",
  tsv: "T",
  pipe: "PIPE",
  semicolon: "S",
  fixed_width: "FW",
  dbf: "D",
  xml: "X",
  ldif: "L",
  ini: "I",
  sql_script: "SQL",
  oracle: "ORA",
};

function padId(prefix, n) {
  if (prefix === "ORA") return `${prefix}-${String(n).padStart(3, "0")}`;
  if (prefix === "PIPE") return `${prefix}-${String(n).padStart(4, "0")}`;
  return `${prefix}-${String(n).padStart(4, "0")}`;
}

function shuffle(arr, rng = Math.random) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Load id + status hints from file when cheap; else synthesise from prefix. */
export function listRecordRefs(entry, max = 150) {
  const path = join(DATA_DIR, entry.path);
  const kind = entry.kind;

  if (kind === "json") {
    return JSON.parse(readFileSync(path, "utf8")).slice(0, max).map((r) => ({
      id: r.id,
      status: r.status,
    }));
  }

  if (kind === "key_value") {
    const kv = JSON.parse(readFileSync(path, "utf8"));
    return Object.entries(kv)
      .filter(([, v]) => v && typeof v === "object" && v.status)
      .slice(0, max)
      .map(([id, v]) => ({ id, status: v.status }));
  }

  if (kind === "mongo") {
    return JSON.parse(readFileSync(path, "utf8"))
      .slice(0, max)
      .map((r) => ({ id: r.id, status: r.status }));
  }

  if (kind === "csv" || kind === "semicolon") {
    const delim = kind === "semicolon" ? ";" : ",";
    const lines = readFileSync(path, "utf8").trim().split(/\r?\n/).slice(1);
    return lines.slice(0, max).map((line) => {
      const [id, status] = line.split(delim);
      return { id, status };
    });
  }

  if (kind === "tsv") {
    return readFileSync(path, "utf8")
      .trim()
      .split(/\r?\n/)
      .slice(1, max + 1)
      .map((line) => {
        const [id, status] = line.split("\t");
        return { id, status };
      });
  }

  if (kind === "pipe") {
    return readFileSync(path, "utf8")
      .trim()
      .split(/\r?\n/)
      .filter((l) => l && !l.startsWith("#"))
      .slice(0, max)
      .map((line) => {
        const [id, status] = line.split("|");
        return { id, status };
      });
  }

  if (kind === "oracle") {
    return Array.from({ length: Math.min(max, 50) }, (_, i) => ({
      id: padId("ORA", i + 1),
      status: null,
    }));
  }

  if (kind === "xml" && entry.path?.includes("large")) {
    return Array.from({ length: Math.min(max, 600) }, (_, i) => ({
      id: `XL-${String(i + 1).padStart(4, "0")}`,
      status: null,
    }));
  }

  const prefix = PREFIX_BY_KIND[kind] ?? "P";
  const limit = kind === "oracle" ? 50 : max;
  return Array.from({ length: limit }, (_, i) => ({
    id: padId(prefix, i + 1),
    status: null,
  }));
}

export function pickRandomRecords(entry, count, rng = Math.random) {
  const pool = listRecordRefs(entry);
  return shuffle(pool, rng).slice(0, count);
}

/** Policy that should pass for this record's status. */
export function passingRequired(status) {
  return status ?? "in_ed";
}

/** Policy that should fail unless status accidentally matches. */
export function failingRequired(status) {
  const s = status ?? "in_ed";
  const options = ["discharged", "waiting", "transferred", "home", "held", "approved", "declined", "in_ed"];
  const fail = options.find((o) => o !== s);
  return fail ?? "discharged";
}

export function buildQuery(record, required, claimField = "status") {
  return buildCheckQuery(record, required, claimField);
}
