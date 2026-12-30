// Trama de 6 bytes (Owon B35T+ / B41T+ y equipos posteriores a ~2017).
// Tres uint16 little-endian:
//  1) bits 0-2 decimales (6 = UL, 7 = OL), 3-5 prefijo, 6-9 función
//  2) estado: HOLD, REL, AUTO, batería baja, MIN, MAX (bits 0 a 5)
//  3) bit 15 signo, bits 0-14 magnitud (no es complemento a dos)
import { buildReading, BAR_SEGMENTS } from './reading.js';

export const LENGTH = 6;
const PREFIXES = ['p', 'n', 'µ', 'm', '', 'k', 'M', 'G'];
const FUNCTIONS = [
  { func: 'voltage', mode: 'DC', unit: 'V' },
  { func: 'voltage', mode: 'AC', unit: 'V' },
  { func: 'current', mode: 'DC', unit: 'A' },
  { func: 'current', mode: 'AC', unit: 'A' },
  { func: 'resistance', unit: 'Ω' },
  { func: 'capacitance', unit: 'F' },
  { func: 'frequency', unit: 'Hz' },
  { func: 'duty', unit: '%' },
  { func: 'temperature', unit: '°C' },
  { func: 'temperature', unit: '°F' },
  { func: 'diode', unit: 'V' },
  { func: 'continuity', unit: 'Ω' },
  { func: 'hfe', unit: 'hFE' },
];
const UNKNOWN = { func: 'unknown', unit: '' };
const WITHOUT_PREFIX = new Set(['duty', 'temperature', 'hfe', 'unknown']);
const WITH_BAR = new Set(['voltage', 'current', 'resistance', 'capacitance']);

const COUNTS = { 'B41T+': 22000 };

export function parse(b, timestamp = Date.now(), model = 'B35T+') {
  if (b.length !== LENGTH) throw new Error('No es una trama de 6 bytes');
  const range = b[0] | (b[1] << 8);
  const status = b[2] | (b[3] << 8);
  const raw = b[4] | (b[5] << 8);

  const dp = range & 7;
  const overload = dp === 7 ? 'OL' : dp === 6 ? 'UL' : '';
  const fn = FUNCTIONS[(range >> 6) & 0x0f] ?? UNKNOWN;
  const count = raw & 0x7fff;

  // El equipo no transmite la barra: se calcula sobre el fondo de escala.
  let bargraph = null;
  if (WITH_BAR.has(fn.func)) {
    bargraph = overload === 'OL' ? BAR_SEGMENTS
      : Math.min(BAR_SEGMENTS, Math.round((count / (COUNTS[model] ?? 6000)) * BAR_SEGMENTS));
  }

  return buildReading({
    bytes: b,
    timestamp,
    protocol: '6',
    model,
    negative: Boolean(raw & 0x8000),
    count,
    decimals: overload ? 0 : dp,
    overload,
    prefix: WITHOUT_PREFIX.has(fn.func) ? '' : PREFIXES[(range >> 3) & 7],
    ...fn,
    bargraph,
    flags: {
      hold: Boolean(status & 0x01),
      rel: Boolean(status & 0x02),
      auto: Boolean(status & 0x04),
      lowBat: Boolean(status & 0x08),
      min: Boolean(status & 0x10),
      max: Boolean(status & 0x20),
    },
  });
}
