export class ForceChart {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.samples = [];
    this.bodyWeightN = 785;
    this.isCapturing = false;
    this.analysisMarkers = null;
    this.visibility = { fz: true, fx: true, fy: true };
  }

  setVisibility(partial) { this.visibility = { ...this.visibility, ...partial }; }

  updateData(samples, bodyWeightN, isCapturing = false, analysisMarkers = null) {
    this.samples = Array.isArray(samples) ? samples : [];
    this.bodyWeightN = Number.isFinite(bodyWeightN) ? bodyWeightN : 785;
    this.isCapturing = Boolean(isCapturing);
    this.analysisMarkers = analysisMarkers;
  }

  render() {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();
    const targetW = Math.max(300, Math.round((rect.width || 900) * dpr));
    const targetH = Math.max(180, Math.round((rect.height || 330) * dpr));
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);

    if (this.isCapturing) {
      ctx.fillStyle = "rgba(34, 197, 94, 0.06)";
      ctx.fillRect(0, 0, w, h);
    }

    ctx.strokeStyle = "rgba(148, 163, 184, 0.11)";
    ctx.lineWidth = 1 * dpr;
    for (let i = 1; i <= 4; i++) {
      const y = (h * i) / 5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const len = this.samples.length;
    if (!this.samples || len < 2) {
      ctx.fillStyle = "#64748b";
      ctx.font = `${13 * dpr}px sans-serif`;
      ctx.fillText("Venter på kraftdata (N)...", 18 * dpr, 28 * dpr);
      return;
    }

    // Stride-decimering så selv 12.000 punkter ved 1200 Hz tegnes på < 1 ms
    const maxDrawPoints = Math.max(600, Math.round(w * 1.5));
    const stride = Math.max(1, Math.floor(len / maxDrawPoints));

    let dataMin = Infinity;
    let dataMax = -Infinity;
    for (let i = 0; i < len; i += stride) {
      const s = this.samples[i];
      if (this.visibility.fz && Number.isFinite(s.fz)) {
        if (s.fz < dataMin) dataMin = s.fz;
        if (s.fz > dataMax) dataMax = s.fz;
      }
      if (this.visibility.fx && Number.isFinite(s.fx)) {
        if (s.fx < dataMin) dataMin = s.fx;
        if (s.fx > dataMax) dataMax = s.fx;
      }
      if (this.visibility.fy && Number.isFinite(s.fy)) {
        if (s.fy < dataMin) dataMin = s.fy;
        if (s.fy > dataMax) dataMax = s.fy;
      }
    }
    if (!Number.isFinite(dataMin)) dataMin = -100;
    if (!Number.isFinite(dataMax)) dataMax = 1000;

    const maxForce = Math.max(1200, this.bodyWeightN * 2.4, dataMax + 140);
    const minForce = Math.min(-220, dataMin - 80);
    const span = Math.max(100, maxForce - minForce);
    const pad = 18 * dpr;
    const mapX = (idx) => (idx / Math.max(1, len - 1)) * w;
    const mapY = (val) => h - ((val - minForce) / span) * (h - pad * 2) - pad;

    if (this.analysisMarkers) {
      const { onsetIdx, rfd100Idx, rfd250Idx, peakIdx, takeoffIdx } = this.analysisMarkers;
      if (onsetIdx >= 0 && rfd250Idx > onsetIdx && rfd250Idx < len) {
        const x1 = mapX(onsetIdx);
        const x2 = mapX(rfd250Idx);
        ctx.fillStyle = "rgba(56, 189, 248, 0.12)";
        ctx.fillRect(x1, 0, Math.max(2, x2 - x1), h);
      }
      if (onsetIdx >= 0 && rfd100Idx > onsetIdx && rfd100Idx < len) {
        const x1 = mapX(onsetIdx);
        const x2 = mapX(rfd100Idx);
        ctx.fillStyle = "rgba(56, 189, 248, 0.14)";
        ctx.fillRect(x1, 0, Math.max(2, x2 - x1), h);
      }

      const drawVLine = (idx, color, label, yOff = 34) => {
        if (idx < 0 || idx >= len) return;
        const x = mapX(idx);
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.4 * dpr;
        ctx.setLineDash([4 * dpr, 4 * dpr]);
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = color;
        ctx.font = `bold ${10.5 * dpr}px monospace`;
        ctx.fillText(label, Math.min(w - 95 * dpr, x + 5 * dpr), yOff * dpr);
        ctx.restore();
      };

      drawVLine(onsetIdx, "#94a3b8", "Start", 34);
      drawVLine(rfd250Idx, "#38bdf8", "250 ms", 50);
      drawVLine(peakIdx, "#22c55e", `Peak ${Math.round(this.samples[peakIdx]?.fz || 0)} N`, 34);
      if (takeoffIdx > 0) drawVLine(takeoffIdx, "#f59e0b", "Afsæt", 50);
    }

    const zeroY = mapY(0);
    ctx.strokeStyle = "rgba(148, 163, 184, 0.28)";
    ctx.lineWidth = 1 * dpr;
    ctx.beginPath();
    ctx.moveTo(0, zeroY);
    ctx.lineTo(w, zeroY);
    ctx.stroke();

    const bwY = mapY(this.bodyWeightN);
    ctx.save();
    ctx.setLineDash([6 * dpr, 5 * dpr]);
    ctx.strokeStyle = "rgba(245, 158, 11, 0.72)";
    ctx.lineWidth = 1.4 * dpr;
    ctx.beginPath();
    ctx.moveTo(0, bwY);
    ctx.lineTo(w, bwY);
    ctx.stroke();
    ctx.restore();

    const drawSeries = (key, color, width) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width * dpr;
      ctx.beginPath();
      for (let i = 0; i < len; i += stride) {
        const x = mapX(i);
        const y = mapY(this.samples[i][key] || 0);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      // Sørg altid for at tegne allersidste sample
      if ((len - 1) % stride !== 0) {
        ctx.lineTo(mapX(len - 1), mapY(this.samples[len - 1][key] || 0));
      }
      ctx.stroke();
    };

    if (this.visibility.fx) drawSeries("fx", "#f472b6", 1.6);
    if (this.visibility.fy) drawSeries("fy", "#a78bfa", 1.6);
    if (this.visibility.fz) drawSeries("fz", this.isCapturing ? "#22c55e" : "#38bdf8", 2.3);

    ctx.fillStyle = "#94a3b8";
    ctx.font = `${11 * dpr}px monospace`;
    ctx.fillText(`${Math.round(maxForce)} N`, 10 * dpr, 15 * dpr);
    ctx.fillText(`0 N`, 10 * dpr, Math.min(h - 6 * dpr, zeroY - 4 * dpr));
    ctx.fillText(
      `BW: ${Math.round(this.bodyWeightN)} N (${(this.bodyWeightN / 9.81).toFixed(1)} kg)`,
      10 * dpr,
      Math.max(28 * dpr, Math.min(h - 10 * dpr, bwY - 6 * dpr))
    );
  }
}
