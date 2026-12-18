import { t, locale } from './i18n.js';
const SVG_NS = 'http://www.w3.org/2000/svg';
const PHASE_LABELS = Object.freeze({
  idle: t('Kecepatan koneksi'),
  initializing: t('Menyiapkan pengujian'),
  ping: 'Ping',
  jitter: 'Jitter',
  download: 'Download',
  upload: 'Upload',
  finalizing: t('Menyiapkan hasil'),
  completed: t('Pengujian selesai'),
  cancelled: t('Dibatalkan'),
  error: t('Terhenti'),
});

function ceiling(value) {
  if (!Number.isFinite(value) || value <= 1) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const fraction = value / magnitude;
  return (fraction <= 1 ? 1 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10) * magnitude;
}

/** A display for measured values. Only the arc is interpolated; numbers stay factual. */
export class Gauge {
  constructor(root = document.querySelector('[data-gauge]')) {
    if (!root) throw new Error('Elemen speedometer tidak ditemukan.');
    this.root = root;
    this.svg = root.querySelector('svg');
    this.arc = root.querySelector('[data-gauge-arc]');
    this.valueElement = root.querySelector('#gauge-value');
    this.unitElement = root.querySelector('#gauge-unit');
    this.labelElement = root.querySelector('[data-gauge-label]');
    this.scaleElements = [...root.querySelectorAll('[data-scale]')];
    this.phase = 'idle';
    this.limit = 100;
    this.current = 0;
    this.target = 0;
    this.frame = null;
    this.destroyed = false;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.makeTicks();
    this.reset();
  }

  makeTicks() {
    const group = this.root.querySelector('[data-gauge-ticks]');
    if (!group || group.childElementCount) return;
    const fragment = document.createDocumentFragment();
    for (let index = 0; index <= 40; index += 1) {
      const angle = (135 + index * 270 / 40) * Math.PI / 180;
      const major = index % 10 === 0;
      const inner = major ? 112 : 118;
      const line = document.createElementNS(SVG_NS, 'line');
      line.setAttribute('x1', String(170 + Math.cos(angle) * inner));
      line.setAttribute('y1', String(170 + Math.sin(angle) * inner));
      line.setAttribute('x2', String(170 + Math.cos(angle) * 124));
      line.setAttribute('y2', String(170 + Math.sin(angle) * 124));
      if (major) line.classList.add('major-tick');
      fragment.append(line);
    }
    group.append(fragment);
  }

  setPhase(phase) {
    if (this.destroyed) return;
    this.phase = phase;
    this.root.dataset.phase = phase;
    if (phase === 'download' || phase === 'upload' || phase === 'ping' || phase === 'jitter') {
      this.hasMeasurement = false;
    }
    this.labelElement.textContent = PHASE_LABELS[phase] || PHASE_LABELS.idle;
    const latency = phase === 'ping' || phase === 'jitter';
    this.unitElement.textContent = latency ? 'ms' : 'Mbps';
  }

  setValue(value) {
    if (this.destroyed) return;
    const measured = typeof value === 'number' && Number.isFinite(value) && value >= 0;
    const shown = measured ? new Intl.NumberFormat(locale, {
      minimumFractionDigits: value >= 1000 ? 0 : value < 0.1 ? 3 : value < 10 ? 2 : 1,
      maximumFractionDigits: value >= 1000 ? 0 : value < 0.1 ? 3 : value < 10 ? 2 : 1,
    }).format(value) : '—';
    this.valueElement.textContent = shown;
    this.valueElement.classList.toggle('is-long', shown.length >= 7);
    this.svg.setAttribute('aria-label', measured
      ? `${PHASE_LABELS[this.phase] || t('Kecepatan')}: ${shown} ${this.unitElement.textContent}`
      : t('Speedometer. Belum ada pengukuran.'));
    this.limit = measured ? (this.hasMeasurement ? Math.max(this.limit, ceiling(value * 1.05)) : ceiling(value * 1.05)) : 100;
    this.hasMeasurement = measured;
    this.scaleElements.forEach((element, index) => {
      const tick = this.limit * (index + 1) / 4;
      element.textContent = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(tick);
    });
    this.target = measured ? Math.min(100, value / this.limit * 100) : 0;
    this.root.classList.toggle('has-reading', measured && value > 0);
    this.animate();
  }

  animate() {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    if (this.reducedMotion.matches || Math.abs(this.target - this.current) < 0.1) {
      this.current = this.target;
      this.arc.setAttribute('stroke-dashoffset', String(100 - this.current));
      this.frame = null;
      return;
    }
    const from = this.current;
    const target = this.target;
    const started = performance.now();
    const step = (time) => {
      if (this.destroyed) return;
      const progress = Math.min(1, (time - started) / 320);
      const eased = 1 - (1 - progress) ** 3;
      this.current = from + (target - from) * eased;
      this.arc.setAttribute('stroke-dashoffset', String(100 - this.current));
      this.frame = progress < 1 ? requestAnimationFrame(step) : null;
    };
    this.frame = requestAnimationFrame(step);
  }

  reset() {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.current = 0;
    this.limit = 100;
    this.setPhase('idle');
    this.setValue(null);
  }

  destroy() {
    this.destroyed = true;
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
  }
}
