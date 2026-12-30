import { quantityOf } from './format.js';

/** Mínimo, máximo y promedio en unidad base. Se reinicia al cambiar de magnitud. */
export class Stats {
  constructor() { this.reset(); }

  reset() {
    this.quantity = null;
    this.unit = '';
    this.count = 0;
    this.min = null;
    this.max = null;
    this.mean = null;
  }

  add(reading) {
    const quantity = quantityOf(reading);
    if (quantity !== this.quantity) {
      this.reset();
      this.quantity = quantity;
      this.unit = reading.baseUnit;
    }
    const v = reading.baseValue;
    if (v === null) return; // OL no es un valor
    this.count += 1;
    this.min = this.min === null ? v : Math.min(this.min, v);
    this.max = this.max === null ? v : Math.max(this.max, v);
    this.mean = this.mean === null ? v : this.mean + (v - this.mean) / this.count;
  }
}
