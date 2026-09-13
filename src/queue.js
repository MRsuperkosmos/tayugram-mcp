// A single-consumer queue that serializes "mutating" actions and paces them
// like a human: a jittered minimum gap between actions plus a hard per-minute
// cap as a safety fuse. Read-only actions do NOT go through here.

export class RateLimitedQueue {
  constructor({ minGapMs = 1500, maxGapMs = 4000, maxPerMinute = 20 } = {}) {
    this.minGapMs = minGapMs;
    this.maxGapMs = maxGapMs;
    this.maxPerMinute = maxPerMinute;
    this._chain = Promise.resolve();
    this._lastRunAt = 0;
    this._recent = [];
  }

  _jitter() {
    return this.minGapMs + Math.random() * (this.maxGapMs - this.minGapMs);
  }

  _sleep(ms) {
    return new Promise((r) => setTimeout(r, Math.max(0, ms)));
  }

  async _waitForSlot() {
    for (;;) {
      const now = Date.now();
      this._recent = this._recent.filter((t) => now - t < 60_000);
      if (this._recent.length < this.maxPerMinute) break;
      await this._sleep(60_000 - (now - this._recent[0]) + 50);
    }
    const gap = this._jitter();
    const since = Date.now() - this._lastRunAt;
    if (since < gap) await this._sleep(gap - since);
  }

  /** Enqueue a mutating action. Returns a promise for its result. */
  run(taskFn) {
    const result = this._chain.then(async () => {
      await this._waitForSlot();
      this._lastRunAt = Date.now();
      this._recent.push(this._lastRunAt);
      return taskFn();
    });
    this._chain = result.then(() => undefined, () => undefined);
    return result;
  }
}
