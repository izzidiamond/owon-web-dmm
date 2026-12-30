// Consola de diagnóstico: tramas crudas, cadencia y captura descargable.
import { download, fileName } from '../export.js';
import { localTimestamp, toHex } from '../format.js';

const MAX_ROWS = 500;
const MAX_CAPTURE = 50_000;
const RATE_WINDOW = 20;

export class FrameConsole {
  #body; #rate; #count; #pause;
  #capture = [];
  #intervals = [];
  #last = null;
  #total = 0;

  constructor(root) {
    this.#body = root.querySelector('tbody');
    this.#rate = root.querySelector('[data-rate]');
    this.#count = root.querySelector('[data-count]');
    this.#pause = root.querySelector('[data-pause]');
    this.#pause.addEventListener('click', () => {
      const paused = this.#pause.getAttribute('aria-pressed') !== 'true';
      this.#pause.setAttribute('aria-pressed', String(paused));
      this.#pause.textContent = paused ? 'Reanudar' : 'Pausar';
    });
    root.querySelector('[data-clear]').addEventListener('click', () => this.clear());
    root.querySelector('[data-capture]').addEventListener('click', () => this.#save());
  }

  /** `result` es el texto decodificado; `error`, el motivo por el que no se pudo. */
  add({ bytes, timestamp }, { result = '', error = '', info = null }) {
    const delta = this.#last === null ? null : timestamp - this.#last;
    this.#last = timestamp;
    this.#total += 1;
    if (delta !== null) {
      this.#intervals.push(delta);
      if (this.#intervals.length > RATE_WINDOW) this.#intervals.shift();
    }
    const hex = toHex(bytes);
    this.#capture.push({ t: timestamp, len: bytes.length, hex, decoded: error ? `ERROR: ${error}` : result });
    if (this.#capture.length > MAX_CAPTURE) this.#capture.splice(0, MAX_CAPTURE / 10);
    this.info = info;

    this.#count.textContent = `${this.#total} tramas`;
    if (this.#intervals.length) {
      const mean = this.#intervals.reduce((a, b) => a + b, 0) / this.#intervals.length;
      this.#rate.textContent = `${bytes.length} bytes · cada ~${Math.round(mean)} ms`;
    }
    if (this.#pause.getAttribute('aria-pressed') === 'true') return;

    const row = document.createElement('tr');
    if (error) row.className = 'bad';
    for (const text of [localTimestamp(timestamp).slice(11), delta === null ? '—' : `${delta} ms`, bytes.length, hex, error || result]) {
      row.insertCell().textContent = text;
    }
    this.#body.prepend(row);
    if (this.#body.rows.length > MAX_ROWS) this.#body.deleteRow(-1);
  }

  /** Una reconexión no cuenta como intervalo entre tramas. */
  breakTiming() { this.#last = null; this.#intervals = []; }

  clear() {
    this.#body.replaceChildren();
    this.#capture = [];
    this.#total = 0;
    this.breakTiming();
    this.#rate.textContent = '';
    this.#count.textContent = '0 tramas';
  }

  #save() {
    if (!this.#capture.length) return;
    const data = { app: 'web-dmm-logger', savedAt: new Date().toISOString(), device: this.info, frames: this.#capture };
    const name = fileName(`captura ${localTimestamp(Date.now()).slice(0, 19)}`, 'json');
    download(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }), name);
  }
}
