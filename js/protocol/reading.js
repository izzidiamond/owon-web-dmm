import { toHex } from '../format.js';

const EXPONENTS = { p: -12, n: -9, 'µ': -6, m: -3, '': 0, k: 3, M: 6, G: 9 };
export const BAR_SEGMENTS = 60;

/** Arma la lectura normalizada que consume el resto de la aplicación. */
export function buildReading({
  bytes, timestamp, model, protocol, negative, count, decimals, overload = '',
  func, mode = '', unit, prefix = '', flags, bargraph = null,
}) {
  const sign = negative ? '-' : '';
  // Se arma como texto decimal para no arrastrar errores (362.3 * 0.001 = 0.36229999…).
  const value = overload ? null : Number(`${sign}${count}e${-decimals}`);
  const baseValue = overload ? null : Number(`${sign}${count}e${EXPONENTS[prefix] - decimals}`);
  return {
    timestamp,
    rawHex: toHex(bytes),
    protocol,
    modelDetected: model,
    value,
    displayValue: overload ? sign + overload : sign + (count / 10 ** decimals).toFixed(decimals),
    unit,
    prefix,
    mode,
    func,
    overload: Boolean(overload),
    baseValue,
    baseUnit: unit,
    bargraph, // 0 a 60 segmentos, o null si el equipo no lo muestra
    flags,
  };
}
