// Multímetro simulado: misma interfaz que BleMeter, con tramas sintéticas en
// cualquiera de los dos formatos. Se activa con ?demo=14 o ?demo=6.
import { KEYS, parseDeviceInfo } from './protocol/commands.js';

const PREFIX_CODES = { n: 1, 'µ': 2, m: 3, '': 4, k: 5, M: 6 };
const EXPONENTS = { n: -9, 'µ': -6, m: -3, '': 0, k: 3, M: 6 };

// code: función en la trama de 6 bytes; unit y scale: bytes 10 y 9 en la de 14.
// ranges: [prefijo, decimales], de menor a mayor, sobre 6000 cuentas.
const FUNCTIONS = [
  { code: 0, unit: 0x80, mode: 0x10, ranges: [['m', 1], ['', 3], ['', 2]], signal: (t) => 1.2 + 1.6 * Math.sin(t / 9) + 0.004 * Math.sin(t * 5) },
  { code: 1, unit: 0x80, mode: 0x08, ranges: [['', 3], ['', 2], ['', 1]], signal: (t) => 221 + 2.5 * Math.sin(t / 6) },
  { code: 4, unit: 0x20, mode: 0, ranges: [['', 1], ['k', 3], ['k', 2], ['k', 1], ['M', 3], ['M', 2]], signal: (t) => (t % 20 > 14 ? Infinity : 4700 + 12 * Math.sin(t)) },
  { code: 8, unit: 0x02, mode: 0, ranges: [['', 1]], signal: (t) => 24.5 + 3 * Math.sin(t / 30) },
];

export class DemoMeter extends EventTarget {
  state = 'disconnected';
  info = null;
  source = 'demo';
  canReconnect = false;
  canWriteKeys = true;
  #timer = null;
  #start = Date.now();
  #fn = 0;
  #manualRange = null;
  #hold = null;
  #rel = 0;
  #relOn = false;
  #minmax = '';
  #extremes = null;
  #reply = new Uint8Array(4);
  #dumping = false;

  constructor(format) {
    super();
    this.format = format;
  }

  async connect() {
    this.#emit('state', { state: (this.state = 'connecting'), message: 'Conectando con el simulador…' });
    await new Promise((r) => setTimeout(r, 300));
    this.#emit('state', { state: (this.state = 'connected'), message: `Simulador (${this.format} bytes)` });
    this.info = this.format === '6' ? parseDeviceInfo(Uint8Array.of(35, 80, 0, 1, 2, 0)) : null;
    this.#emit('info', { info: this.info });
    this.#timer = setInterval(() => { if (!this.#dumping) this.#notify(this.#frame()); }, 500);
  }

  disconnect(message = '') {
    clearInterval(this.#timer);
    this.#emit('state', { state: (this.state = 'disconnected'), message });
  }

  async sendKey(key) {
    const name = Object.keys(KEYS).find((k) => KEYS[k][0] === key[0] && KEYS[k][1] === key[1]);
    const fn = FUNCTIONS[this.#fn];
    if (name === 'select') {
      this.#fn = (this.#fn + 1) % FUNCTIONS.length;
      this.#manualRange = this.#hold = this.#extremes = null;
      this.#relOn = false;
      this.#minmax = '';
    } else if (name === 'range') {
      this.#manualRange = ((this.#manualRange ?? -1) + 1) % fn.ranges.length;
    } else if (name === 'auto') {
      this.#manualRange = null;
    } else if (name === 'hold') {
      this.#hold = this.#hold === null ? this.#signal() : null;
    } else if (name === 'rel') {
      this.#relOn = !this.#relOn;
      this.#rel = fn.signal(this.#elapsed());
    } else if (name === 'minmax') {
      this.#minmax = this.#minmax === 'max' ? 'min' : 'max';
    } else if (name === 'minmaxOff') {
      this.#minmax = '';
      this.#extremes = null;
    }
  }

  async sendCommand(bytes) {
    const text = String.fromCharCode(...bytes);
    if (text.startsWith('*READlen?')) {
      this.#reply = Uint8Array.of(64, 0, 0, 0);
    } else if (text.startsWith('*READ1?')) {
      const dump = memoryDump();
      this.#dumping = true; // el equipo suspende las lecturas en vivo durante el volcado
      for (let i = 0; i < dump.length; i += 20) {
        setTimeout(() => this.#notify(dump.slice(i, i + 20)), 5 * (i / 20 + 1));
      }
      setTimeout(() => { this.#dumping = false; }, 5 * (dump.length / 20 + 2));
    }
  }

  async readReply() { return this.#reply; }

  #elapsed() { return (Date.now() - this.#start) / 1000; }

  #signal() {
    if (this.#hold !== null) return this.#hold;
    let v = FUNCTIONS[this.#fn].signal(this.#elapsed());
    if (this.#relOn) v -= this.#rel;
    if (this.#minmax) {
      this.#extremes ??= [v, v];
      this.#extremes = [Math.min(this.#extremes[0], v), Math.max(this.#extremes[1], v)];
      v = this.#extremes[this.#minmax === 'min' ? 0 : 1];
    }
    return v;
  }

  #frame() {
    const fn = FUNCTIONS[this.#fn];
    const v = this.#signal();
    const countsIn = ([p, d]) => Math.round(Math.abs(v) * 10 ** (d - EXPONENTS[p]));
    const auto = this.#manualRange === null;
    let index = auto ? fn.ranges.findIndex((r) => countsIn(r) < 6000) : this.#manualRange;
    if (index < 0) index = fn.ranges.length - 1;
    const [prefix, decimals] = fn.ranges[index];
    const count = countsIn(fn.ranges[index]);
    const state = {
      fn, prefix, decimals, count, auto, ol: count >= 6000, negative: v < 0,
      hold: this.#hold !== null, rel: this.#relOn, min: this.#minmax === 'min', max: this.#minmax === 'max',
    };
    return this.format === '6' ? encode6(state) : encode14(state);
  }

  #notify(bytes) {
    if (this.state === 'connected') this.#emit('data', { bytes, timestamp: Date.now() });
  }

  #emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
}

function encode6({ fn, prefix, decimals, count, auto, ol, negative, hold, rel, min, max }) {
  const range = 0xf000 | (fn.code << 6) | (PREFIX_CODES[prefix] << 3) | (ol ? 7 : decimals);
  const status = hold | (rel << 1) | (auto << 2) | (min << 4) | (max << 5);
  const raw = ol ? 0x7fff : count | (negative ? 0x8000 : 0);
  return Uint8Array.of(range & 0xff, range >> 8, status, 0, raw & 0xff, raw >> 8);
}

function encode14({ fn, prefix, decimals, count, auto, ol, negative, hold, rel, min, max }) {
  const digits = ol ? '?0:?' : String(count).padStart(4, '0');
  const point = { 0: 0x30, 1: 0x34, 2: 0x32, 3: 0x31 }[decimals];
  const scale = { 'µ': 0x80, m: 0x40, k: 0x20, M: 0x10 }[prefix] ?? 0;
  return Uint8Array.of(
    negative ? 0x2d : 0x2b, ...[...digits].map((c) => c.charCodeAt(0)), 0x20, point,
    fn.mode | (auto << 5) | (rel << 2) | (hold << 1) | 1, (max << 5) | (min << 4) | (prefix === 'n' ? 2 : 0), scale, fn.unit,
    ol ? 61 : Math.round(count / 100) | (negative ? 0x80 : 0), 0x0d, 0x0a,
  );
}

function memoryDump() {
  const mark = new Array(20).fill(0xff);
  const words = [0x22, 0xf0]; // DC V, 2 decimales
  for (let i = 0; i < 300; i++) {
    const count = 1200 + Math.round(80 * Math.sin(i / 20));
    words.push(count & 0xff, count >> 8);
  }
  const length = words.length + 4;
  return Uint8Array.from([
    ...mark, 20, 26, 12, 28, 9, 30, 0, 0, 2, 0, 0, 0, length & 0xff, length >> 8, 0, 0, ...words, ...mark,
  ]);
}
