// Display principal y estadísticas.
import { formatSI, functionLabel } from '../format.js';
import { BAR_SEGMENTS } from '../protocol/reading.js';

const STALE_AFTER = 3000;

export class Display {
  #el = {};
  #last = null;
  #lastSeen = 0;
  #connected = false;

  constructor(root) {
    this.root = root;
    for (const el of root.querySelectorAll('[data-el]')) this.#el[el.dataset.el] = el;
    this.#el.bar.replaceChildren(...Array.from({ length: BAR_SEGMENTS }, () => document.createElement('i')));
    setInterval(() => this.#checkStale(), 500);
    this.blank();
  }

  show(reading) {
    this.#last = reading;
    this.#lastSeen = Date.now();
    const { value, unit, func, mode, model, bar } = this.#el;
    value.textContent = reading.displayValue;
    unit.textContent = reading.prefix + reading.unit;
    func.textContent = functionLabel(reading.func, '');
    mode.textContent = reading.mode;
    model.textContent = `${reading.modelDetected} · ${reading.protocol} bytes`;
    this.root.classList.toggle('overload', reading.overload);
    for (const flag of this.root.querySelectorAll('[data-flag]')) {
      const on = flag.dataset.flag === 'ol' ? reading.overload : reading.flags[flag.dataset.flag];
      flag.classList.toggle('on', Boolean(on));
    }
    bar.classList.toggle('off', reading.bargraph === null);
    [...bar.children].forEach((s, i) => s.classList.toggle('on', i < (reading.bargraph ?? 0)));
    bar.setAttribute('aria-valuenow', reading.bargraph ?? 0);
    this.#checkStale();
  }

  setConnected(connected) {
    this.#connected = connected;
    if (connected) this.#lastSeen = Date.now();
    this.#checkStale();
  }

  blank() {
    this.#last = null;
    this.#el.value.textContent = '----';
    for (const k of ['unit', 'func', 'mode', 'model']) this.#el[k].textContent = '';
    for (const flag of this.root.querySelectorAll('.on')) flag.classList.remove('on');
    this.root.classList.remove('overload');
  }

  // Hay equipos que dejan de transmitir mientras HOLD está activo: no es un corte.
  #checkStale() {
    const stale = this.#connected && Date.now() - this.#lastSeen > STALE_AFTER;
    const seconds = Math.round((Date.now() - this.#lastSeen) / 1000);
    this.root.classList.toggle('stale', stale || !this.#connected);
    this.#el.notice.textContent = !this.#connected
      ? (this.#last ? 'Desconectado: último valor recibido' : '')
      : !stale ? ''
        : this.#last?.flags.hold ? 'HOLD: el equipo no está transmitiendo'
          : `Sin datos hace ${seconds} s`;
  }
}

export function renderStats(root, stats) {
  const set = (name, text) => { root.querySelector(`[data-stat="${name}"]`).textContent = text; };
  for (const k of ['min', 'max', 'mean']) set(k, formatSI(stats[k], stats.unit));
  set('count', String(stats.count));
}
