import { DEFAULT_AFFIX_API_BASE } from "@affix-io/sdk-light";

/**
 * Intentional non-success API calls so hub "Failed (24h)" reflects controlled errors.
 * Each call uses the real key; auth passes; handler returns 4xx.
 */
export const EXPECTED_FAILURE_CASES = [
  {
    id: "attest-missing-payload",
    method: "POST",
    path: "/api/attest",
    body: {},
    expectStatus: 400,
  },
  {
    id: "attest-invalid-payload-type",
    method: "POST",
    path: "/api/attest",
    body: { payload: "not-an-object" },
    expectStatus: 400,
  },
  {
    id: "attest-verify-no-attestation",
    method: "POST",
    path: "/api/attest/verify",
    body: { payload: { proof_id: "test", circuit_id: "simple_yesno" } },
    expectStatus: 400,
  },
  {
    id: "merkle-audit-bad-digest",
    method: "POST",
    path: "/v1/merkle/audit",
    body: { digest: "not-valid-hex", circuit_id: "simple_yesno" },
    expectStatus: 400,
  },
  {
    id: "merkle-audit-batch-empty",
    method: "POST",
    path: "/v1/merkle/audit/batch",
    body: { items: [] },
    expectStatus: 400,
  },
  {
    id: "merkle-verify-proof-invalid",
    method: "POST",
    path: "/v1/merkle/verify-proof",
    body: { leaf_hash: "abc", root: "def", proof: [] },
    expectStatus: 400,
  },
  {
    id: "circuit-verify-proof-too-short",
    method: "POST",
    path: "/v1/circuits/simple_yesno/verify",
    body: { proof: "deadbeef" },
    expectStatus: 400,
  },
  {
    id: "circuit-verify-garbage-hex",
    method: "POST",
    path: "/v1/circuits/simple_yesno/verify",
    body: { proof: "0".repeat(64) },
    expectStatus: 400,
  },
];

export async function rawApiCall(apiKey, apiBase, { method, path, body }) {
  const url = `${apiBase.replace(/\/$/, "")}${path}`;
  const res = await fetch(url, {
    method,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      "X-API-Key": apiKey,
      "User-Agent": "AffixIO-Testing/1.0",
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, ok: res.ok, data };
}

export async function runExpectedApiFailures(apiKey, limiter, report, opts = {}) {
  const apiBase = opts.apiBase ?? DEFAULT_AFFIX_API_BASE;
  const cases = opts.cases ?? EXPECTED_FAILURE_CASES;
  let injected = 0;

  for (const testCase of cases) {
    const row = {
      store: "_control",
      scenario: `expected-api-failure:${testCase.id}`,
      expectedPass: false,
      expectedApiFailure: true,
      path: testCase.path,
    };
    try {
      const result = await limiter.wrap(() =>
        rawApiCall(apiKey, apiBase, {
          method: testCase.method,
          path: testCase.path,
          body: testCase.body,
        }),
      );
      row.httpStatus = result.status;
      if (result.ok) {
        row.error = `expected ${testCase.expectStatus}+ failure, got ${result.status} success`;
        report.add(row);
        continue;
      }
      if (result.status < 400) {
        row.error = `expected 4xx, got ${result.status}`;
        report.add(row);
        continue;
      }
      row.injected = true;
      injected++;
      report.add(row);
    } catch (err) {
      row.error = err.message;
      report.add(row);
    }
  }

  return injected;
}
