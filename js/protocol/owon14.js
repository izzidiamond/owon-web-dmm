// Trama de 14 bytes del FS9922-DMM4 (Owon B35 / B35T hasta ~2017).
//
//  0     signo '+' / '-'
//  1-4   cuatro dígitos ASCII, o "?0:?" en sobrecarga
//  5     espacio
//  6     punto decimal: '0' ninguno, '1' 0.000, '2' 00.00, '4' 000.0
//  7-10  flags de modo, estado, prefijo y unidad
//  11    barra analógica: bit 7 signo, bits 0-6 valor
//  12-13 CR LF
import { buildReading, BAR_SEGMENTS } from './reading.js';

export const LENGTH = 14;
const DECIMALS = { 0x30: 0, 0x31: 3, 0x32: 2, 0x34: 1 };

export const matches = (b) =>
  b.length === LENGTH && (b[0] === 0x2b || b[0] === 0x2d) && b[12] === 0x0d && b[13] === 0x0a;

export function parse(b, timestamp = Date.now()) {
  if (!matches(b)) throw new Error('No es una trama de 14 bytes válida');

  const digits = String.fromCharCode(...b.subarray(1, 5));
  const overload = digits === '?0:?' ? 'OL' : '';
  if (!overload && !/^\d{4}$/.test(digits)) throw new Error(`Dígitos inválidos: "${digits}"`);
  const decimals = overload ? 0 : DECIMALS[b[6]];
  if (decimals === undefined) throw new Error(`Punto decimal inválido: 0x${b[6].toString(16)}`);

  const [, , , , , , , state, extra, scale, unitBits, bar] = b;
  const prefix =
    extra & 0x02 ? 'n' : scale & 0x80 ? 'µ' : scale & 0x40 ? 'm' : scale & 0x20 ? 'k' : scale & 0x10 ? 'M' : '';

  return buildReading({
    bytes: b,
    timestamp,
    protocol: '14',
    model: 'B35T',
    negative: b[0] === 0x2d,
    count: overload ? 0 : Number(digits),
    decimals,
    overload,
    prefix,
    mode: state & 0x10 ? 'DC' : state & 0x08 ? 'AC' : '',
    ...functionOf(scale, unitBits),
    bargraph: state & 0x01 ? Math.min(BAR_SEGMENTS, bar & 0x7f) : null,
    flags: {
      hold: Boolean(state & 0x02),
      rel: Boolean(state & 0x04),
      auto: Boolean(state & 0x20),
      min: Boolean(extra & 0x10),
      max: Boolean(extra & 0x20),
      lowBat: Boolean(extra & 0x04),
    },
  });
}

function functionOf(scale, unit) {
  // Diodo y continuidad encienden además el bit de V o de Ω: se miran primero.
  if (scale & 0x04) return { func: 'diode', unit: 'V' };
  if (scale & 0x08) return { func: 'continuity', unit: 'Ω' };
  if (scale & 0x02) return { func: 'duty', unit: '%' };
  if (unit & 0x80) return { func: 'voltage', unit: 'V' };
  if (unit & 0x40) return { func: 'current', unit: 'A' };
  if (unit & 0x20) return { func: 'resistance', unit: 'Ω' };
  if (unit & 0x10) return { func: 'hfe', unit: 'hFE' };
  if (unit & 0x08) return { func: 'frequency', unit: 'Hz' };
  if (unit & 0x04) return { func: 'capacitance', unit: 'F' };
  if (unit & 0x02) return { func: 'temperature', unit: '°C' };
  if (unit & 0x01) return { func: 'temperature', unit: '°F' };
  return { func: 'unknown', unit: '' };
}
