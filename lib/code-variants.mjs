/** QR / barcode matrix: different SDK code paths and symbologies. */
export const CODE_VARIANTS = [
  { label: "qr-full", kind: "qr", symbology: "qrcode", embedProof: true, format: "svg" },
  { label: "qr-compact", kind: "qr", symbology: "qrcode", embedProof: false, format: "svg" },
  { label: "qr-png", kind: "qr", symbology: "qrcode", embedProof: true, format: "png" },
  { label: "bc-code128", kind: "barcode", symbology: "code128", embedProof: false, format: "svg" },
  { label: "bc-pdf417", kind: "barcode", symbology: "pdf417", embedProof: false, format: "svg" },
  { label: "bc-datamatrix", kind: "barcode", symbology: "datamatrix", embedProof: false, format: "svg" },
];

/** How to produce a proof before encoding. */
export const PROVE_PATHS = [
  "proveFromCheck",
  "checkAndProve",
  "generateCodeFromCheck",
  "generateCodeFromProve",
  "proveThenGenerateCode",
];

export function pickCodeVariant(index, rng = Math.random) {
  return CODE_VARIANTS[index % CODE_VARIANTS.length];
}

export function pickProvePath(index) {
  return PROVE_PATHS[index % PROVE_PATHS.length];
}
