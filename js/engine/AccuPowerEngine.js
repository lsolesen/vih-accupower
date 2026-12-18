import { LowPassFilter } from "./mathFilter.js";
import { TEST_SPECS, analyzeTrial } from "./biomechanics.js";
import { ForcePlateSimulator } from "./simulator.js";
import { SerialBridge } from "./serialBridge.js";

export class AccuPowerEngine {
  constructor(onDiag = null) {
    this.mode = "sim";
    this.isConnected = false;
    this.testType = "imtp";
    this.sampleRateHz = 200;
    this.filterEnabled = true;
    this.zeroOffsetN = 0;
    this.bodyWeightKg = 80.0;
    this.athleteName = "Test-Atlet 01";

    this.workflowState = "idle";
    this.weighBuffer = [];
    this.weighTargetSamples = 0;
    this.captureRemaining = 0;
    this.captureTotal = 0;
    this.capturedBuffer = [];
    this.stallTimer = null;

    this.ringBuffer = [];
    this.maxRingSamples = 200 * 10;

    this.filterFz = new LowPassFilter(25, this.sampleRateHz);
    this.filterFx = new LowPassFilter(25, this.sampleRateHz);
    this.filterFy = new LowPassFilter(25, this.sampleRateHz);

    this.simulator = new ForcePlateSimulator();
    this.simulator.setBodyWeightKg(this.bodyWeightKg);

    this.replaySamples = [];
    this.replayRawChunks = [];
    this.replayIndex = 0;
    this.tickTimer = null;

    this.serialBridge = new SerialBridge(
      (raw) => this.ingestRawSample(raw),
      (diag) => {
        if (diag.measuredHz >= 25 && this.mode === "serial") this.effectiveSerialHz = diag.measuredHz;
        if (typeof onDiag === "function") onDiag(diag);
      },
      (reason) => this.handleConnectionLost(reason)
    );
    this.effectiveSerialHz = 0;

    this.autoTareEnabled = true;
    this.emptyQuietCount = 0;
    this.emptyQuietSum = 0;
    this.emptyRefFz = 0;
    this.lastTareAt = 0;

    this.listeners = { sample: [], status: [], trial: [], autotare: [], disconnect: [] };
  }

  getActiveHz() {
    return this.mode === "serial" && this.effectiveSerialHz >= 25 ? this.effectiveSerialHz : this.sampleRateHz;
  }

  on(event, fn) { if (this.listeners[event]) this.listeners[event].push(fn); }
  emit(event, payload) { for (const fn of this.listeners[event] || []) fn(payload); }

  setCalibration(cal) { this.serialBridge.setCalibration(cal); }
  setCalOptions(opts) { this.serialBridge.setCalOptions(opts); }

  setTestType(testType) {
    if (TEST_SPECS[testType]) {
      this.testType = testType;
      this.clearStallWatchdog();
      this.workflowState = "idle";
    }
  }

  setBodyWeightKg(kg) {
    this.bodyWeightKg = Math.max(10, Number(kg) || 80);
    this.simulator.setBodyWeightKg(this.bodyWeightKg);
  }

  setAthleteName(name) { this.athleteName = name || "Ukendt atlet"; }

  setSampleRateHz(hz) {
    this.sampleRateHz = Math.max(25, Math.min(1200, Number(hz) || 200));
    this.maxRingSamples = this.sampleRateHz * 10;
    this.filterFz.configure(this.sampleRateHz, 25);
    this.filterFx.configure(this.sampleRateHz, 25);
    this.filterFy.configure(this.sampleRateHz, 25);
    this.restartTimerIfNeeded();
  }

  setFilterEnabled(enabled) { this.filterEnabled = Boolean(enabled); }

  setAutoTareEnabled(enabled) {
    this.autoTareEnabled = Boolean(enabled);
    this.emptyQuietCount = 0;
    this.emptyQuietSum = 0;
  }

  resetStallWatchdog() {
    clearTimeout(this.stallTimer);
    if (this.workflowState === "capturing" || this.workflowState === "weighing") {
      this.stallTimer = setTimeout(() => {
        this.handleStreamStall();
      }, 1500);
    }
  }

  clearStallWatchdog() {
    clearTimeout(this.stallTimer);
    this.stallTimer = null;
  }

  handleStreamStall() {
    if (this.workflowState === "capturing") {
      const hz = this.getActiveHz();
      const partial = this.capturedBuffer.slice();
      this.capturedBuffer = [];
      this.captureRemaining = 0;
      this.workflowState = "idle";
      this.clearStallWatchdog();

      if (partial.length >= Math.max(25, Math.round(0.5 * hz))) {
        const trial = this.finalizeTrial(partial);
        this.emit("status", {
          state: "done",
          progress: 100,
          badge: "DELVIS GEMT",
          message: "Datastrøm stoppede midt i optagelse — opsamlede data blev reddet og analyseret.",
          counter: trial.primaryMetricFormatted
        });
      } else {
        this.emit("status", {
          state: "idle",
          progress: 0,
          badge: "AFBRUDT",
          message: "Ingen data modtaget i 1,5 sek under optagelse. Tjek USB og strøm til pladen.",
          counter: ""
        });
      }
    } else if (this.workflowState === "weighing") {
      this.workflowState = "idle";
      this.weighBuffer = [];
      this.clearStallWatchdog();
      this.emit("status", {
        state: "idle",
        progress: 0,
        badge: "TIMEOUT",
        message: "Vejning afbrudt (ingen data fra pladen i 1,5 sek).",
        counter: ""
      });
    }
  }

  handleConnectionLost(reason) {
    if (this.workflowState === "capturing" || this.workflowState === "weighing") {
      this.handleStreamStall();
    }
    this.stopTimer();
    this.clearStallWatchdog();
    this.isConnected = false;
    this.workflowState = "idle";
    this.effectiveSerialHz = 0;
    this.emit("disconnect", { reason });
  }

  zeroDevice() {
    if (this.mode === "serial" || this.replayRawChunks.length > 0) {
      this.serialBridge.requestTare();
      this.zeroOffsetN = 0;
    } else if (this.ringBuffer.length > 0) {
      const recent = this.ringBuffer.slice(-Math.min(this.ringBuffer.length, 40));
      this.zeroOffsetN = recent.reduce((acc, s) => acc + s.fzRaw, 0) / recent.length;
    }
    this.filterFz.reset();
    this.filterFx.reset();
    this.filterFy.reset();
    this.lastTareAt = Date.now();
    this.emptyQuietCount = 0;
    this.emptyQuietSum = 0;
    this.emit("status", {
      state: "zeroed",
      progress: 33,
      badge: "TRIN A OK",
      message: "Tom plade nulstillet. Lad atleten træde op og tryk B (Vej atlet stille)."
    });
  }

  weighQuiet(seconds = 2) {
    const hz = this.getActiveHz();
    this.workflowState = "weighing";
    this.weighBuffer = [];
    this.weighTargetSamples = Math.max(20, Math.round(seconds * hz));
    this.resetStallWatchdog();
    this.emit("status", {
      state: "weighing",
      progress: 0,
      badge: "VEJER",
      message: "Stå helt stille på pladen i 2 sekunder...",
      counter: `${seconds.toFixed(1)} s`
    });
  }

  toggleArmTest() {
    if (this.workflowState === "armed" || this.workflowState === "capturing" || this.workflowState === "weighing") {
      this.cancelWorkflow();
      return;
    }
    this.armTest();
  }

  armTest() {
    this.clearStallWatchdog();
    this.workflowState = "armed";
    this.capturedBuffer = [];
    this.captureRemaining = 0;
    this.captureTotal = 0;
    this.emit("status", {
      state: "armed",
      progress: 100,
      badge: "VENTER",
      message: "Klar — atleten kan trække eller hoppe når som helst (auto-trigger aktiv).",
      counter: "Auto-trigger"
    });
  }

  cancelWorkflow() {
    this.clearStallWatchdog();
    this.workflowState = "idle";
    this.weighBuffer = [];
    this.capturedBuffer = [];
    this.captureRemaining = 0;
    this.emit("status", {
      state: "idle",
      progress: 0,
      badge: "KLAR",
      message: "Annulleret. Tryk K (Klar til test) når du er klar igen.",
      counter: ""
    });
  }

  captureLastSeconds(sec = 5) {
    const hz = this.getActiveHz();
    const count = Math.max(20, Math.min(this.ringBuffer.length, Math.round(sec * hz)));
    if (count < 10) return;
    this.finalizeTrial(this.ringBuffer.slice(-count));
  }

  async disconnectAll() {
    this.clearStallWatchdog();
    await this.serialBridge.disconnect();
    this.stopTimer();
    this.isConnected = false;
    this.workflowState = "idle";
    this.effectiveSerialHz = 0;
  }

  async tryAutoConnectSerial(baudRate = 57600) {
    await this.disconnectAll();
    this.mode = "serial";
    this.zeroOffsetN = 0;
    this.ringBuffer = [];
    this.filterFz.reset();
    this.filterFx.reset();
    this.filterFy.reset();
    try {
      const ok = await this.serialBridge.autoConnectGranted(baudRate);
      if (ok) {
        this.isConnected = true;
        return { ok: true, label: `COM forbundet (${baudRate})` };
      }
    } catch (_) {}
    return { ok: false };
  }

  async setMode(mode, baudRate = 57600, replayJson = null) {
    await this.disconnectAll();
    this.mode = mode;
    this.replaySamples = [];
    this.replayRawChunks = [];

    if (mode === "sim") {
      this.isConnected = true;
      this.startTimer();
      return { ok: true, label: "Simulator aktiv" };
    }

    if (mode === "replay") {
      if (replayJson && Array.isArray(replayJson.chunks) && replayJson.chunks.length > 0) {
        this.serialBridge.resetState();
        this.replayRawChunks = replayJson.chunks;
        this.replayIndex = 0;
        this.isConnected = true;
        this.startTimer();
        return { ok: true, label: `Afspiller (${this.replayRawChunks.length} chunks)` };
      }
      if (replayJson && Array.isArray(replayJson.samples) && replayJson.samples.length > 0) {
        this.replaySamples = replayJson.samples;
      } else {
        this.simulator.triggerScenario("imtp", this.sampleRateHz);
        this.replaySamples = Array.from({ length: this.sampleRateHz * 5 }, () => this.simulator.nextSample());
      }
      this.replayIndex = 0;
      this.isConnected = true;
      this.startTimer();
      return { ok: true, label: `Afspiller (${this.replaySamples.length} pkt)` };
    }

    if (mode === "serial") {
      this.zeroOffsetN = 0;
      this.ringBuffer = [];
      this.filterFz.reset();
      this.filterFx.reset();
      this.filterFy.reset();
      await this.serialBridge.connect(baudRate);
      this.isConnected = true;
      return { ok: true, label: `COM (${baudRate})` };
    }
  }

  async sendSerialStartByte() { await this.serialBridge.sendPoke([0x51, 0x0d]); }
  triggerSimScenario(kind) { this.simulator.triggerScenario(kind, this.sampleRateHz); }

  startTimer() {
    this.stopTimer();
    const intervalMs = 20;
    this.tickTimer = setInterval(() => {
      if (this.mode === "replay" && this.replayRawChunks.length > 0) {
        const chunk = this.replayRawChunks[this.replayIndex % this.replayRawChunks.length];
        this.replayIndex++;
        if (chunk && Array.isArray(chunk.bytes)) this.serialBridge.feedBytes(new Uint8Array(chunk.bytes));
        return;
      }
      const samplesPerTick = Math.max(1, Math.round(this.sampleRateHz * (intervalMs / 1000)));
      for (let i = 0; i < samplesPerTick; i++) {
        if (this.mode === "sim") this.ingestRawSample(this.simulator.nextSample());
        else if (this.mode === "replay" && this.replaySamples.length > 0) {
          const s = this.replaySamples[this.replayIndex % this.replaySamples.length];
          this.replayIndex++;
          this.ingestRawSample(s);
        }
      }
    }, intervalMs);
  }

  restartTimerIfNeeded() { if (this.tickTimer) this.startTimer(); }
  stopTimer() { if (this.tickTimer) { clearInterval(this.tickTimer); this.tickTimer = null; } }

  ingestRawSample(raw) {
    const hz = this.getActiveHz();
    const fzZeroed = (raw.fz || 0) - this.zeroOffsetN;
    const fxRaw = raw.fx || 0;
    const fyRaw = raw.fy || 0;

    const fz = this.filterEnabled ? this.filterFz.step(fzZeroed) : fzZeroed;
    const fx = this.filterEnabled ? this.filterFx.step(fxRaw) : fxRaw;
    const fy = this.filterEnabled ? this.filterFy.step(fyRaw) : fyRaw;

    const sample = {
      t: this.ringBuffer.length > 0 ? this.ringBuffer[this.ringBuffer.length - 1].t + 1000 / hz : 0,
      fx,
      fy,
      fz,
      fzRaw: raw.fz || 0,
      copX: raw.copX || 0,
      copY: raw.copY || 0
    };

    // Batch-trimming i stedet for O(n) shift() på hvert eneste sample (klar til 1200 Hz)
    this.ringBuffer.push(sample);
    if (this.ringBuffer.length > this.maxRingSamples + 250) {
      this.ringBuffer = this.ringBuffer.slice(-this.maxRingSamples);
    }

    if (this.workflowState === "capturing" || this.workflowState === "weighing") {
      this.resetStallWatchdog();
    }

    this.checkSoftAutoTare(sample, hz);
    this.processWorkflow(sample);
    this.emit("sample", {
      sample,
      bufferSize: this.ringBuffer.length,
      ringBuffer: this.ringBuffer,
      isCapturing: this.workflowState === "capturing"
    });
  }

  checkSoftAutoTare(sample, hz) {
    if (!this.autoTareEnabled || !this.isConnected || this.workflowState !== "idle") {
      this.emptyQuietCount = 0;
      this.emptyQuietSum = 0;
      return;
    }

    if (Math.abs(sample.fz) <= 15) {
      if (this.emptyQuietCount === 0) {
        this.emptyRefFz = sample.fz;
        this.emptyQuietCount = 1;
        this.emptyQuietSum = sample.fz;
      } else if (Math.abs(sample.fz - this.emptyRefFz) <= 4) {
        this.emptyQuietCount++;
        this.emptyQuietSum += sample.fz;
      } else {
        this.emptyRefFz = sample.fz;
        this.emptyQuietCount = 1;
        this.emptyQuietSum = sample.fz;
      }

      const targetSamples = Math.round(3.0 * hz);
      if (this.emptyQuietCount >= targetSamples) {
        const now = Date.now();
        const avgDrift = this.emptyQuietSum / this.emptyQuietCount;
        const msSinceLast = now - (this.lastTareAt || 0);
        if (msSinceLast >= 20000 && (Math.abs(avgDrift) >= 1.5 || msSinceLast >= 9 * 60 * 1000)) {
          if (this.mode === "serial" || this.replayRawChunks.length > 0) {
            this.serialBridge.requestTare();
            this.zeroOffsetN = 0;
          } else {
            this.zeroOffsetN += avgDrift;
          }
          this.lastTareAt = now;
          this.emit("autotare", { at: now, driftN: Number(avgDrift.toFixed(1)) });
        }
        this.emptyQuietCount = 0;
        this.emptyQuietSum = 0;
      }
    } else {
      this.emptyQuietCount = 0;
      this.emptyQuietSum = 0;
    }
  }

  processWorkflow(sample) {
    const hz = this.getActiveHz();
    const spec = TEST_SPECS[this.testType] || TEST_SPECS.imtp;
    const bwN = this.bodyWeightKg * 9.81;

    if (this.workflowState === "weighing") {
      this.weighBuffer.push(sample.fz);
      const pct = Math.min(100, Math.round((this.weighBuffer.length / this.weighTargetSamples) * 100));
      const remSec = Math.max(0, (this.weighTargetSamples - this.weighBuffer.length) / hz);
      if (this.weighBuffer.length % Math.max(1, Math.round(hz / 10)) === 0) {
        this.emit("status", {
          state: "weighing",
          progress: pct,
          badge: "VEJER",
          message: "Stå helt stille midt på pladen...",
          counter: `${remSec.toFixed(1)} s`
        });
      }
      if (this.weighBuffer.length >= this.weighTargetSamples) {
        this.clearStallWatchdog();
        const avgFz = this.weighBuffer.reduce((a, b) => a + b, 0) / this.weighBuffer.length;
        const estKg = Math.max(10, avgFz / 9.81);
        this.setBodyWeightKg(estKg);
        this.workflowState = "idle";
        this.weighBuffer = [];
        this.emit("status", {
          state: "weighed",
          progress: 66,
          badge: "TRIN B OK",
          message: `Kropsvægt registreret: ${estKg.toFixed(1)} kg (${Math.round(avgFz)} N). Tryk nu K (Klar til test).`,
          counter: `${estKg.toFixed(1)} kg`,
          measuredKg: Number(estKg.toFixed(1))
        });
      }
      return;
    }

    if (this.workflowState === "armed") {
      const recent = this.ringBuffer.slice(-Math.min(this.ringBuffer.length, Math.round(0.25 * hz)));
      const base = recent.length > 0 ? recent.reduce((a, b) => a + b.fz, 0) / recent.length : bwN;
      const delta = sample.fz - base;
      const triggered =
        this.testType === "drop_jump"
          ? sample.fz < 25 || Math.abs(delta) > spec.triggerDeltaN
          : Math.abs(delta) > spec.triggerDeltaN;

      if (triggered) {
        const preCount = Math.round(spec.preSec * hz);
        this.capturedBuffer = this.ringBuffer.slice(-Math.max(1, preCount));
        this.captureTotal = Math.round(spec.postSec * hz);
        this.captureRemaining = this.captureTotal;
        this.workflowState = "capturing";
        this.resetStallWatchdog();
        this.emit("status", {
          state: "capturing",
          progress: 0,
          badge: "OPTAGER",
          message: `Bevægelse fanget! Fuld kraft i ${spec.postSec.toFixed(1)} s...`,
          counter: `0.0 / ${spec.postSec.toFixed(1)} s`
        });
      }
      return;
    }

    if (this.workflowState === "capturing") {
      this.capturedBuffer.push(sample);
      this.captureRemaining--;
      const doneCount = this.captureTotal - this.captureRemaining;
      const pct = Math.min(100, Math.round((doneCount / Math.max(1, this.captureTotal)) * 100));
      if (doneCount % Math.max(1, Math.round(hz / 12)) === 0) {
        const elapsed = (doneCount / hz).toFixed(1);
        const total = (this.captureTotal / hz).toFixed(1);
        this.emit("status", {
          state: "capturing",
          progress: pct,
          badge: "OPTAGER",
          message: "Fuld kraft indtil optagelsen afslutter automatisk!",
          counter: `${elapsed} / ${total} s`
        });
      }
      if (this.captureRemaining <= 0) {
        this.clearStallWatchdog();
        const finishedClip = this.capturedBuffer.slice();
        this.capturedBuffer = [];
        this.workflowState = "idle";
        const trial = this.finalizeTrial(finishedClip);
        this.emit("status", {
          state: "done",
          progress: 100,
          badge: trial.quality.status === "ok" ? "GODKENDT" : "TJEK LØFT",
          message: `Forsøg analyseret: ${trial.primaryMetricFormatted} • Skiftet til Analyse af løft.`,
          counter: trial.primaryMetricFormatted
        });
      }
    }
  }

  finalizeTrial(samples) {
    const trial = analyzeTrial({
      testType: this.testType,
      samples,
      sampleRateHz: this.getActiveHz(),
      bodyWeightN: this.bodyWeightKg * 9.81,
      athleteName: this.athleteName
    });
    this.emit("trial", trial);
    return trial;
  }
}
