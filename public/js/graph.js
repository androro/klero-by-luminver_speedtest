const COLORS = Object.freeze({ download: '#a5d3b3', upload: '#a9b9dc' });
const MAX_POINTS = 360;

function axisCeiling(value) {
  if (!(value > 0)) return 10;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const fraction = value / magnitude;
  return (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10) * magnitude;
}

function axisLabel(value) {
  if (value >= 10000) return `${Math.round(value / 1000)}k`;
  if (value >= 1000) return `${Number((value / 1000).toFixed(1))}k`;
  if (value > 0 && value < 1) return value.toFixed(2);
  return Number(value.toFixed(1)).toString();
}

/** Event-driven Canvas renderer; it never creates or extrapolates measurement points. */
export class LiveGraph {
  constructor(canvas) {
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error('Canvas grafik tidak ditemukan.');
    this.canvas = canvas;
    this.context = canvas.getContext('2d');
    this.points = [];
    this.phase = 'idle';
    this.frame = null;
    this.destroyed = false;
    this.width = 0;
    this.height = 0;
    this.pixelRatio = 1;
    this.resize = this.resize.bind(this);
    this.onResize = this.resize;
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(this.resize);
      this.observer.observe(canvas.parentElement || canvas);
    } else {
      window.addEventListener('resize', this.onResize, { passive: true });
    }
    this.resize();
    // Canvas text is not redrawn automatically when a webfont loads.
    globalThis.document?.fonts?.load('11px "Geist Mono Variable"')
      .then(() => this.scheduleDraw())
      .catch(() => {});
  }

  resize() {
    if (this.destroyed || !this.context) return;
    const { width, height } = this.canvas.getBoundingClientRect();
    if (!(width > 0 && height > 0)) return;
    this.width = width;
    this.height = height;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const bitmapWidth = Math.round(width * this.pixelRatio);
    const bitmapHeight = Math.round(height * this.pixelRatio);
    if (this.canvas.width !== bitmapWidth || this.canvas.height !== bitmapHeight) {
      this.canvas.width = bitmapWidth;
      this.canvas.height = bitmapHeight;
    }
    this.scheduleDraw();
  }

  addPoint(point) {
    if (this.destroyed || !point || (point.phase !== 'download' && point.phase !== 'upload')) return;
    if (!Number.isFinite(point.time) || point.time < 0 || !Number.isFinite(point.mbps) || point.mbps < 0) return;
    const previous = this.points.at(-1);
    if (previous && point.time < previous.time) return;
    this.points.push({ phase: point.phase, time: point.time, mbps: point.mbps, discrete: point.phase === 'upload' || point.compressed === true, final: point.phase === 'upload' && point.final === true, provisional: point.byteBasis === 'browser-progress' });
    if (this.points.length > MAX_POINTS) this.points.splice(0, this.points.length - MAX_POINTS);
    this.scheduleDraw();
  }

  setPhase(phase) {
    this.phase = phase;
    this.scheduleDraw();
  }

  clearPhase(phase) {
    if (this.destroyed || !['download', 'upload'].includes(phase)) return;
    // A changed byte basis must not share one line with observations on the old basis.
    this.points = this.points.filter(point => point.phase !== phase);
    this.scheduleDraw();
  }

  reset() {
    this.points.length = 0;
    this.phase = 'idle';
    this.scheduleDraw();
  }

  scheduleDraw() {
    if (this.destroyed || this.frame !== null || !this.context) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      this.draw();
    });
  }

  draw() {
    if (this.destroyed || !this.context || !this.width || !this.height) return;
    const ctx = this.context;
    const { width, height, pixelRatio } = this;
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const margin = { top: 20, right: 16, bottom: 28, left: 44 };
    const plotWidth = Math.max(1, width - margin.left - margin.right);
    const plotHeight = Math.max(1, height - margin.top - margin.bottom);
    const maxValue = axisCeiling(Math.max(0, ...this.points.map((point) => point.mbps)) * 1.15);
    const lastTime = this.points.at(-1)?.time || 0;
    const maxTime = Math.max(10, Math.ceil(lastTime / 5) * 5);
    const minTime = this.points.length === MAX_POINTS ? Math.floor(this.points[0].time / 5) * 5 : 0;
    const duration = Math.max(1, maxTime - minTime);
    const x = (seconds) => margin.left + (seconds - minTime) / duration * plotWidth;
    const y = (mbps) => margin.top + plotHeight - mbps / maxValue * plotHeight;

    ctx.lineWidth = 1;
    ctx.strokeStyle = '#34393d';
    ctx.fillStyle = '#929c9c';
    ctx.font = '11px "Geist Mono Variable", Consolas, "Liberation Mono", monospace';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    for (let index = 0; index <= 4; index += 1) {
      const value = maxValue * index / 4;
      const row = y(value);
      ctx.setLineDash(index === 0 ? [] : [2, 4]);
      ctx.beginPath();
      ctx.moveTo(margin.left, row);
      ctx.lineTo(width - margin.right, row);
      ctx.stroke();
      ctx.fillText(axisLabel(value), margin.left - 8, row);
    }
    ctx.setLineDash([]);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#929c9c';
    ctx.font = '11px "Geist Mono Variable", Consolas, "Liberation Mono", monospace';
    ctx.fillText('Mbps', 0, 8);
    ctx.textAlign = 'center';
    for (let index = 0; index <= 4; index += 1) {
      const seconds = minTime + duration * index / 4;
      ctx.fillText(`${Number(seconds.toFixed(1))}s`, x(seconds), height - 8);
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(margin.left - 2, margin.top - 2, plotWidth + 4, plotHeight + 4);
    ctx.clip();
    for (const phase of ['download', 'upload']) {
      const series = this.points.filter((point) => point.phase === phase);
      if (!series.length) continue;
      if (series.length > 1) {
        const gradient = ctx.createLinearGradient(0, margin.top, 0, margin.top + plotHeight);
        gradient.addColorStop(0, phase === 'download' ? '#a5d3b314' : '#a9b9dc14');
        gradient.addColorStop(1, phase === 'download' ? '#a5d3b300' : '#a9b9dc00');
        ctx.beginPath();
        ctx.moveTo(x(series[0].time), y(0));
        for (const point of series) ctx.lineTo(x(point.time), y(point.mbps));
        ctx.lineTo(x(series.at(-1).time), y(0));
        ctx.closePath();
        ctx.fillStyle = gradient;
        ctx.fill();
        ctx.beginPath();
        series.forEach((point, index) => {
          if (index === 0) ctx.moveTo(x(point.time), y(point.mbps));
          else ctx.lineTo(x(point.time), y(point.mbps));
        });
        ctx.strokeStyle = COLORS[phase];
        ctx.lineWidth = 1.8;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.stroke();
      }
      // Browser upload progress, ACKs and completed compressed files are observed points.
      const dots = series.filter((point, index) => point.final || index === series.length - 1 || (point.discrete && series.length <= 20));
      ctx.fillStyle = COLORS[phase];
      for (const point of dots) {
        ctx.beginPath();
        ctx.arc(x(point.time), y(point.mbps), point.final ? 4 : phase === 'upload' ? 2 : 2.5, 0, Math.PI * 2);
        ctx.fill();
        if (point.final) {
          ctx.strokeStyle = '#edf0ef';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  destroy() {
    this.destroyed = true;
    this.observer?.disconnect();
    window.removeEventListener('resize', this.onResize);
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.points.length = 0;
  }
}
