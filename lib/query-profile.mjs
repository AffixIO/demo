import { PII_FIELD_NAMES } from "./synthetic-pii.mjs";

/** Fields pulled into data-check (includes PII to exercise the privacy boundary). */
export const CHECK_SELECT_FIELDS = ["ward", "site", ...PII_FIELD_NAMES];

export function buildCheckQuery(record, required, claimField = "status") {
  return {
    id: record.id,
    required,
    claimField,
    select: CHECK_SELECT_FIELDS,
  };
}
