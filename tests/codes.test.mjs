import { strict as assert } from "node:assert";
import test from "node:test";
import {
  AffixLightSDK,
  packCarrier,
  unpackCarrier,
  isZkCarrier,
  renderQrSvg,
} from "@affix-io/sdk-light";
import { RateLimiter } from "../lib/rate-limiter.mjs";
import { API_KEY, MAX_OPS_PER_SEC } from "../lib/config.mjs";

const limiter = new RateLimiter(MAX_OPS_PER_SEC, { allowBurst: false });

test("codes: generate QR from offline prove", async () => {
  const sdk = new AffixLightSDK({
    apiKey: API_KEY,
    autoFlush: false,
    storageDir: "/tmp/affix-light-test-codes",
  });
  try {
    const code = await limiter.wrap(() =>
      sdk.generateCodeFromProve({
        mode: "offline",
        circuitId: "simple_yesno",
        credential: { claim_value: "ticket_ok" },
        context: {
          secret: "0xqr1",
          context_id: "0xqrc1",
          required_claim_hash: "ticket_ok",
        },
        kind: "qr",
        format: "svg",
      }),
    );
    assert.ok(code.carrier);
    assert.ok(isZkCarrier(code.carrier));
    const svg = await renderQrSvg(code.carrier);
    assert.ok(typeof svg === "string");
    assert.ok(svg.includes("<svg"));
    const unpacked = unpackCarrier(code.carrier);
    assert.ok(unpacked.proof_digest);
  } finally {
    sdk.dispose();
  }
});

test("codes: pack and unpack compact carrier round-trip", () => {
  const header = {
    version: 1,
    mode: "compact",
    circuit_id: "simple_yesno",
    decision: "yes",
    max_uses: 0,
    exp: Math.floor(Date.now() / 1000) + 86400,
    valid_from: 0,
    code_id: "b".repeat(32),
    proof_digest: "a".repeat(64),
  };
  const carrier = packCarrier(header);
  assert.ok(isZkCarrier(carrier));
  const back = unpackCarrier(carrier);
  assert.equal(back.decision, "yes");
  assert.equal(back.proof_digest, header.proof_digest);
});
