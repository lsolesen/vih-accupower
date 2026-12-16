export class LowPassFilter {
  constructor(cutoffHz = 25, sampleRateHz = 200) {
    this.cutoffHz = cutoffHz;
    this.sampleRateHz = sampleRateHz;
    this.state = null;
    this.recomputeAlpha();
  }

  recomputeAlpha() {
    const dt = 1 / Math.max(1, this.sampleRateHz);
    const rc = 1 / (2 * Math.PI * Math.max(0.5, this.cutoffHz));
    this.alpha = dt / (rc + dt);
  }

  configure(sampleRateHz, cutoffHz = 25) {
    this.sampleRateHz = sampleRateHz;
    this.cutoffHz = cutoffHz;
    this.recomputeAlpha();
  }

  reset() { this.state = null; }

  step(value) {
    if (this.state === null || !Number.isFinite(this.state)) {
      this.state = value;
      return value;
    }
    this.state = this.state + this.alpha * (value - this.state);
    return this.state;
  }
}
