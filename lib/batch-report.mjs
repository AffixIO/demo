export class BatchReport {
  #rows = [];
  #falsePositives = [];

  add(row) {
    this.#rows.push(row);
    if (row.falsePositive) this.#falsePositives.push(row);
  }

  get counts() {
    const c = {
      total: this.#rows.length,
      pass: 0,
      fail: 0,
      errors: 0,
      falsePositives: this.#falsePositives.length,
      admitted: 0,
      rejected: 0,
      expectedApiFailures: 0,
    };
    for (const r of this.#rows) {
      if (r.expectedApiFailure && r.injected) c.expectedApiFailures++;
      if (r.error && !r.expectedApiFailure) c.errors++;
      else if (r.expectedApiFailure) {
        /* counted above */
      } else if (r.expectedPass) c.pass++;
      else if (!r.skipped) c.fail++;
      if (r.scanAdmitted === true) c.admitted++;
      if (r.scanAdmitted === false) c.rejected++;
    }
    return c;
  }

  summaryLines() {
    const c = this.counts;
    return [
      `Total scenarios: ${c.total}`,
      `Expected pass: ${c.pass} | Expected fail: ${c.fail} | Errors: ${c.errors}`,
      `Scan admitted: ${c.admitted} | Scan rejected: ${c.rejected}`,
      `Expected API failures (hub Failed 24h): ${c.expectedApiFailures}`,
      `FALSE POSITIVES: ${c.falsePositives}`,
    ];
  }

  falsePositiveDetails() {
    return this.#falsePositives;
  }

  rows() {
    return this.#rows;
  }
}

export function assertNoFalsePositive(report) {
  const fps = report.falsePositiveDetails();
  if (fps.length) {
    const sample = fps
      .slice(0, 5)
      .map((f) => `${f.store}/${f.scenario}: ${f.detail}`)
      .join("\n");
    throw new Error(`${fps.length} false positive(s) detected:\n${sample}`);
  }
}
