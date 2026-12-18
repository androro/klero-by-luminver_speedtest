import translations from './en.js';

export function preference(key) {
  try { return globalThis.localStorage?.getItem('klero:' + key); }
  catch { return null; }
}

const override = new URLSearchParams(globalThis.location?.search).get('lang');
export const english = (override || preference('lang')) === 'en';
export const locale = english ? 'en-US' : 'id-ID';

export function t(text) {
  if (!english || !text || !Object.hasOwn(translations, text.trim())) return text;
  return text.replace(text.trim(), translations[text.trim()]);
}

// Translate diagnostics at presentation time so historical records remain intact.
export function translateNote(note) {
  if (!english || !note) return note;
  if (note.startsWith('Informasi koneksi tidak tersedia:')) return 'Connection information unavailable.';
  const phase = note.match(/^(Durasi|Batas payload|Batas jumlah request) (download|upload) /);
  if (phase) {
    if (phase[1] === 'Durasi') return 'The ' + phase[2] + ' took less than 3 seconds. Overhead can affect short tests more. See transfer details.';
    return 'The ' + phase[2] + (phase[1] === 'Batas payload' ? ' payload' : ' request') + ' limit was reached. Results use the actual elapsed time.';
  }
  if (note.startsWith('Endpoint pengujian')) return 'Test endpoint returned HTTP ' + note.match(/\d+/)?.[0] + '. Check server settings.';
  if (note.startsWith('Terlalu banyak request')) return 'Too many requests. Try again later.';
  return t(note);
}
