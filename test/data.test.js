import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decode } from '../js/protocol/detect.js';
import { axisLabels, formatElapsed, formatSI, fromHex } from '../js/format.js';
import { Stats } from '../js/stats.js';
import { csvWriter, fileName, sessionToJson, toSample } from '../js/export.js';

const reading = (hex, timestamp) => decode(fromHex(hex), { timestamp })[0];

test('estadísticas: unifican escalas, ignoran OL y se reinician por magnitud', () => {
  const s = new Stats();
  s.add(reading('19 f0 04 00 10 27')); // 1000.0 mV
  s.add(reading('22 f0 04 00 2c 01')); // 3.00 V
  assert.deepEqual([s.min, s.max, s.mean, s.count], [1, 3, 2, 2]);
  s.add(reading('27 f0 04 00 ff 7f')); // OL en V
  assert.equal(s.count, 2);
  s.add(reading('22 f1 04 00 17 07')); // Ω
  assert.deepEqual([s.count, s.unit], [1, 'Ω']);
});

test('formato', () => {
  assert.equal(formatSI(0.3623, 'V'), '362.3 mV');
  assert.equal(formatSI(-12340, 'Ω'), '-12.34 kΩ');
  assert.equal(formatSI(0, 'V'), '0.000 V');
  assert.equal(formatSI(0.5, '°C'), '0.500 °C');
  assert.equal(formatSI(null, 'V'), '—');
  assert.deepEqual(axisLabels([0, 0.25, 0.5], 0.25, 'V'), ['0 mV', '250 mV', '500 mV']);
  assert.equal(formatElapsed(59.96, 1), '1:00.0');
  assert.equal(formatElapsed(3725), '1:02:05');
});

test('CSV en sus dos variantes', () => {
  const session = { startedAt: 1735500000000, model: 'B35T' };
  const samples = [
    toSample(reading('2b 33 36 32 33 20 34 31 00 40 80 24 0d 0a', 1735500000600)),
    toSample(reading('2b 3f 30 3a 3f 20 34 21 00 10 20 3d 0d 0a', 1735500001200), true),
  ];
  const std = csvWriter(session);
  const lines = (std.header() + std.rows(samples)).trimEnd().split('\r\n').map((l) => l.split(','));
  assert.ok(lines.every((l) => l.length === lines[0].length));
  const col = (row, name) => lines[row][lines[0].indexOf(name)];
  assert.equal(col(1, 'timestamp'), '2024-12-29T19:20:00.600Z');
  assert.equal(col(1, 'elapsed_s'), '0.6');
  assert.equal(col(1, 'value'), '0.3623');
  assert.equal(col(2, 'value'), '');
  assert.equal(col(2, 'overload'), '1');
  assert.equal(col(2, 'gap_before'), '1');
  assert.equal(col(1, 'time_estimated'), '0');
  assert.match(std.rows([{ ...samples[0], est: true }]), /,1\r\n$/);
  const es = csvWriter(session, 'excel-es');
  assert.ok(es.header().startsWith('\uFEFFtimestamp;'));
  assert.match(es.rows(samples), /;0,3623;V;362,3;mV;/);
});

test('JSON válido, también sin muestras', async () => {
  const session = { name: 'a', startedAt: 0, units: ['V'] };
  const pages = async function* (p) { yield* p; };
  assert.deepEqual(JSON.parse(await (await sessionToJson(session, pages([]))).text()).samples, []);
  const s = toSample(reading('22 f0 04 00 2c 01', 9));
  assert.equal(JSON.parse(await (await sessionToJson(session, pages([[s], [s]]))).text()).samples.length, 2);
});

test('nombres de archivo', () => {
  assert.equal(fileName('Sesión 29/12 ñ', 'csv'), 'Sesion_29_12_n.csv');
  assert.equal(fileName('///', 'csv'), 'sesion.csv');
});

test('el service worker precachea todos los archivos de la app', () => {
  const root = new URL('../', import.meta.url);
  const sw = readFileSync(new URL('sw.js', root), 'utf8');
  for (const dir of ['js', 'css', 'vendor', 'icons']) {
    for (const e of readdirSync(join(fileURLToPath(root), dir), { recursive: true, withFileTypes: true })) {
      if (!e.isFile() || e.name === 'LICENSE') continue;
      const path = relative(fileURLToPath(root), join(e.parentPath, e.name));
      assert.ok(sw.includes(`'./${path}'`), `falta ${path} en sw.js`);
    }
  }
});
