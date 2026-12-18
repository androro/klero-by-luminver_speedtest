import { t } from './i18n.js';
// KLERO-defined heuristic tiers, not Ookla methodology or service guarantees.
// Each tier: minimum download Mbps, minimum upload Mbps, maximum HTTP RTT ms,
// maximum HTTP RTT variation ms. null means that metric is not used.
export const QUALITY_RULES = Object.freeze({
  browsing: [[0.5, 0.2, 900, 150], [1, 0.3, 500, 100], [3, 0.5, 250, 60], [8, 1, 150, 30], [15, 2, 80, 15]],
  gaming: [[1, 0.5, 300, 80], [2, 1, 180, 50], [3, 1, 120, 30], [5, 2, 75, 15], [10, 3, 40, 8]],
  streaming: [[1, null, null, null], [3, null, null, null], [5, null, null, null], [15, null, null, null], [25, null, null, null]],
  videoCall: [[0.5, 0.5, 600, 100], [1, 1, 350, 60], [2, 2, 250, 40], [4, 4, 150, 25], [8, 8, 80, 15]],
});
export const QUALITY_LABELS = [t('Sangat terbatas'), t('Terbatas'), t('Cukup'), t('Baik'), t('Sangat baik'), t('Prima')];
export function qualityScores(result) {
  if (!result || !['download','upload','ping','jitter'].every(key => Number.isFinite(result[key]) && result[key] >= 0)) return null;
  return Object.fromEntries(Object.entries(QUALITY_RULES).map(([key, tiers]) => {
    let score = 0;
    for (const [d,u,p,j] of tiers) {
      if ((d === null || result.download >= d) && (u === null || result.upload >= u) && (p === null || result.ping <= p) && (j === null || result.jitter <= j)) score++;
    }
    return [key, score];
  }));
}
export function renderQuality(root, result) {
  const scores = qualityScores(result);
  for (const item of root.querySelectorAll('[data-quality]')) {
    const score = scores?.[item.dataset.quality];
    const label = score === undefined ? t('Belum diuji') : `${score}/5 · ${QUALITY_LABELS[score]}`;
    item.querySelector('.quality-rating').textContent = label;
    item.querySelector('.quality-dots').setAttribute('aria-label', label);
    item.querySelectorAll('.quality-dot').forEach((dot,i) => dot.classList.toggle('is-filled', score !== undefined && i < score));
  }
}
