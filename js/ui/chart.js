// Gráfico de valores en unidad base contra el tiempo, sobre uPlot.
// uPlot ya reduce las series densas a mínimo y máximo por píxel al dibujar.
import uPlot from '../../vendor/uplot/uPlot.esm.js';
import { axisLabels, formatElapsed, formatSI, functionLabel, localTimestamp, quantityOf } from '../format.js';

const MAX_LIVE_POINTS = 200_000;
const NARROW = 600;
const MIN_SPAN = 0.5; // segundos visibles como mínimo
const TIME_STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 28800, 86400, 172800, 604800];

class Series {
  constructor(key, label, unit) { Object.assign(this, { key, label, unit, x: [], y: [] }); }

  push(t, v, gap) {
    if (gap && this.x.length) {
      this.x.push(Math.max(this.x.at(-1), t - 0.001));
      this.y.push(null);
    }
    this.x.push(t);
    this.y.push(v);
  }

  trim() {
    if (this.x.length <= MAX_LIVE_POINTS) return;
    this.x.splice(0, MAX_LIVE_POINTS / 10);
    this.y.splice(0, MAX_LIVE_POINTS / 10);
  }
}

class DataSet {
  series = new Map();
  start = null;
  last = null; // última serie que recibió datos

  add(key, label, unit, ms, value, gap) {
    this.start ??= ms / 1000;
    let s = this.series.get(key);
    if (!s) this.series.set(key, (s = new Series(key, label, unit)));
    // Al volver a una magnitud ya medida, no se une con el tramo anterior.
    s.push(ms / 1000, value, gap || (this.last !== null && this.last !== key));
    this.last = key;
    return s;
  }
}

export class Chart {
  #root; #plot = null; #plotKey = ''; #tip; #select; #follow; #window; #axis; #empty;
  #live = new DataSet();
  #saved = null;
  #chosen = null; // magnitud elegida a mano, o null para seguir la última
  #dirty = false;
  #liveGap = false;

  constructor(root) {
    this.#root = root.querySelector('[data-plot]');
    this.#select = root.querySelector('[data-quantity]');
    this.#follow = root.querySelector('[data-follow]');
    this.#window = root.querySelector('[data-window]');
    this.#axis = root.querySelector('[data-axis]');
    this.#empty = root.querySelector('[data-empty]');
    this.#tip = document.createElement('div');
    this.#tip.className = 'tip';
    this.#tip.hidden = true;

    this.#select.addEventListener('change', () => { this.#chosen = this.#select.value; this.#render(true); });
    this.#axis.addEventListener('change', () => this.#render(true));
    this.#follow.addEventListener('change', () => this.#render(this.#follow.checked));
    this.#window.addEventListener('change', () => { this.#follow.checked = true; this.#render(true); });
    root.querySelector('[data-reset]').addEventListener('click', () => this.#resetZoom());

    new ResizeObserver(() => this.#plot?.setSize(this.#size())).observe(this.#root);
    // Un redibujo por tanda alcanza: el multímetro manda pocas tramas por segundo.
    setInterval(() => { if (this.#dirty && !document.hidden) this.#render(); }, 200);
  }

  #size() {
    const width = this.#root.clientWidth || 600;
    return { width, height: width < NARROW ? 260 : 340 };
  }

  get isLive() { return this.#saved === null; }

  add(reading) {
    const label = functionLabel(reading.func, reading.mode);
    this.#live.add(quantityOf(reading), label, reading.baseUnit, reading.timestamp, reading.baseValue, this.#liveGap).trim();
    this.#liveGap = false;
    if (this.isLive) this.#dirty = true;
  }

  markGap() { this.#liveGap = true; }

  clearLive() {
    this.#live = new DataSet();
    if (this.isLive) { this.#chosen = null; this.#render(true); }
  }

  async showSession(session, pages) {
    const data = new DataSet();
    for await (const page of pages) {
      for (const s of page) data.add(`${s.fn}|${s.m}|${s.u}`, functionLabel(s.fn, s.m), s.u, s.t, s.v, s.gap);
    }
    // Se muestra primero la magnitud con más muestras.
    const main = [...data.series.values()].sort((a, b) => b.x.length - a.x.length)[0];
    data.last = main?.key ?? null;
    data.start = session.startedAt / 1000;
    this.#saved = data;
    this.#chosen = null;
    this.#render(true);
  }

  showLive() {
    this.#saved = null;
    this.#chosen = null;
    this.#follow.checked = true;
    this.#render(true);
  }

  #resetZoom() {
    if (this.isLive) this.#follow.checked = true;
    else this.#window.value = '0';
    this.#render(true);
  }

  /** `refit`: vuelve a encuadrar; si no, conserva el zoom del usuario. */
  #render(refit = false) {
    this.#dirty = false;
    const data = this.#saved ?? this.#live;
    const key = data.series.has(this.#chosen) ? this.#chosen : data.last;
    this.#syncSelect(data, key);
    const s = data.series.get(key);
    this.#empty.hidden = Boolean(s);
    this.#root.hidden = !s;
    if (!s) { this.#plot?.destroy(); this.#plot = null; this.#plotKey = ''; return; }

    const elapsed = this.#axis.value === 'elapsed';
    const offset = elapsed ? data.start : 0;
    const values = [elapsed ? s.x.map((t) => t - offset) : s.x, s.y];

    const plotKey = `${key}/${elapsed}/${this.isLive}`;
    if (plotKey !== this.#plotKey) {
      this.#plot?.destroy();
      this.#plot = this.#create(s, elapsed, data.start, values);
      this.#plotKey = plotKey;
      refit = true;
    } else {
      this.#plot.setData(values, false);
    }

    const follow = this.isLive && this.#follow.checked;
    if (follow || refit) {
      const first = values[0][0];
      const last = values[0].at(-1);
      const span = this.isLive ? Number(this.#window.value) : 0;
      const min = span ? Math.max(first, last - span) : first;
      this.#plot.setScale('x', { min, max: Math.max(last, min + 1) });
    } else {
      this.#plot.redraw();
    }
  }

  #syncSelect(data, key) {
    const keys = [...data.series.keys()];
    if (keys.join() !== [...this.#select.options].map((o) => o.value).join()) {
      this.#select.replaceChildren(...[...data.series.values()].map((s) => new Option(`${s.label} (${s.unit || '—'})`, s.key)));
    }
    if (key) this.#select.value = key;
    this.#select.parentElement.hidden = keys.length < 2;
    this.#follow.parentElement.hidden = !this.isLive;
    this.#window.parentElement.hidden = !this.isLive;
  }

  #create(series, elapsed, start, data) {
    const css = getComputedStyle(document.documentElement);
    const color = (name) => css.getPropertyValue(name).trim();
    const axis = { stroke: color('--muted'), grid: { stroke: color('--grid'), width: 1 }, ticks: { stroke: color('--grid'), width: 1 }, font: '12px system-ui, sans-serif' };
    const unfollow = () => { this.#follow.checked = false; };

    const plot = new uPlot({
      ...this.#size(),
      legend: { show: false },
      scales: {
        x: { time: !elapsed },
        y: {
          range: (_, min, max) => {
            if (min === null) return [0, 1];
            const pad = Math.max((max - min) * 0.1, Math.max(Math.abs(min), Math.abs(max)) * 0.002) || 0.001;
            return [min - pad, max + pad];
          },
        },
      },
      axes: [
        elapsed
          ? { ...axis, incrs: TIME_STEPS, values: (_, splits, __, ___, incr) => splits.map((v) => formatElapsed(v, incr < 1 ? 1 : 0)) }
          : { ...axis, values: (_, splits, __, ___, incr) => splits.map((v) => {
            const text = localTimestamp(v * 1000);
            return incr >= 86400 ? text.slice(5, 10) : incr >= 60 ? text.slice(11, 16) : incr >= 1 ? text.slice(11, 19) : text.slice(11, 21);
          }) },
        { ...axis, size: 84, values: (_, splits, __, ___, incr) => axisLabels(splits, incr, series.unit) },
      ],
      series: [{}, { stroke: color('--series'), width: 2, points: { show: false }, spanGaps: false }],
      cursor: {
        y: false,
        points: { size: 9, width: 2, stroke: color('--panel'), fill: color('--series') },
        drag: { x: true, y: false },
        bind: {
          mousedown: (u, _, handler) => (e) => {
            if (e.shiftKey && e.button === 0) { unfollow(); startPan(u, e); return null; }
            return handler(e);
          },
          dblclick: () => () => { this.#resetZoom(); return null; },
        },
      },
      hooks: {
        setSelect: [(u) => { if (u.select.width > 0) unfollow(); }],
        setCursor: [(u) => this.#showTip(u, series, elapsed, start)],
        ready: [(u) => {
          u.over.append(this.#tip);
          u.over.addEventListener('wheel', (e) => { e.preventDefault(); unfollow(); zoom(u, e); }, { passive: false });
          touchGestures(u, unfollow);
        }],
      },
    }, data, this.#root);
    return plot;
  }

  #showTip(u, series, elapsed, start) {
    const { idx, left } = u.cursor;
    const tip = this.#tip;
    tip.hidden = idx == null || left < 0;
    if (tip.hidden) return;
    const x = u.data[0][idx];
    const y = u.data[1][idx];
    const absolute = elapsed ? x + start : x;
    const value = document.createElement('strong');
    value.textContent = y == null ? 'Sin valor (OL o corte)' : formatSI(y, series.unit, 5);
    const time = document.createElement('span');
    time.textContent = `${localTimestamp(absolute * 1000).slice(11, 21)} · ${formatElapsed(absolute - start, 1)}`;
    tip.replaceChildren(value, time);
    const flip = left > u.over.clientWidth - tip.offsetWidth - 20;
    tip.style.transform = `translate(${flip ? left - tip.offsetWidth - 12 : left + 12}px, 8px)`;
  }
}

function zoom(u, e) {
  const factor = e.deltaY < 0 ? 0.8 : 1.25;
  const at = u.posToVal(e.clientX - u.over.getBoundingClientRect().left, 'x');
  const { min, max } = u.scales.x;
  if ((max - min) * factor < MIN_SPAN) return;
  u.setScale('x', { min: at - (at - min) * factor, max: at + (max - at) * factor });
}

function startPan(u, down) {
  down.preventDefault();
  const { min, max } = u.scales.x;
  const perPixel = (max - min) / u.over.clientWidth;
  const move = (e) => {
    const shift = (down.clientX - e.clientX) * perPixel;
    u.setScale('x', { min: min + shift, max: max + shift });
  };
  const up = () => {
    document.removeEventListener('mousemove', move);
    document.removeEventListener('mouseup', up);
  };
  document.addEventListener('mousemove', move);
  document.addEventListener('mouseup', up);
}

/** Un dedo en horizontal mueve; dos dedos hacen zoom. El arrastre vertical desplaza la página. */
function touchGestures(u, onGesture) {
  const fingers = new Map();
  let from = null;

  // Cada vez que cambia la cantidad de dedos se vuelve a tomar la referencia.
  const anchor = () => {
    from = { min: u.scales.x.min, max: u.scales.x.max, xs: [...fingers.values()], moved: false };
  };
  const release = (e) => { if (fingers.delete(e.pointerId)) anchor(); };

  u.over.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || fingers.size === 2) return;
    fingers.set(e.pointerId, e.clientX);
    anchor();
  });
  u.over.addEventListener('pointermove', (e) => {
    if (!fingers.has(e.pointerId)) return;
    fingers.set(e.pointerId, e.clientX);
    const xs = [...fingers.values()];
    const box = u.over.getBoundingClientRect();
    const span = from.max - from.min;

    if (xs.length === 1) {
      const dx = xs[0] - from.xs[0];
      if (!from.moved && Math.abs(dx) < 8) return; // todavía puede ser un toque
      from.moved = true;
      onGesture();
      const shift = (dx / box.width) * span;
      u.setScale('x', { min: from.min - shift, max: from.max - shift });
      return;
    }
    const distance = ([a, b]) => Math.max(20, Math.abs(a - b));
    const center = ([a, b]) => ((a + b) / 2 - box.left) / box.width;
    const newSpan = Math.max(MIN_SPAN, (span * distance(from.xs)) / distance(xs));
    const pinned = from.min + center(from.xs) * span; // el instante entre los dedos queda fijo
    const min = pinned - center(xs) * newSpan;
    onGesture();
    u.setScale('x', { min, max: min + newSpan });
  });
  u.over.addEventListener('pointerup', release);
  u.over.addEventListener('pointercancel', release);
}
