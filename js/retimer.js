// Corrige la hora de las tramas que llegan amontonadas.
//
// La única hora disponible es la de llegada. Si el sistema está muy cargado, las
// tramas esperan y se entregan todas juntas. Una trama que llega tarde se retiene un
// instante: si la siguen otras, se reparten hacia atrás con el ritmo habitual del
// equipo y se marcan con `timeEstimated`. Si llega sola, fue un silencio real y su
// hora no se toca.

const HISTORY = 31;
const MIN_HISTORY = 5; // sin un ritmo conocido no se corrige nada
const LATE = 1.5; // en períodos: demora a partir de la cual se sospecha una ráfaga
const TOGETHER = 0.4; // en períodos: separación máxima dentro de una ráfaga

export class Retimer {
  #emit;
  #intervals = [];
  #lastArrival = null;
  #lastTime = -Infinity; // hora de la última lectura entregada
  #held = [];
  #timer = null;

  constructor(emit) { this.#emit = emit; }

  add(reading) {
    const arrival = reading.timestamp;
    const interval = this.#lastArrival === null ? null : arrival - this.#lastArrival;
    this.#lastArrival = arrival;
    const period = this.#period();

    if (this.#held.length) {
      if (interval <= period * TOGETHER) {
        this.#held.push(reading);
        this.#schedule(period);
        return;
      }
      this.flush(); // se decide por la hora de llegada: el temporizador puede atrasarse
    }
    if (period !== null && interval > period * LATE) {
      this.#held.push(reading);
      this.#schedule(period);
      return;
    }
    if (interval !== null) this.#learn(interval);
    this.#deliver(reading);
  }

  /** Entrega lo retenido. Llamar antes de pausar, detener o ante una desconexión. */
  flush() {
    clearTimeout(this.#timer);
    const burst = this.#held;
    if (!burst.length) return;
    this.#held = [];
    if (burst.length > 1) {
      const end = burst.at(-1).timestamp;
      const step = Math.min(this.#period(), (end - this.#lastTime) / burst.length);
      burst.slice(0, -1).forEach((reading, i) => {
        reading.timestamp = Math.round(end - (burst.length - 1 - i) * step);
        reading.timeEstimated = true;
      });
      this.#learn(step);
    }
    burst.forEach((reading) => this.#deliver(reading));
  }

  /** Tras un corte, el silencio no dice nada sobre el ritmo. */
  reset() {
    this.flush();
    this.#lastArrival = null;
    this.#intervals = [];
  }

  #deliver(reading) {
    this.#lastTime = reading.timestamp;
    this.#emit(reading);
  }

  #schedule(period) {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.flush(), period * TOGETHER + 20);
  }

  #learn(interval) {
    this.#intervals.push(interval);
    if (this.#intervals.length > HISTORY) this.#intervals.shift();
  }

  /** Mediana de los últimos intervalos, o null si todavía hay pocos. */
  #period() {
    if (this.#intervals.length < MIN_HISTORY) return null;
    return this.#intervals.toSorted((a, b) => a - b)[this.#intervals.length >> 1];
  }
}
