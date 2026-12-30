// Gestor de sesiones guardadas.
import * as db from '../db.js';
import { download, fileName, sessionToCsv, sessionToJson } from '../export.js';
import { formatElapsed, localTimestamp } from '../format.js';
import { listSessions } from '../recorder.js';

const STATUS = { saved: 'Guardada', interrupted: 'Interrumpida', recording: 'Grabando' };

export class SessionList {
  #body; #empty; #onOpen; #onError;
  #run = 0;

  constructor(root, { onOpen, onError }) {
    this.#body = root.querySelector('tbody');
    this.#empty = root.querySelector('[data-empty]');
    this.#onOpen = onOpen;
    this.#onError = onError;
  }

  async refresh() {
    const run = ++this.#run;
    const sessions = await listSessions();
    if (run !== this.#run) return; // hay otra actualización más nueva en curso
    this.#empty.hidden = sessions.length > 0;
    this.#body.replaceChildren(...sessions.map((s) => this.#row(s)));
  }

  #row(session) {
    const row = document.createElement('tr');
    const cell = (label, text) => {
      const td = row.insertCell();
      td.dataset.label = label; // en pantallas angostas la fila se muestra como ficha
      td.textContent = text;
    };
    cell('Nombre', session.name);
    cell('Inicio', localTimestamp(session.startedAt).slice(0, 16));
    cell('Duración', session.endedAt ? formatElapsed((session.endedAt - session.startedAt) / 1000) : '—');
    cell('Muestras', session.status === 'recording' ? 'en curso' : session.samples.toLocaleString('es-AR'));
    cell('Unidades', session.units.join(', ') || '—');
    cell('Modelo', session.model ?? '—');
    cell('Estado', STATUS[session.status]);

    const actions = row.insertCell();
    actions.className = 'actions';
    const button = (label, action, className = '') => {
      const b = document.createElement('button');
      b.textContent = label;
      b.className = `small ${className}`;
      b.setAttribute('aria-label', `${label}: ${session.name}`);
      b.addEventListener('click', async () => {
        b.disabled = true;
        try { await action(); } catch (error) { this.#onError(error); } finally { b.disabled = false; }
      });
      actions.append(b);
    };
    const pages = () => db.samplePages(session.id);
    button('Ver', () => this.#onOpen(session, pages()));
    button('CSV', async () => download(await sessionToCsv(session, pages(), 'standard'), fileName(session.name, 'csv')));
    button('CSV Excel', async () => download(await sessionToCsv(session, pages(), 'excel-es'), fileName(`${session.name} excel`, 'csv')));
    button('JSON', async () => download(await sessionToJson(session, pages()), fileName(session.name, 'json')));
    if (session.status !== 'recording') {
      button('Renombrar', async () => {
        const name = prompt('Nombre de la sesión:', session.name)?.trim();
        if (!name) return;
        await db.putSession({ ...(await db.getSession(session.id)), name });
        await this.refresh();
      });
      button('Borrar', async () => {
        if (!confirm(`¿Borrar "${session.name}" y sus ${session.samples} muestras? No se puede deshacer.`)) return;
        await db.deleteSession(session.id);
        await this.refresh();
      }, 'danger');
    }
    return row;
  }
}
