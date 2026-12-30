import * as owon14 from './owon14.js';
import * as owon6 from './owon6.js';

/** Formato de una notificación: '14', '6' o null si no se reconoce. */
export function detect(bytes) {
  if (owon14.matches(bytes)) return '14';
  if (bytes.length > 0 && bytes.length % owon6.LENGTH === 0) return '6';
  return null;
}

/**
 * Decodifica una notificación BLE. `protocol` es 'auto', '14' o '6'.
 * Una notificación puede traer varias tramas de 6 bytes.
 * Lanza Error si los bytes no corresponden al formato.
 */
export function decode(bytes, { protocol = 'auto', timestamp = Date.now(), model } = {}) {
  const format = protocol === 'auto' ? detect(bytes) : protocol;
  if (format === '14') return [owon14.parse(bytes, timestamp)];
  if (format === '6') {
    if (!bytes.length || bytes.length % owon6.LENGTH) {
      throw new Error(`Longitud ${bytes.length}: no es múltiplo de 6`);
    }
    const readings = [];
    for (let i = 0; i < bytes.length; i += owon6.LENGTH) {
      readings.push(owon6.parse(bytes.subarray(i, i + owon6.LENGTH), timestamp, model));
    }
    return readings;
  }
  throw new Error(`Formato no reconocido (${bytes.length} bytes)`);
}
