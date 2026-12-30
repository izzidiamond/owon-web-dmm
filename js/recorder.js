// Grabador de sesiones. Cada muestra se confirma en IndexedDB al llegar, así una
// recarga accidental no pierde lo ya medido.
import * as db from './db.js';
import { toSample } from './export.js';
import { localTimestamp } from './format.js';

const lockName = (id) => `web-dmm-logger-rec-${id}`;

/** Eventos: 'change' cuando cambia el estado o el contador, 'error' {error}. */
export class Recorder extends EventTarget {
  state = 'idle'; // idle | recording | paused
  session = null;
  count = 0;
  #seq = 0;
  #lastTime = -Infinity;
  #gap = false;
  #pending = Promise.resolve();
  #releaseLock = null;

  async start({ interval = 0, source = 'ble' } = {}) {
    if (this.state !== 'idle') return;
    const startedAt = Date.now();
    const session = {
      name: `Sesión ${localTimestamp(startedAt).slice(0, 19)}`,
      startedAt, endedAt: null, status: 'recording', interval, source, model: null, protocol: null, units: [],
    };
    this.state = 'recording'; // antes de esperar: un doble clic no crea dos sesiones
    try {
      session.id = await db.addSession(session);
    } catch (error) {
      this.state = 'idle';
      throw error;
    }
    this.session = session;
    this.count = this.#seq = 0;
    this.#lastTime = -Infinity;
    this.#gap = false;
    // El bloqueo dura lo que dura la página: permite distinguir una sesión que se
    // está grabando en otra pestaña de una que quedó interrumpida.
    navigator.locks?.request(lockName(session.id), () => new Promise((r) => { this.#releaseLock = r; }));
    navigator.storage?.persist?.();
    this.#changed();
  }

  pause() {
    if (this.state !== 'recording' || !this.session) return;
    this.state = 'paused';
    this.#gap = true;
    this.#changed();
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'recording';
    this.#lastTime = -Infinity;
    this.#changed();
  }

  /** Marca un corte de datos (desconexión): el gráfico no une los extremos. */
  markGap() { this.#gap = true; }

  add(reading) {
    if (this.state !== 'recording' || !this.session) return;
    const { session } = this;
    if (reading.timestamp < session.startedAt) return; // medida antes de empezar, llegó tarde
    // Tolerancia de 50 ms para no saltear una trama que llegó apenas antes.
    if (session.interval && reading.timestamp - this.#lastTime < session.interval * 1000 - 50) return;
    this.#lastTime = reading.timestamp;

    const sample = { sessionId: session.id, seq: this.#seq++, ...toSample(reading, this.#gap) };
    this.#gap = false;
    const isNewUnit = reading.baseUnit && !session.units.includes(reading.baseUnit);
    if (!session.model || isNewUnit) {
      session.model ??= reading.modelDetected;
      session.protocol ??= reading.protocol;
      if (isNewUnit) session.units.push(reading.baseUnit);
      this.#save(() => db.putSession(session));
    }
    this.#save(async () => {
      await db.addSamples([sample]);
      this.count += 1;
      this.#changed();
    });
  }

  async stop() {
    if (this.state === 'idle' || !this.session) return null;
    const { session } = this;
    this.state = 'idle';
    this.session = null;
    await this.#pending;
    session.endedAt = Date.now();
    session.status = 'saved';
    try {
      await db.putSession(session);
    } finally {
      this.#releaseLock?.();
      this.#releaseLock = null;
      this.#changed();
    }
    return session;
  }

  #save(work) {
    this.#pending = this.#pending.then(work).catch((error) => {
      this.dispatchEvent(new CustomEvent('error', { detail: { error } }));
    });
  }

  #changed() { this.dispatchEvent(new Event('change')); }
}

/** Guarda como sesión un volcado de la memoria interna. */
export async function importMemory({ startedAt, interval, readings }, { model, source }) {
  const units = [...new Set(readings.map((r) => r.baseUnit).filter(Boolean))];
  const session = {
    name: `Memoria ${localTimestamp(startedAt).slice(0, 19)}`,
    startedAt, endedAt: readings.at(-1)?.timestamp ?? startedAt, status: 'saved', interval,
    source: `${source}-memory`, model, protocol: '6', units,
  };
  session.id = await db.addSession(session);
  await db.addSamples(readings.map((r, seq) => ({ sessionId: session.id, seq, ...toSample(r) })));
  return session;
}

/** Sesiones con su cantidad de muestras y estado real. */
export async function listSessions() {
  const held = new Set((await navigator.locks?.query())?.held?.map((l) => l.name));
  return Promise.all((await db.listSessions()).map(async (s) => ({
    ...s,
    samples: await db.countSamples(s.id),
    status: s.status === 'recording' && !held.has(lockName(s.id)) ? 'interrupted' : s.status,
  })));
}
