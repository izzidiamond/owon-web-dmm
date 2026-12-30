// Volcado de la memoria interna (B35T+). Llega por FFF4 así:
//   20 × FF | encabezado | palabras uint16 LE | 20 × FF
// Encabezado con fecha (16 bytes): siglo, año, mes, día, h, m, s, relleno,
// intervalo uint32, longitud uint32. Sin fecha: solo la longitud.
// Las palabras con bits 10-15 = 111100 fijan función y rango; el resto son lecturas.
import { parse } from './owon6.js';

const MARK_BYTES = 20;

export class OfflineDump {
  #marks = 0;
  #started = false;
  #ending = 0;
  #low = null;
  #payload = [];
  done = false;

  get bytes() { return this.#payload.length; }

  /** Agrega una notificación. Devuelve true cuando el volcado está completo. */
  push(chunk) {
    for (const byte of chunk) {
      if (this.done) break;
      if (!this.#started) {
        this.#marks = byte === 0xff ? this.#marks + 1 : 0;
        this.#started = this.#marks === MARK_BYTES;
      } else if (this.#low === null) {
        this.#low = byte;
      } else {
        // Se compara por palabras: un dato terminado en FF no desplaza la marca final.
        this.#ending = this.#low === 0xff && byte === 0xff ? this.#ending + 1 : 0;
        this.#payload.push(this.#low, byte);
        this.#low = null;
        if (this.#ending === MARK_BYTES / 2) {
          this.#payload.length -= MARK_BYTES;
          this.done = true;
        }
      }
    }
    return this.done;
  }

  parse({ dated = true, model = 'B35T+', fallbackStart = Date.now() } = {}) {
    if (!this.done) throw new Error('El volcado de memoria está incompleto');
    const data = Uint8Array.from(this.#payload);
    const headerSize = dated ? 16 : 4;
    if (data.length < headerSize) return { startedAt: fallbackStart, interval: 1, readings: [] };

    let startedAt = fallbackStart;
    let interval = 1;
    if (dated) {
      const [century, year, month, day, h, m, s] = data;
      const date = new Date((century || 20) * 100 + year, month - 1, day, h, m, s).getTime();
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) startedAt = date;
      interval = new DataView(data.buffer).getUint32(8, true) || 1;
    }

    const readings = [];
    let range = null;
    for (let i = headerSize; i + 1 < data.length; i += 2) {
      if ((data[i + 1] & 0xfc) === 0xf0) {
        range = [data[i], data[i + 1]];
      } else if (range) {
        const frame = Uint8Array.of(...range, 0, 0, data[i], data[i + 1]);
        readings.push(parse(frame, startedAt + readings.length * interval * 1000, model));
      }
    }
    return { startedAt, interval, readings };
  }
}
