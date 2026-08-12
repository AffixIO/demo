import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const DATA_DIR = join(ROOT, "data");

/** Public demo key for api.affix-io.com (rate-limited, no production data). Override with AFFIX_API_KEY. */
export const DEMO_API_KEY =
  process.env.AFFIX_API_KEY ??
  "demo_8be462d6b2ce64216f23b3a544f98d6a0860fc635011b34c5b178ae78cfd05af";

/** @deprecated Use DEMO_API_KEY */
export const API_KEY = DEMO_API_KEY;

/** Matches demo key quota on api.affix-io.com */
export const MAX_OPS_PER_SEC = Number(process.env.AFFIX_MAX_OPS_PER_SEC ?? "4");
