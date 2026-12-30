import test from 'node:test';
import assert from 'node:assert/strict';
import { decode, detect } from '../js/protocol/detect.js';
import { fromHex, toHex } from '../js/format.js';
import { KEYS, parseDeviceInfo, readRecords, setDate, startRecording } from '../js/protocol/commands.js';
import { OfflineDump } from '../js/protocol/offline.js';

const one = (hex, options) => decode(fromHex(hex), options)[0];

test('14 bytes: ejemplo publicado, 362.3 mV DC AUTO', () => {
  const r = one('2b 33 36 32 33 20 34 31 00 40 80 24 0d 0a', { timestamp: 5 });
  assert.equal(r.displayValue, '362.3');
  assert.equal(r.value, 362.3);
  assert.equal(r.prefix + r.unit, 'mV');
  assert.equal(r.baseValue, 0.3623);
  assert.equal(r.mode, 'DC');
  assert.equal(r.modelDetected, 'B35T');
  assert.equal(r.bargraph, 36);
  assert.equal(r.timestamp, 5);
  assert.deepEqual(r.flags, { hold: false, rel: false, auto: true, min: false, max: false, lowBat: false });
});

test('14 bytes: posiciones del punto decimal', () => {
  for (const [code, text] of [['30', '-1234'], ['31', '-1.234'], ['32', '-12.34'], ['34', '-123.4']]) {
    assert.equal(one(`2d 31 32 33 34 20 ${code} 10 00 00 80 00 0d 0a`).displayValue, text);
  }
  assert.throws(() => one('2b 31 32 33 34 20 33 10 00 00 80 00 0d 0a'), /decimal/);
});

test('14 bytes: sobrecarga en MΩ', () => {
  const r = one('2b 3f 30 3a 3f 20 34 21 00 10 20 3d 0d 0a');
  assert.equal(r.displayValue, 'OL');
  assert.equal(r.value, null);
  assert.equal(r.baseValue, null);
  assert.equal(r.prefix + r.unit, 'MΩ');
  assert.equal(r.bargraph, 60);
});

test('14 bytes: flags, funciones y prefijos', () => {
  const f = one('2b 30 30 30 31 20 30 0e 34 00 80 00 0d 0a');
  assert.deepEqual(f.flags, { hold: true, rel: true, auto: false, min: true, max: true, lowBat: true });
  assert.equal(f.mode, 'AC');
  const kind = (hex) => { const r = one(`2b 30 30 30 31 20 30 00 ${hex} 00 0d 0a`); return [r.func, r.prefix + r.unit]; };
  assert.deepEqual(kind('00 04 80'), ['diode', 'V']);
  assert.deepEqual(kind('00 08 20'), ['continuity', 'Ω']);
  assert.deepEqual(kind('00 02 00'), ['duty', '%']);
  assert.deepEqual(kind('00 80 40'), ['current', 'µA']);
  assert.deepEqual(kind('02 00 04'), ['capacitance', 'nF']);
  assert.deepEqual(kind('00 20 08'), ['frequency', 'kHz']);
  assert.deepEqual(kind('00 00 02'), ['temperature', '°C']);
});

test('6 bytes: tramas reales publicadas', () => {
  const r = one('22 F1 04 00 17 07');
  assert.equal(`${r.displayValue} ${r.prefix}${r.unit}`, '18.15 Ω');
  assert.equal(r.flags.auto, true);
  const ol = one('37 F1 04 00 FF 7F');
  assert.equal(`${ol.displayValue} ${ol.prefix}${ol.unit}`, 'OL MΩ');
  assert.equal(ol.baseValue, null);
});

test('6 bytes: signo y magnitud, no complemento a dos', () => {
  const r = one('1b f0 01 00 0a 80'); // DC mV, 3 decimales, -10 cuentas
  assert.equal(r.displayValue, '-0.010');
  assert.equal(r.baseValue, -0.00001);
  assert.equal(r.flags.hold, true);
});

test('detección y modo forzado', () => {
  assert.equal(detect(new Uint8Array(6)), '6');
  assert.equal(detect(new Uint8Array(14)), null);
  assert.equal(detect(new Uint8Array(0)), null);
  assert.equal(decode(fromHex('22 F1 04 00 17 07 22 F1 04 00 18 07')).length, 2);
  assert.throws(() => decode(new Uint8Array(15)), /no reconocido/);
  assert.throws(() => decode(fromHex('22 F1 04 00 17 07'), { protocol: '14' }));
  assert.throws(() => decode(fromHex('2b 33 36 32 33 20 34 31 00 40 80 24 0d 0a'), { protocol: '6' }));
});

test('comandos', () => {
  assert.deepEqual(KEYS.hold, [3, 1]);
  assert.ok(!Object.values(KEYS).some(([k, p]) => k === 4 && p === 0), 'no debe apagar el Bluetooth');
  assert.equal(toHex(readRecords()), '2a 52 45 41 44 31 3f 00 00 00 00 00 00 00 00 00');
  assert.equal(toHex(setDate(new Date(2018, 3, 14, 17, 7, 27))), '2a 44 41 54 65 14 12 04 0e 11 07 1b 00 00 00 00');
  assert.equal(toHex(startRecording(2, 10000)), '2a 52 45 43 4f 72 64 2c 02 00 00 00 10 27 00 00');
  assert.throws(() => startRecording(0, 1), RangeError);
  assert.throws(() => startRecording(1, 10001), RangeError);
});

test('información del equipo', () => {
  assert.equal(parseDeviceInfo(fromHex('00 01')), null);
  assert.deepEqual(parseDeviceInfo(fromHex('23 64 00 01 02 01')),
    { code: 35, model: 'B35T+', firmware: '0.1.2', datedMemory: true, memory: 'recording' });
});

test('memoria interna: volcado partido en notificaciones de 20 bytes', () => {
  const mark = 'ff '.repeat(20);
  const hex = `22 f1 04 00 17 07 ${mark} 14 12 04 0e 0e 17 18 00 02 00 00 00 0a 00 00 00 19 f0 09 0e 0a 8e 22 f0 d2 04 ${mark}`;
  const bytes = fromHex(hex);
  const dump = new OfflineDump();
  for (let i = 0; i < bytes.length; i += 20) dump.push(bytes.subarray(i, i + 20));
  assert.ok(dump.done);
  const { startedAt, interval, readings } = dump.parse();
  assert.equal(startedAt, new Date(2018, 3, 14, 14, 23, 24).getTime());
  assert.equal(interval, 2);
  assert.deepEqual(readings.map((r) => `${r.displayValue} ${r.prefix}${r.unit}`), ['359.3 mV', '-359.4 mV', '12.34 V']);
  assert.equal(readings[2].timestamp - startedAt, 4000);
});

test('memoria interna: incompleta', () => {
  const dump = new OfflineDump();
  dump.push(new Uint8Array(20).fill(0xff));
  assert.equal(dump.done, false);
  assert.throws(() => dump.parse(), /incompleto/);
});
