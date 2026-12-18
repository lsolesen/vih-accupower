import { DEFAULT_CALIBRATION, applyCalibrationMatrix } from "./calibration.js";

export class SerialBridge {
  constructor(onSample, onDiag = null, onDisconnect = null) {
    this.onSample = onSample;
    this.onDiag = onDiag;
    this.onDisconnect = onDisconnect;
    this.port = null;
    this.reader = null;
    this.keepReading = false;
    this.byteQueue = [];

    this.calibration = DEFAULT_CALIBRATION;
    this.calOptions = { aclUnit: "LBS", fineScale: 1.0, fzSign: 1 };

    this.zeroCounts = null;
    this.autoZeroAccum = [];
    this.autoZeroTarget = 20;
    this.latestRawCounts = null;

    this.chunkCount = 0;
    this.frameCount = 0;
    this.rateWindowStart = 0;
    this.rateFrames = 0;
    this.measuredHz = 0;
    this.pokeTimer1 = null;
    this.pokeTimer2 = null;

    this.handleHardwareDisconnect = (event) => {
      if (this.port && event.target === this.port && this.keepReading) {
        this.handleUnexpectedDisconnect("USB-forbindelsen til kraftplatformen blev afbrudt.");
      }
    };
    if ("serial" in navigator) {
      navigator.serial.addEventListener("disconnect", this.handleHardwareDisconnect);
    }
  }

  setCalibration(cal) { this.calibration = cal || DEFAULT_CALIBRATION; }
  setCalOptions(partial) { this.calOptions = { ...this.calOptions, ...partial }; }

  requestTare() {
    if (this.latestRawCounts) {
      this.zeroCounts = this.latestRawCounts.slice();
      this.autoZeroAccum = [];
      return true;
    }
    this.zeroCounts = null;
    this.autoZeroAccum = [];
    return false;
  }

  resetState() {
    this.chunkCount = 0;
    this.frameCount = 0;
    this.byteQueue = [];
    this.zeroCounts = null;
    this.autoZeroAccum = [];
    this.latestRawCounts = null;
    this.rateWindowStart = performance.now();
    this.rateFrames = 0;
    this.measuredHz = 0;
  }

  emitDiag(lastRaw = "") {
    if (typeof this.onDiag === "function") {
      this.onDiag({
        chunkCount: this.chunkCount,
        sampleCount: this.frameCount,
        measuredHz: this.measuredHz,
        lastRaw
      });
    }
  }

  async autoConnectGranted(baudRate = 57600) {
    if (!("serial" in navigator)) return false;
    const ports = await navigator.serial.getPorts();
    if (!ports || ports.length === 0) return false;
    this.port = ports[0];
    await this.port.open({ baudRate, dataBits: 8, stopBits: 1, parity: "none" });
    this.resetState();
    this.keepReading = true;
    this.readLoop();
    this.scheduleAutoPoke();
    return true;
  }

  async connect(baudRate = 57600) {
    if (!("serial" in navigator)) {
      throw new Error("Web Serial API understøttes ikke i denne browser. Brug Chrome eller Edge.");
    }
    this.port = await navigator.serial.requestPort();
    await this.port.open({ baudRate, dataBits: 8, stopBits: 1, parity: "none" });
    this.resetState();
    this.keepReading = true;
    this.readLoop();
    this.scheduleAutoPoke();
  }

  scheduleAutoPoke() {
    clearTimeout(this.pokeTimer1);
    clearTimeout(this.pokeTimer2);

    this.pokeTimer1 = setTimeout(() => {
      if (this.keepReading && this.frameCount === 0) {
        this.sendPoke([0x51, 0x0d]);
      }
    }, 300);

    this.pokeTimer2 = setTimeout(() => {
      if (this.keepReading && this.frameCount === 0) {
        this.sendPoke([0x51, 0x0d]);
      }
    }, 1200);
  }

  async sendPoke(bytes = [0x51, 0x0d]) {
    if (!this.port || !this.port.writable) return;
    try {
      const writer = this.port.writable.getWriter();
      await writer.write(new Uint8Array(bytes));
      writer.releaseLock();
    } catch (err) {
      console.warn("Kunne ikke sende start-byte:", err);
    }
  }

  async disconnect() {
    clearTimeout(this.pokeTimer1);
    clearTimeout(this.pokeTimer2);
    this.keepReading = false;
    if (this.reader) { try { await this.reader.cancel(); } catch (_) {} }
    if (this.port) { try { await this.port.close(); } catch (_) {} }
    this.port = null;
  }

  handleUnexpectedDisconnect(reason) {
    if (!this.keepReading) return;
    this.disconnect();
    if (typeof this.onDisconnect === "function") {
      this.onDisconnect(reason);
    }
  }

  async readLoop() {
    while (this.port && this.port.readable && this.keepReading) {
      this.reader = this.port.readable.getReader();
      try {
        while (this.keepReading) {
          const { value, done } = await this.reader.read();
          if (done) break;
          if (value && value.length > 0) this.feedBytes(value);
        }
      } catch (err) {
        if (this.keepReading) {
          console.error("Seriel læsefejl:", err);
          this.reader?.releaseLock();
          this.reader = null;
          this.handleUnexpectedDisconnect("Seriel forbindelse tabt (USB-stik eller adapter afbrudt).");
          return;
        }
      } finally {
        if (this.reader) {
          try { this.reader.releaseLock(); } catch (_) {}
          this.reader = null;
        }
      }
    }
  }

  feedBytes(uint8Arr) {
    this.chunkCount++;
    for (let i = 0; i < uint8Arr.length; i++) this.byteQueue.push(uint8Arr[i]);
    if (this.byteQueue.length > 8192) this.byteQueue = this.byteQueue.slice(-4096);

    let decodedInChunk = 0;
    let pos = 0;
    while (pos + 28 <= this.byteQueue.length) {
      let match = true;
      for (let ch = 0; ch < 14; ch++) {
        if ((this.byteQueue[pos + ch * 2 + 1] >> 4) !== ch) {
          match = false;
          break;
        }
      }

      if (match) {
        const counts = new Array(12);
        for (let ch = 0; ch < 12; ch++) {
          const lo = this.byteQueue[pos + ch * 2];
          const hi = this.byteQueue[pos + ch * 2 + 1];
          counts[ch] = ((hi & 0x0f) << 8) | lo;
        }
        this.processCounts(counts);
        decodedInChunk++;
        pos += 28;
      } else {
        pos += 1;
      }
    }

    if (pos > 0) this.byteQueue.splice(0, pos);

    const now = performance.now();
    this.rateFrames += decodedInChunk;
    if (now - this.rateWindowStart >= 1000) {
      this.measuredHz = Math.round((this.rateFrames * 1000) / (now - this.rateWindowStart));
      this.rateWindowStart = now;
      this.rateFrames = 0;
    }

    if (decodedInChunk > 0 && this.latestRawCounts) {
      const zSum = `${this.latestRawCounts[2]}, ${this.latestRawCounts[5]}, ${this.latestRawCounts[8]}, ${this.latestRawCounts[11]}`;
      this.emitDiag(`28B Sync OK • Z-ADC: [${zSum}]`);
    }
  }

  processCounts(counts) {
    this.latestRawCounts = counts;
    this.frameCount++;

    if (!this.zeroCounts) {
      this.autoZeroAccum.push(counts);
      if (this.autoZeroAccum.length >= this.autoZeroTarget) {
        this.zeroCounts = new Array(12).fill(0);
        for (let c = 0; c < 12; c++) {
          let sum = 0;
          for (let i = 0; i < this.autoZeroAccum.length; i++) sum += this.autoZeroAccum[i][c];
          this.zeroCounts[c] = sum / this.autoZeroAccum.length;
        }
      } else {
        const tempZero = this.autoZeroAccum[0];
        const delta = counts.map((v, i) => v - tempZero[i]);
        this.onSample(applyCalibrationMatrix(delta, this.calibration, this.calOptions));
        return;
      }
    }

    const delta = counts.map((v, i) => v - this.zeroCounts[i]);
    this.onSample(applyCalibrationMatrix(delta, this.calibration, this.calOptions));
  }
}
