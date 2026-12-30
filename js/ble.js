// Conexión Web Bluetooth con el multímetro.
import { parseDeviceInfo } from './protocol/commands.js';

const SERVICE = 0xfff0;
const COMMAND = 0xfff1; // escritura de comandos y lectura de su respuesta
const INFO = 0xfff2;
const BUTTONS = 0xfff3;
const NOTIFY = 0xfff4;

// Los equipos nuevos se anuncian como "BDM"; los primeros, como "OWON B35T".
// Chrome distingue mayúsculas en estos prefijos.
const NAME_PREFIXES = ['BDM', 'OWON', 'Owon', 'B35', 'B41'];

const CONNECT_TIMEOUT = 20_000;
const RETRY_DELAYS = [1000, 2000, 4000];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const isSupported = () => Boolean(globalThis.navigator?.bluetooth);

/**
 * Eventos: 'state' {state, message}, 'data' {bytes, timestamp}, 'info' {info}.
 * Estados: 'disconnected', 'connecting', 'connected'.
 */
export class BleMeter extends EventTarget {
  state = 'disconnected';
  info = null;
  source = 'ble';
  #device = null;
  #chars = {};
  #attempt = 0; // cada conexión o desconexión invalida los intentos anteriores
  #queue = Promise.resolve();

  get canReconnect() { return Boolean(this.#device); }
  get canWriteKeys() { return Boolean(this.#chars.buttons); }

  /** Abre el selector de Chrome. Tiene que llamarse desde un clic. */
  async connect({ any = false } = {}) {
    const options = any
      ? { acceptAllDevices: true, optionalServices: [SERVICE] }
      : {
        filters: [...NAME_PREFIXES.map((namePrefix) => ({ namePrefix })), { services: [SERVICE] }],
        optionalServices: [SERVICE],
      };
    const device = await navigator.bluetooth.requestDevice(options);
    if (this.#device !== device) {
      this.#device?.removeEventListener('gattserverdisconnected', this.#onDisconnected);
      device.addEventListener('gattserverdisconnected', this.#onDisconnected);
      this.#device = device;
    }
    await this.reconnect();
  }

  async reconnect() {
    const attempt = ++this.#attempt;
    this.#setState('connecting', `Conectando con ${this.#device.name || 'el equipo'}…`);
    try {
      await this.#open(attempt);
    } catch (error) {
      if (attempt !== this.#attempt) return;
      this.#device.gatt.disconnect();
      this.#setState('disconnected', 'No se pudo conectar');
      throw error;
    }
  }

  disconnect(message = '') {
    this.#attempt += 1;
    this.#chars = {};
    this.#device?.gatt.disconnect();
    this.#setState('disconnected', message);
  }

  async #open(attempt) {
    const current = () => { if (attempt !== this.#attempt) throw new Error('Conexión cancelada'); };
    const { gatt } = this.#device;

    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('El multímetro no responde')), CONNECT_TIMEOUT);
    });
    try {
      await Promise.race([gatt.connect(), timeout]);
    } finally {
      clearTimeout(timer);
    }
    current();

    const service = await gatt.getPrimaryService(SERVICE);
    const optional = (uuid) => service.getCharacteristic(uuid).catch(() => null);
    const notify = await service.getCharacteristic(NOTIFY);
    const chars = { command: await optional(COMMAND), info: await optional(INFO), buttons: await optional(BUTTONS) };
    current();

    // Al reconectar, Chrome puede devolver el mismo objeto: addEventListener no lo duplica.
    notify.addEventListener('characteristicvaluechanged', this.#onData);
    await notify.startNotifications();
    current();

    this.#chars = chars;
    this.#queue = Promise.resolve();
    this.info = null;
    this.#setState('connected', this.#device.name || 'Multímetro');

    // Los equipos viejos pueden no tener FFF2 o responder otra cosa: es solo informativo.
    if (chars.info) {
      try {
        const value = await this.#enqueue(() => chars.info.readValue());
        if (attempt !== this.#attempt) return;
        this.info = parseDeviceInfo(bytesOf(value));
      } catch (error) {
        console.info('FFF2 no disponible:', error.message);
      }
    }
    if (attempt === this.#attempt) this.#emit('info', { info: this.info });
  }

  #onData = (event) => {
    this.#emit('data', { bytes: bytesOf(event.target.value).slice(), timestamp: Date.now() });
  };

  #onDisconnected = async () => {
    if (this.state !== 'connected') return; // pedida por el usuario, o la maneja reconnect()
    const attempt = ++this.#attempt;
    this.#chars = {};
    for (const [i, delay] of RETRY_DELAYS.entries()) {
      this.#setState('connecting', `Se cortó la conexión. Reintento ${i + 1} de ${RETRY_DELAYS.length}…`);
      await sleep(delay);
      if (attempt !== this.#attempt) return;
      try {
        await this.#open(attempt);
        return;
      } catch (error) {
        if (attempt !== this.#attempt) return;
        console.info('Reintento fallido:', error.message);
        this.#device.gatt.disconnect();
      }
    }
    this.#setState('disconnected', 'Se perdió la conexión');
  };

  // BlueZ rechaza operaciones GATT simultáneas: se ejecutan de a una.
  #enqueue(operation) {
    const result = this.#queue.then(operation);
    this.#queue = result.catch(() => {});
    return result;
  }

  #write(characteristic, bytes) {
    if (!characteristic) return Promise.reject(new Error('El equipo no ofrece esta función'));
    return this.#enqueue(() => (characteristic.properties.write
      ? characteristic.writeValueWithResponse(bytes)
      : characteristic.writeValueWithoutResponse(bytes)));
  }

  sendKey(key) { return this.#write(this.#chars.buttons, Uint8Array.from(key)); }
  sendCommand(bytes) { return this.#write(this.#chars.command, bytes); }

  async readReply() {
    const characteristic = this.#chars.command;
    if (!characteristic) throw new Error('El equipo no ofrece esta función');
    return bytesOf(await this.#enqueue(() => characteristic.readValue()));
  }

  #setState(state, message) {
    this.state = state;
    this.#emit('state', { state, message });
  }

  #emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
}

const bytesOf = (view) => new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
