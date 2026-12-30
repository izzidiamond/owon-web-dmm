// Mantiene la pantalla encendida durante una grabación: en Android, con la pantalla
// apagada, el sistema puede suspender la página y cortar el Bluetooth.
let wanted = false;
let sentinel = null;

async function acquire() {
  if (!wanted || sentinel || document.hidden || !navigator.wakeLock) return;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (!wanted || sentinel) { lock.release(); return; }
    sentinel = lock;
    lock.addEventListener('release', () => { if (sentinel === lock) sentinel = null; });
  } catch (error) {
    console.info('No se pudo mantener la pantalla encendida:', error.message); // p. ej. batería baja
  }
}

// El navegador libera el bloqueo al ocultar la página: se vuelve a pedir al regresar.
document.addEventListener('visibilitychange', acquire);

export function keepScreenOn(on) {
  wanted = on;
  if (on) acquire();
  else sentinel?.release();
}
