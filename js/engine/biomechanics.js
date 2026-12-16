const GRAVITY = 9.81;

export const TEST_SPECS = {
  imtp: {
    id: "imtp",
    title: "IMTP — Isometric Mid-Thigh Pull",
    desc: "Rullende buffer: 1,0 s før træk + 4,0 s træk. Beregner RFD (100/200/250 ms), net-impulser, % af Peak og kvalitetstjek.",
    preSec: 1.0,
    postSec: 4.0,
    triggerDeltaN: 45
  },
  drop_jump: {
    id: "drop_jump",
    title: "Drop Jump",
    desc: "Registrerer drop/svæv, kontakttid (GCT), net-impuls, hoppehøjde (cm) og RSI.",
    preSec: 1.2,
    postSec: 2.5,
    triggerDeltaN: 35
  },
  cmj_arms: {
    id: "cmj_arms",
    title: "CMJ m/ armsving",
    desc: "Countermovement Jump med armsving. Impuls-momentum hoppehøjde (cm), netto-impuls og peak effekt (W).",
    preSec: 1.2,
    postSec: 2.2,
    triggerDeltaN: 35
  },
  cmj_no_arms: {
    id: "cmj_no_arms",
    title: "CMJ u/ armsving",
    desc: "Countermovement Jump med hænder på hoften.",
    preSec: 1.2,
    postSec: 2.2,
    triggerDeltaN: 35
  },
  squat_jump: {
    id: "squat_jump",
    title: "Squat Jump",
    desc: "Koncentrisk hop fra statisk dyb position (tjekker automatisk for mod-dip).",
    preSec: 1.2,
    postSec: 2.2,
    triggerDeltaN: 40
  }
};

function computeMeanSd(arr) {
  if (!arr.length) return { mean: 0, sd: 0 };
  const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
  const variance = arr.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / arr.length;
  return { mean, sd: Math.sqrt(variance) };
}

function integrateNetImpulse(fzArr, baseline, startIdx, endIdx, dt) {
  const s = Math.max(0, startIdx);
  const e = Math.min(fzArr.length - 1, endIdx);
  if (e <= s) return 0;
  let imp = 0;
  for (let i = s + 1; i <= e; i++) {
    const f1 = fzArr[i - 1] - baseline;
    const f2 = fzArr[i] - baseline;
    imp += 0.5 * (f1 + f2) * dt;
  }
  return imp;
}

export function analyzeTrial({ testType, samples, sampleRateHz, bodyWeightN, athleteName }) {
  const dt = 1 / Math.max(25, sampleRateHz || 200);
  const bw = Math.max(150, bodyWeightN || 785);
  const mass = bw / GRAVITY;

  const fzArr = samples.map((s) => s.fz);
  const peakGrossN = Math.max(...fzArr);
  const peakIdx = fzArr.indexOf(peakGrossN);
  const peakNetN = peakGrossN - bw;
  const relativePeakNKg = peakGrossN / mass;

  const peakSample = samples[peakIdx] || { fx: 0, fy: 0 };
  const peakHorizN = Math.hypot(peakSample.fx || 0, peakSample.fy || 0);

  // Rolig baseline i starten af klippet (første 0,5 s)
  const baseCount = Math.max(10, Math.min(samples.length, Math.round(0.5 * sampleRateHz)));
  const baseSlice = fzArr.slice(0, baseCount);
  const { mean: baselineFz, sd: baselineSd } = computeMeanSd(baseSlice);

  // Onset-detektion (5 SD eller mindst 25 N / 4% BW)
  const onsetThreshold = Math.max(25, baselineSd * 5, bw * 0.04);
  let onsetIdx = baseCount;
  for (let i = baseCount; i < fzArr.length; i++) {
    const diff = testType === "imtp" || testType === "squat_jump"
      ? fzArr[i] - baselineFz
      : Math.abs(fzArr[i] - baselineFz);
    if (diff > onsetThreshold) {
      onsetIdx = Math.max(0, i - Math.round(0.015 * sampleRateHz));
      break;
    }
  }

  // Hjælpefunktion til RFD, kraft og netto-impuls i vindue (ms) efter onset
  const windowStats = (ms) => {
    const idx = Math.min(fzArr.length - 1, onsetIdx + Math.round((ms / 1000) * sampleRateHz));
    const elapsed = Math.max(dt, (idx - onsetIdx) * dt);
    const forceAtT = fzArr[idx];
    const netForceAtT = Math.max(0, forceAtT - baselineFz);
    const rfd = Math.max(0, (forceAtT - fzArr[onsetIdx]) / elapsed);
    const impulseNs = integrateNetImpulse(fzArr, baselineFz, onsetIdx, idx, dt);
    const pctOfPeakNet = peakNetN > 20 ? Math.min(100, (netForceAtT / peakNetN) * 100) : 0;
    const pctOfPeakGross = peakGrossN > 20 ? Math.min(100, (forceAtT / peakGrossN) * 100) : 0;
    return {
      idx,
      forceN: Number(forceAtT.toFixed(1)),
      rfdNs: Math.round(rfd),
      impulseNs: Number(impulseNs.toFixed(1)),
      pctPeak: Math.round(pctOfPeakGross),
      pctPeakNet: Math.round(pctOfPeakNet)
    };
  };

  const w100 = windowStats(100);
  const w200 = windowStats(200);
  const w250 = windowStats(250);

  // Kvalitetskontrol / fejlmeddelelser
  const issues = [];
  if (baselineSd > 25 && testType !== "drop_jump") {
    issues.push({
      severity: "warn",
      code: "UNSTABLE_BASELINE",
      text: `Urolig stilstand før start (SD: ${baselineSd.toFixed(1)} N > 25 N). Stå helt stille før start.`
    });
  }

  // Tjek for countermovement (mod-dip) i de sidste 0,4 s før onset ved IMTP og Squat Jump
  if (testType === "imtp" || testType === "squat_jump") {
    const dipStart = Math.max(0, onsetIdx - Math.round(0.45 * sampleRateHz));
    const preOnsetSlice = fzArr.slice(dipStart, Math.max(dipStart + 1, onsetIdx));
    const minPreOnset = Math.min(...preOnsetSlice);
    const dipN = baselineFz - minPreOnset;
    const dipLimit = Math.max(50, bw * 0.05);
    if (dipN > dipLimit) {
      issues.push({
        severity: "error",
        code: "COUNTERMOVEMENT_DIP",
        text: `Mod-dip registreret før start (-${Math.round(dipN)} N). Ødelægger RFD og ren start.`
      });
    }
  }

  if (testType === "imtp") {
    // Tjek for høj forspænding ift. kropsvægt
    const pretensionN = baselineFz - bw;
    if (pretensionN > 120) {
      issues.push({
        severity: "warn",
        code: "HIGH_PRETENSION",
        text: `Høj forspænding før træk (+${Math.round(pretensionN)} N over kropsvægt). Hold let kontakt til stangen.`
      });
    } else if (pretensionN < -100) {
      issues.push({
        severity: "error",
        code: "BW_MISMATCH",
        text: `Baseline (${Math.round(baselineFz)} N) ligger langt under registreret kropsvægt (${Math.round(bw)} N). Tjek Tare & Vejning.`
      });
    }

    if (peakNetN < 150) {
      issues.push({
        severity: "error",
        code: "LOW_PULL",
        text: `Meget lavt nettotræk (${Math.round(peakNetN)} N). Trak atleten igennem, eller skal vægt/enhed tjekkes?`
      });
    }

    if (peakGrossN > 200 && peakHorizN / peakGrossN > 0.15) {
      issues.push({
        severity: "warn",
        code: "SKEW_VECTOR",
        text: `Skæv trækretning (horisontal kraft ${Math.round(peakHorizN)} N = ${Math.round((peakHorizN / peakGrossN) * 100)}% af Fz).`
      });
    }

    const timeToPeakMs = Math.round(Math.max(0, (peakIdx - onsetIdx) * dt * 1000));
    const totalImpulseToPeakNs = Number(
      integrateNetImpulse(fzArr, baselineFz, onsetIdx, peakIdx, dt).toFixed(1)
    );

    const qualityStatus = issues.some((i) => i.severity === "error")
      ? "error"
      : issues.length > 0
      ? "warn"
      : "ok";

    return {
      id: "trial_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
      timestamp: new Date().toLocaleTimeString("da-DK"),
      athleteName,
      testType,
      testLabel: TEST_SPECS[testType].title,
      sampleRateHz,
      bodyWeightN: Number(bw.toFixed(1)),
      bodyWeightKg: Number(mass.toFixed(1)),
      primaryMetricLabel: "Peak Force (Netto)",
      primaryMetricFormatted: `${Math.round(peakNetN)} N (${(peakNetN / GRAVITY).toFixed(1)} kg)`,
      secondaryMetricLabel: "RFD 0–200 ms",
      secondaryMetricFormatted: `${w200.rfdNs} N/s`,
      quality: { status: qualityStatus, issues },
      metrics: {
        peakForceGrossN: Number(peakGrossN.toFixed(1)),
        peakForceGrossKg: Number((peakGrossN / GRAVITY).toFixed(1)),
        peakForceNetN: Number(peakNetN.toFixed(1)),
        relativePeakNKg: Number(relativePeakNKg.toFixed(1)),
        rfd100Ns: w100.rfdNs,
        rfd200Ns: w200.rfdNs,
        rfd250Ns: w250.rfdNs,
        impulse100Ns: w100.impulseNs,
        impulse200Ns: w200.impulseNs,
        impulse250Ns: w250.impulseNs,
        totalImpulseToPeakNs,
        pctPeak100: w100.pctPeak,
        pctPeak200: w200.pctPeak,
        pctPeak250: w250.pctPeak,
        timeToPeakMs,
        peakHorizN: Math.round(peakHorizN),
        baselineSdN: Number(baselineSd.toFixed(1))
      },
      markers: {
        onsetIdx,
        rfd100Idx: w100.idx,
        rfd200Idx: w200.idx,
        rfd250Idx: w250.idx,
        peakIdx,
        takeoffIdx: -1,
        landIdx: -1
      },
      samples
    };
  }

  // Hop-tests (CMJ, Squat Jump, Drop Jump)
  const acc = fzArr.map((fz) => (fz - bw) / mass);
  const vel = new Array(acc.length).fill(0);
  for (let i = 1; i < acc.length; i++) {
    vel[i] = vel[i - 1] + 0.5 * (acc[i - 1] + acc[i]) * dt;
  }
  const power = fzArr.map((fz, i) => fz * vel[i]);
  const peakPowerW = Math.max(...power);

  let takeoffIdx = -1;
  for (let i = Math.max(onsetIdx + 5, Math.round(0.4 * sampleRateHz)); i < fzArr.length; i++) {
    if (fzArr[i] < 25) {
      takeoffIdx = i;
      break;
    }
  }

  let jumpHeightCm = 0;
  let flightTimeMs = 0;
  let gctMs = 0;
  let rsi = 0;
  let landIdx = -1;
  let netTakeoffImpulseNs = 0;

  if (takeoffIdx > 0) {
    const vTakeoff = Math.max(0, vel[Math.max(0, takeoffIdx - 1)]);
    jumpHeightCm = ((vTakeoff * vTakeoff) / (2 * GRAVITY)) * 100;
    netTakeoffImpulseNs = Number(integrateNetImpulse(fzArr, bw, onsetIdx, takeoffIdx, dt).toFixed(1));

    for (let i = takeoffIdx + 3; i < fzArr.length; i++) {
      if (fzArr[i] >= 25) {
        landIdx = i;
        break;
      }
    }
    if (landIdx > takeoffIdx) {
      flightTimeMs = Math.round((landIdx - takeoffIdx) * dt * 1000);
    }

    if (testType === "drop_jump") {
      let firstContactIdx = onsetIdx;
      for (let i = onsetIdx; i < takeoffIdx; i++) {
        if (fzArr[i] > bw + 50) {
          firstContactIdx = i;
          break;
        }
      }
      gctMs = Math.max(80, Math.round((takeoffIdx - firstContactIdx) * dt * 1000));
      rsi = jumpHeightCm / 100 / (gctMs / 1000);
      if (gctMs > 280) {
        issues.push({
          severity: "warn",
          code: "LONG_GCT",
          text: `Lang kontakttid i Drop Jump (${gctMs} ms > 250 ms). Prøv hurtigere afsæt.`
        });
      }
    }
  } else {
    const maxV = Math.max(0, ...vel);
    jumpHeightCm = ((maxV * maxV) / (2 * GRAVITY)) * 100;
    issues.push({
      severity: "error",
      code: "NO_FLIGHT_PHASE",
      text: "Ingen klar svævefase (Fz < 25 N) fundet i klippet."
    });
  }

  const qualityStatus = issues.some((i) => i.severity === "error")
    ? "error"
    : issues.length > 0
    ? "warn"
    : "ok";

  const isDropJump = testType === "drop_jump";
  return {
    id: "trial_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
    timestamp: new Date().toLocaleTimeString("da-DK"),
    athleteName,
    testType,
    testLabel: TEST_SPECS[testType].title,
    sampleRateHz,
    bodyWeightN: Number(bw.toFixed(1)),
    bodyWeightKg: Number(mass.toFixed(1)),
    primaryMetricLabel: isDropJump ? "RSI (m/s)" : "Hoppehøjde",
    primaryMetricFormatted: isDropJump ? `${rsi.toFixed(2)}` : `${jumpHeightCm.toFixed(1)} cm`,
    secondaryMetricLabel: isDropJump ? "GCT / Højde" : "Peak Effekt",
    secondaryMetricFormatted: isDropJump
      ? `${gctMs} ms / ${jumpHeightCm.toFixed(1)} cm`
      : `${Math.round(peakPowerW)} W`,
    quality: { status: qualityStatus, issues },
    metrics: {
      jumpHeightCm: Number(jumpHeightCm.toFixed(1)),
      peakPowerW: Math.round(peakPowerW),
      relativePowerWKg: Number((peakPowerW / mass).toFixed(1)),
      flightTimeMs,
      gctMs,
      rsi: Number(rsi.toFixed(2)),
      netTakeoffImpulseNs,
      rfd100Ns: w100.rfdNs,
      rfd200Ns: w200.rfdNs,
      rfd250Ns: w250.rfdNs,
      impulse100Ns: w100.impulseNs,
      impulse200Ns: w200.impulseNs,
      impulse250Ns: w250.impulseNs,
      peakForceGrossN: Number(peakGrossN.toFixed(1)),
      relativePeakNKg: Number(relativePeakNKg.toFixed(1)),
      peakHorizN: Math.round(peakHorizN)
    },
    markers: {
      onsetIdx,
      rfd100Idx: w100.idx,
      rfd200Idx: w200.idx,
      rfd250Idx: w250.idx,
      peakIdx,
      takeoffIdx,
      landIdx
    },
    samples
  };
}
