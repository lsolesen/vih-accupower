export class CopView {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.copX = 0;
    this.copY = 0;
    this.fx = 0;
    this.fy = 0;
  }

  setState(copX, copY, fx = 0, fy = 0) {
    this.copX = Number(copX) || 0;
    this.copY = Number(copY) || 0;
    this.fx = Number(fx) || 0;
    this.fy = Number(fy) || 0;
  }

  render() {
    const dpr = window.devicePixelRatio || 1;
    const size = 176;
    if (this.canvas.width !== size * dpr || this.canvas.height !== size * dpr) {
      this.canvas.width = size * dpr;
      this.canvas.height = size * dpr;
    }

    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const radius = size * 0.36 * dpr;

    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
    ctx.lineWidth = 1 * dpr;
    ctx.beginPath();
    ctx.moveTo(cx, 8 * dpr);
    ctx.lineTo(cx, h - 8 * dpr);
    ctx.moveTo(8 * dpr, cy);
    ctx.lineTo(w - 8 * dpr, cy);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();

    const clampedX = Math.max(-25, Math.min(25, this.copX));
    const clampedY = Math.max(-25, Math.min(25, this.copY));
    const px = cx + (clampedX / 25) * radius;
    const py = cy - (clampedY / 25) * radius;

    const vx = Math.max(-radius, Math.min(radius, (this.fx / 250) * radius));
    const vy = Math.max(-radius, Math.min(radius, (-this.fy / 250) * radius));
    if (Math.hypot(vx, vy) > 3 * dpr) {
      ctx.strokeStyle = "#f472b6";
      ctx.lineWidth = 2.2 * dpr;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + vx, py + vy);
      ctx.stroke();
    }

    ctx.fillStyle = "#22c55e";
    ctx.beginPath();
    ctx.arc(px, py, 5.5 * dpr, 0, Math.PI * 2);
    ctx.fill();
  }
}
