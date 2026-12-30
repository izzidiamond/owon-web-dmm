// Escrituras hacia el multímetro.

/** Teclas para FFF3: [código, pulsación]; 1 = corta, 0 = larga. */
export const KEYS = {
  select: [0x01, 0x01],
  range: [0x02, 0x01],
  auto: [0x02, 0x00],
  hold: [0x03, 0x01],
  light: [0x03, 0x00],
  rel: [0x04, 0x01], // la pulsación larga (04 00) apaga el Bluetooth: no se ofrece
  hz: [0x05, 0x01],
  minmax: [0x06, 0x01],
  minmaxOff: [0x06, 0x00],
};

const COMMAND_LENGTH = 16;

/** Comandos ASCII de 16 bytes para FFF1. */
export function command(text) {
  const out = new Uint8Array(COMMAND_LENGTH);
  out.set(new TextEncoder().encode(text));
  return out;
}

export const readLength = () => command('*READlen?');
export const readRecords = (dated = true) => command(dated ? '*READ1?' : '*READ?');

export function setDate(d = new Date()) {
  const out = command('*DATe');
  const y = d.getFullYear();
  out.set([Math.floor(y / 100), y % 100, d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()], 5);
  return out;
}

export const MAX_RECORDS = 10000;

export function startRecording(intervalSeconds, count) {
  if (!Number.isInteger(intervalSeconds) || intervalSeconds < 1 || intervalSeconds > 0xffffffff) {
    throw new RangeError('El intervalo debe ser un entero de al menos 1 segundo');
  }
  if (!Number.isInteger(count) || count < 1 || count > MAX_RECORDS) {
    throw new RangeError(`La cantidad debe estar entre 1 y ${MAX_RECORDS}`);
  }
  const out = command('*RECOrd,');
  const view = new DataView(out.buffer);
  view.setUint32(8, intervalSeconds, true);
  view.setUint32(12, count, true);
  return out;
}

const MODELS = { 18: 'OW18B', 20: 'OW18E', 21: 'CM2100B', 33: 'B33T+', 35: 'B35T+', 41: 'B41T+' };

/** Interpreta la lectura de FFF2; null si no se parece a la de un equipo conocido. */
export function parseDeviceInfo(b) {
  if (!b?.length || !MODELS[b[0]]) return null;
  const hasFirmware = b.length >= 5;
  return {
    code: b[0],
    model: MODELS[b[0]],
    firmware: hasFirmware ? `${b[2]}.${b[3]}.${b[4]}` : null,
    // Desde el firmware 0.1.2 la memoria incluye fecha e intervalo.
    datedMemory: hasFirmware ? b[2] * 100 + b[3] * 10 + b[4] >= 12 : true,
    memory: { 0: 'available', 1: 'recording', 255: 'unsupported' }[b[5]] ?? 'unknown',
  };
}
