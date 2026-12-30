import { BleMeter, isSupported } from './ble.js';
import { DemoMeter } from './demo.js';
import { formatElapsed, functionLabel } from './format.js';
import { KEYS, readLength, readRecords, setDate, startRecording } from './protocol/commands.js';
import { decode } from './protocol/detect.js';
import { OfflineDump } from './protocol/offline.js';
import { importMemory, Recorder } from './recorder.js';
import { Retimer } from './retimer.js';
import { Stats } from './stats.js';
import { Chart } from './ui/chart.js';
import { FrameConsole } from './ui/console.js';
import { Display, renderStats } from './ui/display.js';
import { SessionList } from './ui/sessions.js';
import { keepScreenOn } from './wakelock.js';

const $ = (id) => document.getElementById(id);
const demo = new URLSearchParams(location.search).get('demo');

const meter = demo === null ? new BleMeter() : new DemoMeter(demo === '6' ? '6' : '14');
const display = new Display($('display'));
const frames = new FrameConsole($('console'));
const chart = new Chart($('chart'));
const stats = new Stats();
const recorder = new Recorder();
// Gráfico y grabación reciben las lecturas con la hora ya corregida.
const retimer = new Retimer((reading) => {
  chart.add(reading);
  recorder.add(reading);
});
const sessions = new SessionList($('sessions'), {
  onOpen: async (session, pages) => {
    await chart.showSession(session, pages);
    $('chart-title').textContent = session.name;
    $('chart-live').hidden = false;
    $('chart').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  },
  onError: showError,
});

let lastFormat = null;
let dump = null; // descarga de memoria en curso: {parser, touch}

// --- Avisos ---------------------------------------------------------------

function notify(message, kind = 'info') {
  $('notice-text').textContent = message;
  $('notice').className = kind;
  $('notice').hidden = false;
}

function showError(error) {
  console.error(error);
  notify(error?.message || String(error), 'error');
}

const guard = (action) => async (...args) => {
  try { await action(...args); } catch (error) { showError(error); }
};

$('notice-close').addEventListener('click', () => { $('notice').hidden = true; });

// --- Conexión -------------------------------------------------------------

const STATE_LABELS = { disconnected: 'Desconectado', connecting: 'Conectando', connected: 'Conectado' };

function renderState(message = '') {
  const { state } = meter;
  $('status').dataset.state = state;
  $('status-label').textContent = STATE_LABELS[state];
  $('status-detail').textContent = message;
  $('connect').hidden = state !== 'disconnected';
  $('connect-any').hidden = state !== 'disconnected' || demo !== null;
  $('reconnect').hidden = state !== 'disconnected' || !meter.canReconnect;
  $('disconnect').hidden = state === 'disconnected';
  display.setConnected(state === 'connected');
  renderControls();
}

function renderControls() {
  const connected = meter.state === 'connected';
  for (const b of document.querySelectorAll('[data-key]')) b.disabled = !connected || !meter.canWriteKeys || Boolean(dump);
  const hasMemory = connected && lastFormat === '6' && meter.info?.memory !== 'unsupported';
  $('memory').hidden = !hasMemory;
  for (const b of $('memory').querySelectorAll('button')) b.disabled = Boolean(dump);
}

meter.addEventListener('state', ({ detail }) => {
  if (detail.state !== 'connected') {
    retimer.reset();
    recorder.markGap();
    chart.markGap();
    frames.breakTiming();
    dump?.fail(new Error('Se cortó la conexión durante la descarga'));
  }
  renderState(detail.message);
});

meter.addEventListener('info', ({ detail: { info } }) => {
  if (info?.firmware) $('status-detail').textContent += ` · ${info.model} · firmware ${info.firmware}`;
  if (info?.memory === 'recording') notify('El equipo está grabando en su memoria interna.');
  renderControls();
});

const connect = (options) => guard(async () => {
  $('notice').hidden = true;
  try {
    await meter.connect(options);
  } catch (error) {
    if (error.name === 'NotFoundError') { // selector cerrado sin elegir
      notify('No se eligió ningún equipo. Verificá que el ícono de Bluetooth esté encendido en el multímetro (mantené △/ᛒ 2 segundos).');
      return;
    }
    throw error;
  }
});
$('connect').addEventListener('click', connect({}));
$('connect-any').addEventListener('click', connect({ any: true }));
$('reconnect').addEventListener('click', guard(() => meter.reconnect()));
$('disconnect').addEventListener('click', () => meter.disconnect());

// --- Tramas ---------------------------------------------------------------

const protocol = $('protocol');
try { protocol.value = localStorage.getItem('protocol') ?? 'auto'; } catch { /* almacenamiento bloqueado */ }
if (!protocol.value) protocol.value = 'auto';
protocol.addEventListener('change', () => {
  try { localStorage.setItem('protocol', protocol.value); } catch { /* idem */ }
});

meter.addEventListener('data', ({ detail }) => {
  if (dump) {
    frames.add(detail, { result: 'memoria interna', info: meter.info });
    dump.push(detail.bytes);
    return;
  }
  let readings;
  try {
    readings = decode(detail.bytes, { protocol: protocol.value, timestamp: detail.timestamp, model: meter.info?.model });
  } catch (error) {
    frames.add(detail, { error: error.message, info: meter.info });
    return;
  }
  const text = readings.map((r) => `${r.displayValue} ${r.prefix}${r.unit} · ${functionLabel(r.func, r.mode)}`).join(' | ');
  frames.add(detail, { result: text, info: meter.info });

  for (const reading of readings) {
    stats.add(reading);
    retimer.add(reading);
  }
  const last = readings.at(-1);
  display.show(last);
  renderStats($('stats'), stats);
  if (last.protocol !== lastFormat) {
    lastFormat = last.protocol;
    renderControls();
  }
});

$('stats-reset').addEventListener('click', () => { stats.reset(); renderStats($('stats'), stats); });

for (const button of document.querySelectorAll('[data-key]')) {
  button.addEventListener('click', guard(() => meter.sendKey(KEYS[button.dataset.key])));
}

// --- Grabación ------------------------------------------------------------

function renderRecorder() {
  const { state } = recorder;
  $('rec-start').hidden = state !== 'idle';
  $('rec-pause').hidden = state === 'idle';
  $('rec-pause').textContent = state === 'paused' ? 'Reanudar' : 'Pausar';
  $('rec-stop').hidden = state === 'idle';
  $('rec-clear').disabled = state !== 'idle';
  $('rec-interval').disabled = state !== 'idle';
  $('rec-state').dataset.state = state;
  renderRecorderTime();
}

function renderRecorderTime() {
  const { state, session, count } = recorder;
  $('rec-state').textContent = state === 'idle' || !session ? 'Sin grabar'
    : `${state === 'paused' ? 'En pausa' : 'Grabando'} · ${formatElapsed((Date.now() - session.startedAt) / 1000)} · ${count} muestras`;
}
setInterval(renderRecorderTime, 1000);

recorder.addEventListener('change', () => {
  renderRecorder();
  keepScreenOn(recorder.state !== 'idle');
});
recorder.addEventListener('error', ({ detail }) => {
  showError(new Error(`No se pudo guardar una muestra: ${detail.error?.message ?? detail.error}`));
});

$('rec-start').addEventListener('click', guard(async () => {
  const interval = Number($('rec-interval').value);
  if (!(interval >= 0)) throw new Error('El intervalo tiene que ser 0 o un número de segundos');
  retimer.flush();
  await recorder.start({ interval, source: meter.source });
  await sessions.refresh();
}));
$('rec-pause').addEventListener('click', () => {
  retimer.flush();
  if (recorder.state === 'paused') recorder.resume();
  else recorder.pause();
});
$('rec-stop').addEventListener('click', guard(async () => {
  retimer.flush();
  const session = await recorder.stop();
  await sessions.refresh();
  if (session) notify(`Sesión guardada: ${session.name}`);
}));
$('rec-clear').addEventListener('click', () => {
  retimer.flush();
  chart.clearLive();
  stats.reset();
  renderStats($('stats'), stats);
});

$('chart-live').addEventListener('click', () => {
  chart.showLive();
  $('chart-title').textContent = 'En vivo';
  $('chart-live').hidden = true;
});

// --- Memoria interna (experimental) ---------------------------------------

const DUMP_TIMEOUT = 5000;

/** Espera el volcado completo; falla si pasan 5 s sin recibir datos. */
function receiveDump() {
  const parser = new OfflineDump();
  let timer;
  const result = new Promise((resolve, reject) => {
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => reject(new Error('El equipo dejó de enviar datos de su memoria')), DUMP_TIMEOUT);
    };
    dump = {
      fail: reject,
      push(bytes) {
        const before = parser.bytes;
        const done = parser.push(bytes);
        $('mem-status').textContent = `Descargando… ${parser.bytes} bytes`;
        if (done) resolve(parser);
        else if (parser.bytes !== before) arm(); // las lecturas en vivo previas no cuentan
      },
    };
    arm();
  });
  return result.finally(() => { clearTimeout(timer); dump = null; $('mem-status').textContent = ''; renderControls(); });
}

$('mem-read').addEventListener('click', guard(async () => {
  const dated = meter.info?.datedMemory ?? true;
  await meter.sendCommand(readLength());
  await new Promise((r) => setTimeout(r, 500));
  const reply = await meter.readReply();
  const length = reply.length >= 2 ? reply[0] | (reply[1] << 8) : 0;
  if (!length) throw new Error('El equipo no tiene mediciones guardadas en su memoria');

  const receiving = receiveDump();
  renderControls();
  meter.sendCommand(readRecords(dated)).catch((error) => dump?.fail(error));
  const model = meter.info?.model ?? 'B35T+';
  const data = (await receiving).parse({ dated, model });
  if (!data.readings.length) throw new Error('La memoria no contiene lecturas');
  const session = await importMemory(data, { model, source: meter.source });
  await sessions.refresh();
  notify(`Se importaron ${data.readings.length} lecturas: ${session.name}`);
}));

$('mem-start').addEventListener('click', guard(async () => {
  const command = startRecording(Number($('mem-interval').value), Number($('mem-count').value));
  if (!confirm('El multímetro va a grabar por su cuenta y se va a desconectar.\n\nEsto BORRA la grabación anterior de su memoria. ¿Continuar?')) return;
  await meter.sendCommand(setDate());
  await meter.sendCommand(command);
  setTimeout(() => meter.disconnect('El equipo está grabando en su memoria'), 1000);
}));

// --- Arranque -------------------------------------------------------------

// En el teléfono la consola arranca cerrada: ocupa mucho y se usa poco.
if (matchMedia('(max-width: 600px)').matches) $('console').open = false;

if (demo !== null) {
  $('demo').hidden = false;
} else if (!isSupported()) {
  $('unsupported').hidden = false;
  const reason = !isSecureContext ? 'insecure' : /iPhone|iPad/.test(navigator.userAgent) ? 'ios' : 'flag';
  for (const el of $('unsupported').querySelectorAll('[data-reason]')) el.hidden = el.dataset.reason !== reason;
  $('connect').disabled = $('connect-any').disabled = true;
}
renderState();
renderRecorder();
renderStats($('stats'), stats);
sessions.refresh().catch(showError);

window.addEventListener('beforeunload', (e) => { if (recorder.state !== 'idle') e.preventDefault(); });

navigator.serviceWorker?.register('./sw.js').catch((error) => console.warn('Sin modo offline:', error));
