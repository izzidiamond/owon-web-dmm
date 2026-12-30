// Persistencia en IndexedDB: 'sessions' y 'samples' (clave [sessionId, seq]).
const NAME = 'web-dmm-logger';
const PAGE = 5000;

let opening = null;

function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('sessions', { keyPath: 'id', autoIncrement: true });
      request.result.createObjectStore('samples', { keyPath: ['sessionId', 'seq'] });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return opening;
}

/** Ejecuta `work(tx)` y resuelve con el resultado de su request cuando la transacción se confirma. */
async function run(stores, mode, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    const request = work(tx);
    tx.oncomplete = () => resolve(request?.result);
    tx.onabort = () => reject(tx.error ?? new Error('Transacción cancelada'));
  });
}

const rangeOf = (id, from = 0) => IDBKeyRange.bound([id, from], [id, Infinity]);

export const addSession = (session) => run(['sessions'], 'readwrite', (tx) => tx.objectStore('sessions').add(session));
export const putSession = (session) => run(['sessions'], 'readwrite', (tx) => tx.objectStore('sessions').put(session));
export const getSession = (id) => run(['sessions'], 'readonly', (tx) => tx.objectStore('sessions').get(id));
export const countSamples = (id) => run(['samples'], 'readonly', (tx) => tx.objectStore('samples').count(rangeOf(id)));

export async function listSessions() {
  const sessions = await run(['sessions'], 'readonly', (tx) => tx.objectStore('sessions').getAll());
  return sessions.sort((a, b) => b.startedAt - a.startedAt);
}

export const addSamples = (samples) => run(['samples'], 'readwrite', (tx) => {
  const store = tx.objectStore('samples');
  for (const sample of samples) store.add(sample);
});

export const deleteSession = (id) => run(['sessions', 'samples'], 'readwrite', (tx) => {
  tx.objectStore('sessions').delete(id);
  tx.objectStore('samples').delete(rangeOf(id));
});

/** Recorre las muestras por páginas, sin cargar la sesión entera en memoria. */
export async function* samplePages(id) {
  let from = 0;
  for (;;) {
    const page = await run(['samples'], 'readonly', (tx) => tx.objectStore('samples').getAll(rangeOf(id, from), PAGE));
    if (page.length) yield page;
    if (page.length < PAGE) return;
    from = page.at(-1).seq + 1;
  }
}
