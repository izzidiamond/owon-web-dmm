import { localTimestamp } from './format.js';

const COLUMNS = [
  'timestamp', 'timestamp_ms', 'elapsed_s', 'function', 'mode', 'value', 'unit',
  'display_value', 'display_unit', 'overload', 'hold', 'rel', 'auto', 'min', 'max', 'low_bat',
  'gap_before', 'model', 'session_start', 'time_estimated',
];

/** Muestra compacta que se guarda en IndexedDB. */
export function toSample(reading, gap = false) {
  return {
    t: reading.timestamp,
    v: reading.baseValue,
    u: reading.baseUnit,
    dv: reading.displayValue,
    du: reading.prefix + reading.unit,
    fn: reading.func,
    m: reading.mode,
    ol: reading.overload,
    fl: Object.keys(reading.flags).filter((k) => reading.flags[k]),
    gap,
    est: Boolean(reading.timeEstimated),
  };
}

/**
 * Generador de CSV en bloques de texto. `variant`:
 *  - 'standard': coma y punto decimal, fecha ISO 8601 en UTC (pandas, scripts)
 *  - 'excel-es': punto y coma y coma decimal, fecha local, con BOM
 */
export function csvWriter(session, variant = 'standard') {
  const es = variant === 'excel-es';
  const sep = es ? ';' : ',';
  const num = (n) => (n === null ? '' : es ? String(n).replace('.', ',') : String(n));
  const time = (ms) => (es ? localTimestamp(ms, ',') : new Date(ms).toISOString());
  const bit = (b) => (b ? '1' : '0');
  const quote = (s) => (s.includes(sep) || /["\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s);

  const row = (s) => [
    time(s.t), String(s.t), num((s.t - session.startedAt) / 1000), s.fn, s.m, num(s.v), s.u,
    es ? s.dv.replace('.', ',') : s.dv, s.du, bit(s.ol),
    ...['hold', 'rel', 'auto', 'min', 'max', 'lowBat'].map((f) => bit(s.fl.includes(f))),
    bit(s.gap), session.model ?? '', time(session.startedAt), bit(s.est),
  ].map(quote).join(sep) + '\r\n';

  return {
    header: () => (es ? '\uFEFF' : '') + COLUMNS.join(sep) + '\r\n',
    rows: (samples) => samples.map(row).join(''),
  };
}

export async function sessionToCsv(session, pages, variant) {
  const writer = csvWriter(session, variant);
  const parts = [writer.header()];
  for await (const page of pages) parts.push(writer.rows(page));
  return new Blob(parts, { type: 'text/csv;charset=utf-8' });
}

export async function sessionToJson(session, pages) {
  const meta = {
    name: session.name,
    model: session.model,
    protocol: session.protocol,
    source: session.source,
    startedAt: new Date(session.startedAt).toISOString(),
    endedAt: session.endedAt ? new Date(session.endedAt).toISOString() : null,
    intervalSeconds: session.interval,
    units: session.units,
  };
  const parts = [`{"session":${JSON.stringify(meta)},"samples":[`];
  let first = true;
  for await (const page of pages) {
    const rows = page.map((s) => JSON.stringify({
      timestamp: s.t, value: s.v, unit: s.u, displayValue: s.dv, displayUnit: s.du,
      function: s.fn, mode: s.m, overload: s.ol, flags: s.fl, gapBefore: s.gap, timeEstimated: Boolean(s.est),
    }));
    if (rows.length) {
      parts.push((first ? '\n' : ',\n') + rows.join(',\n'));
      first = false;
    }
  }
  parts.push('\n]}\n');
  return new Blob(parts, { type: 'application/json' });
}

export function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

export const fileName = (name, ext) =>
  `${name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '') || 'sesion'}.${ext}`;
