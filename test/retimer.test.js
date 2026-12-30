import test from 'node:test';
import assert from 'node:assert/strict';
import { Retimer } from '../js/retimer.js';

const run = (arrivals) => {
  const out = [];
  const retimer = new Retimer((r) => out.push(r));
  arrivals.forEach((timestamp, id) => retimer.add({ id, timestamp }));
  retimer.flush();
  return out;
};

// Llegadas reales (ms) de un B35T con la notebook muy cargada, 29/12/2026.
const REAL = [
  24602, 25234, 25773, 26314, 26854, 27484, 28025, 29001, 29194, 29735, 30734, 30860, 31444, 32063, 32524, 33153,
  35460, 35463, 35463, 35463, 35947, 39045, 39046, 39046, 39047, 39047, 39364, 39910,
  44518, 44533, 44534, 44534, 44535, 44535, 44535, 44535, 45035, 45575, 46267, 46657, 47241,
];

test('ráfagas reales: quedan repartidas, en orden y marcadas', () => {
  const out = run(REAL);
  assert.deepEqual(out.map((r) => r.id), REAL.map((_, i) => i));
  const gaps = out.slice(1).map((r, i) => r.timestamp - out[i].timestamp);
  assert.ok(Math.min(...gaps) >= 150, `mínimo ${Math.min(...gaps)}`);
  assert.ok(Math.max(...gaps) <= 1000, `máximo ${Math.max(...gaps)}`);
  out.forEach((r, i) => {
    assert.ok(r.timestamp <= REAL[i], 'una medición no puede ser posterior a su llegada');
    assert.equal(Boolean(r.timeEstimated), r.timestamp !== REAL[i]);
  });
  assert.equal(out.filter((r) => r.timeEstimated && r.id >= 28).length, 7);
});

test('ritmo normal y silencios reales no se tocan', () => {
  const arrivals = [0, 570, 1150, 1700, 2290, 2860, 3400, 13400, 13970, 14540];
  const out = run(arrivals);
  assert.deepEqual(out.map((r) => r.timestamp), arrivals);
  assert.ok(out.every((r) => !r.timeEstimated));
});

test('tras un silencio largo, la ráfaga no se estira para llenarlo', () => {
  const out = run([0, 500, 1000, 1500, 2000, 2500, 60000, 60001, 60002]);
  assert.deepEqual(out.slice(-3).map((r) => r.timestamp), [59002, 59502, 60002]);
});

test('sin ritmo conocido no corrige', () => {
  assert.ok(run([0, 500, 3000, 3001, 3002]).every((r) => !r.timeEstimated));
});

test('reset entrega lo pendiente y olvida el ritmo', () => {
  const out = [];
  const retimer = new Retimer((r) => out.push(r));
  for (const timestamp of [0, 500, 1000, 1500, 2000, 2500, 5000]) retimer.add({ timestamp });
  assert.equal(out.length, 6);
  retimer.reset();
  assert.equal(out.length, 7);
  retimer.add({ timestamp: 90000 });
  assert.equal(out.length, 8);
});

test('una trama tardía solitaria se entrega sola a los pocos ms', async () => {
  const out = [];
  const retimer = new Retimer((r) => out.push(r));
  for (const timestamp of [0, 100, 200, 300, 400, 500, 900]) retimer.add({ timestamp });
  assert.equal(out.length, 6);
  await new Promise((r) => setTimeout(r, 150));
  assert.deepEqual(out.at(-1), { timestamp: 900 });
});
