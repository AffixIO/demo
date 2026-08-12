/**
 * Token-bucket rate limiter. Default cap: 10 operations per second.
 */
export class RateLimiter {
  #maxPerSec;
  #tokens;
  #lastRefill;
  #allowBurst;

  constructor(maxPerSec = 10, options = {}) {
    this.#maxPerSec = maxPerSec;
    this.#allowBurst = options.allowBurst !== false;
    this.#tokens = this.#allowBurst ? maxPerSec : 0;
    this.#lastRefill = Date.now();
  }

  #refill() {
    const now = Date.now();
    const elapsed = (now - this.#lastRefill) / 1000;
    if (elapsed <= 0) return;
    this.#tokens = Math.min(this.#maxPerSec, this.#tokens + elapsed * this.#maxPerSec);
    this.#lastRefill = now;
  }

  async acquire() {
    for (;;) {
      this.#refill();
      if (this.#tokens >= 1) {
        this.#tokens -= 1;
        return;
      }
      const waitMs = Math.ceil(((1 - this.#tokens) / this.#maxPerSec) * 1000);
      await new Promise((r) => setTimeout(r, Math.max(waitMs, 10)));
    }
  }

  async wrap(fn) {
    await this.acquire();
    return fn();
  }
}

export const defaultLimiter = new RateLimiter(10, { allowBurst: false });
