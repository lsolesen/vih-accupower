export class ForcePlateSimulator {
  constructor() {
    this.standingWeightN = 785;
    this.isOnPlate = true;
    this.queue = [];
  }

  setBodyWeightKg(kg) {
    this.standingWeightN = Math.max(200, (Number(kg) || 80) * 9.81);
  }

  triggerScenario(kind, sampleRateHz = 200) {
    const hz = Math.max(50, sampleRateHz);
    const noise = () => (Math.random() - 0.5) * 6;
    const bw = this.standingWeightN;

    if (kind === "step_on") {
      this.isOnPlate = true;
      for (let i = 0; i < hz * 0.4; i++) {
        this.queue.push({ fx: noise() * 1.5, fy: noise() * 1.5, fz: bw + noise() * 2, copX: noise() * 0.3, copY: noise() * 0.3 });
      }
      return;
    }

    if (kind === "step_off") {
      this.isOnPlate = false;
      return;
    }

    this.isOnPlate = true;
    for (let i = 0; i < hz * 1.0; i++) {
      this.queue.push({ fx: noise(), fy: noise(), fz: bw + noise(), copX: noise() * 0.25, copY: noise() * 0.25 });
    }

    if (kind === "imtp" || kind === "imtp_dip") {
      if (kind === "imtp_dip") {
        // Bevidst mod-dip på -140 N før træk for at demonstrere kvalitetsadvarsel
        const dipSteps = Math.round(hz * 0.18);
        for (let i = 0; i < dipSteps; i++) {
          const x = i / dipSteps;
          this.queue.push({ fx: noise(), fy: 20, fz: bw - 140 * Math.sin(x * Math.PI) + noise(), copX: -0.5, copY: 0.4 });
        }
      }
      const pullSteps = Math.round(hz * 1.1);
      const peakFz = bw * 2.9;
      for (let i = 0; i < pullSteps; i++) {
        const p = i / pullSteps;
        const ease = 1 - Math.pow(1 - p, 2.4);
        this.queue.push({
          fx: 35 * ease + noise() * 2,
          fy: -95 * ease + noise() * 2,
          fz: bw + (peakFz - bw) * ease + noise() * 2.5,
          copX: -1.4 * ease + noise() * 0.3,
          copY: 1.8 * ease + noise() * 0.3
        });
      }
      for (let i = 0; i < Math.round(hz * 2.2); i++) {
        const decay = 1 - (i / (hz * 2.2)) * 0.1;
        this.queue.push({
          fx: 35 * decay + noise() * 2.5,
          fy: -95 * decay + noise() * 2.5,
          fz: bw + (peakFz - bw) * decay + noise() * 3,
          copX: -1.4 + noise() * 0.35,
          copY: 1.8 + noise() * 0.35
        });
      }
      for (let i = 0; i < Math.round(hz * 0.5); i++) {
        this.queue.push({ fx: noise(), fy: noise(), fz: bw + noise(), copX: noise() * 0.25, copY: noise() * 0.25 });
      }
      return;
    }

    if (kind === "cmj_arms" || kind === "cmj_no_arms") {
      const armFactor = kind === "cmj_arms" ? 1.16 : 1.0;
      const unweightN = Math.round(hz * 0.35);
      const propN = Math.round(hz * 0.32);
      const flightN = Math.round(hz * 0.52);

      for (let i = 0; i < unweightN; i++) {
        const x = i / unweightN;
        this.queue.push({ fx: -15 * Math.sin(x * Math.PI), fy: 45 * Math.sin(x * Math.PI), fz: bw - bw * 0.42 * Math.sin(x * Math.PI) + noise(), copX: -0.8 * x, copY: 1.1 * x });
      }
      for (let i = 0; i < propN; i++) {
        const x = i / propN;
        this.queue.push({ fx: 25 * Math.sin(x * Math.PI), fy: -80 * Math.sin(x * Math.PI), fz: bw + bw * 1.35 * armFactor * Math.sin(x * Math.PI) + noise() * 2, copX: -0.4, copY: 2.2 * x });
      }
      for (let i = 0; i < flightN; i++) this.queue.push({ fx: 0, fy: 0, fz: Math.max(0, noise() * 0.5), copX: 0, copY: 0 });
      for (let i = 0; i < Math.round(hz * 0.25); i++) {
        const x = i / (hz * 0.25);
        this.queue.push({ fx: -30 * Math.sin(x * Math.PI), fy: 110 * Math.sin(x * Math.PI), fz: bw + bw * 2.1 * Math.sin(x * Math.PI) + noise() * 2, copX: noise() * 0.5, copY: -1.4 });
      }
      for (let i = 0; i < Math.round(hz * 0.8); i++) {
        this.queue.push({ fx: noise(), fy: noise(), fz: bw + noise(), copX: noise() * 0.25, copY: noise() * 0.25 });
      }
      return;
    }

    if (kind === "squat_jump") {
      const propN = Math.round(hz * 0.34);
      const flightN = Math.round(hz * 0.46);
      for (let i = 0; i < propN; i++) {
        const x = i / propN;
        this.queue.push({ fx: 18 * Math.sin(x * Math.PI), fy: -65 * Math.sin(x * Math.PI), fz: bw + bw * 1.2 * Math.sin(x * Math.PI) + noise() * 2, copX: 0.2, copY: 1.5 });
      }
      for (let i = 0; i < flightN; i++) this.queue.push({ fx: 0, fy: 0, fz: Math.max(0, noise() * 0.5), copX: 0, copY: 0 });
      for (let i = 0; i < Math.round(hz * 0.25); i++) {
        const x = i / (hz * 0.25);
        this.queue.push({ fx: -22 * Math.sin(x * Math.PI), fy: 90 * Math.sin(x * Math.PI), fz: bw + bw * 1.9 * Math.sin(x * Math.PI) + noise() * 2, copX: noise() * 0.4, copY: -1.0 });
      }
      for (let i = 0; i < Math.round(hz * 0.7); i++) {
        this.queue.push({ fx: noise(), fy: noise(), fz: bw + noise(), copX: noise() * 0.25, copY: noise() * 0.25 });
      }
      return;
    }

    if (kind === "drop_jump") {
      const dropN = Math.round(hz * 0.28);
      const contactN = Math.round(hz * 0.22);
      const jumpFlightN = Math.round(hz * 0.48);

      for (let i = 0; i < dropN; i++) this.queue.push({ fx: 0, fy: 0, fz: Math.max(0, noise() * 0.5), copX: 0, copY: 0 });
      for (let i = 0; i < contactN; i++) {
        const x = i / contactN;
        this.queue.push({ fx: 40 * Math.sin(x * Math.PI), fy: 120 * Math.sin(x * Math.PI), fz: bw + bw * 2.6 * Math.sin(x * Math.PI) + noise() * 3, copX: noise() * 0.6, copY: 1.8 });
      }
      for (let i = 0; i < jumpFlightN; i++) this.queue.push({ fx: 0, fy: 0, fz: Math.max(0, noise() * 0.5), copX: 0, copY: 0 });
      for (let i = 0; i < Math.round(hz * 0.25); i++) {
        const x = i / (hz * 0.25);
        this.queue.push({ fx: -25 * Math.sin(x * Math.PI), fy: 85 * Math.sin(x * Math.PI), fz: bw + bw * 2.0 * Math.sin(x * Math.PI) + noise() * 2, copX: noise() * 0.5, copY: -1.2 });
      }
      for (let i = 0; i < Math.round(hz * 0.8); i++) {
        this.queue.push({ fx: noise(), fy: noise(), fz: bw + noise(), copX: noise() * 0.25, copY: noise() * 0.25 });
      }
    }
  }

  nextSample() {
    if (this.queue.length > 0) return this.queue.shift();
    const noise = () => (Math.random() - 0.5) * 5;
    if (!this.isOnPlate) return { fx: 0, fy: 0, fz: noise() * 0.4, copX: 0, copY: 0 };
    return { fx: noise() * 1.2, fy: noise() * 1.2, fz: this.standingWeightN + noise(), copX: noise() * 0.2, copY: noise() * 0.2 };
  }
}
