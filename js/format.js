// Formato de números, unidades y tiempos. Sin dependencias del DOM.

const PREFIXES = [
  [1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p'],
];
const NO_PREFIX = new Set(['%', '°C', '°F', 'hFE', '']);

export const FUNCTION_LABELS = {
  voltage: 'Tensión', current: 'Corriente', resistance: 'Resistencia', capacitance: 'Capacidad',
  frequency: 'Frecuencia', duty: 'Ciclo útil', temperature: 'Temperatura', diode: 'Diodo',
  continuity: 'Continuidad', hfe: 'hFE', unknown: 'Otra función',
};

export const functionLabel = (func, mode) =>
  (FUNCTION_LABELS[func] ?? func) + (mode ? ` ${mode}` : '');

/** Magnitud de una lectura: no se mezclan estadísticas ni curvas de magnitudes distintas. */
export const quantityOf = (r) => `${r.func}|${r.mode}|${r.baseUnit}`;

/** Elige el prefijo SI para mostrar un valor de magnitud `abs`. */
export function pickPrefix(abs, unit) {
  if (NO_PREFIX.has(unit) || !(abs > 0)) return [1, ''];
  return PREFIXES.find(([f]) => abs >= f * 0.99999) ?? PREFIXES.at(-1);
}

export function formatSI(value, unit, significant = 4) {
  if (value == null || !Number.isFinite(value)) return '—';
  const [factor, prefix] = pickPrefix(Math.abs(value), unit);
  const scaled = value / factor;
  const intDigits = Math.max(1, Math.floor(Math.log10(Math.abs(scaled) || 1)) + 1);
  const text = scaled.toFixed(Math.max(0, Math.min(4, significant - intDigits)));
  return `${text} ${prefix}${unit}`.trim();
}

/** Etiquetas de un eje: todas con el mismo prefijo y los decimales que pide el paso. */
export function axisLabels(splits, incr, unit) {
  const [factor, prefix] = pickPrefix(Math.max(...splits.map(Math.abs)), unit);
  const step = incr / factor;
  const decimals = Math.max(0, Math.min(6, Math.ceil(-Math.log10(step) - 1e-9)));
  return splits.map((v) => `${(v / factor).toFixed(decimals)} ${prefix}${unit}`.trim());
}

export function formatElapsed(seconds, decimals = 0) {
  const sign = seconds < 0 ? '-' : '';
  const scale = 10 ** decimals;
  const total = Math.round(Math.abs(seconds) * scale) / scale;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = (total % 60).toFixed(decimals).padStart(decimals ? 3 + decimals : 2, '0');
  return `${sign}${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${s}`;
}

const pad = (n, w = 2) => String(n).padStart(w, '0');

export function localTimestamp(ms, msSeparator = '.') {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${msSeparator}${pad(d.getMilliseconds(), 3)}`;
}

export const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
export const fromHex = (text) => Uint8Array.from(text.trim().split(/\s+/), (h) => parseInt(h, 16));
