// Conexión Bluetooth (Web Bluetooth). Coospo = perfil estándar Heart Rate (0x180D).
// Chaski = configurable (UUID/formato) porque su protocolo no es estándar.

export function parseHR(dv) {
  const f = dv.getUint8(0);
  let i = 1, hr;
  if (f & 1) { hr = dv.getUint16(i, true); i += 2; } else { hr = dv.getUint8(i); i += 1; }
  if (f & 8) i += 2; // energía gastada
  const rr = [];
  if (f & 0x10) { while (i + 1 < dv.byteLength) { rr.push(dv.getUint16(i, true) / 1024 * 1000); i += 2; } }
  return { hr, rr };
}

export function parseChaski(dv, cfg) {
  const off = +cfg.offset || 0;
  const scale = +cfg.scale || 1;
  try {
    switch (cfg.format) {
      case 'u8': return dv.getUint8(off) * scale;
      case 'u16le': return dv.getUint16(off, true) * scale;
      case 'u16be': return dv.getUint16(off, false) * scale;
      case 'i16le': return dv.getInt16(off, true) * scale;
      case 'u32le': return dv.getUint32(off, true) * scale;
      case 'u32be': return dv.getUint32(off, false) * scale;
      case 'uintle': { let v = 0; for (let i = dv.byteLength - 1; i >= off; i--) v = v * 256 + dv.getUint8(i); return v * scale; } // todo el paquete, como int.from_bytes(little)
      case 'f32le': return dv.getFloat32(off, true) * scale;
      case 'ascii': {
        const txt = new TextDecoder().decode(dv);
        const m = txt.match(/-?\d+(?:[.,]\d+)?/);
        return m ? parseFloat(m[0].replace(',', '.')) * scale : null;
      }
    }
  } catch (e) { return null; }
  return null;
}

export const hex = (dv) => [...new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength)]
  .map(b => b.toString(16).padStart(2, '0')).join(' ');

export const bleSupported = () => !!navigator.bluetooth;

const norm = (u) => /^[0-9a-f]{4}$/i.test(u) ? parseInt(u, 16) : u.toLowerCase();

export class BleLink {
  /** kind: 'hr' | 'fr'. handlers: {onData(obj), onState(text, ok), onRaw(hexstr)} */
  constructor(kind, handlers, getCfg) {
    this.kind = kind; this.h = handlers; this.getCfg = getCfg;
    this.dev = null; this.char = null; this.wantConnected = false; this.retries = 0; this.timer = null;
  }
  get connected() { return !!(this.dev && this.dev.gatt && this.dev.gatt.connected); }
  get name() { return this.dev ? (this.dev.name || 'sin nombre') : ''; }

  async connect(showAll = false) {
    const cfg = this.kind === 'fr' ? this.getCfg() : null;
    let opts;
    if (this.kind === 'hr') {
      opts = showAll ? { acceptAllDevices: true, optionalServices: [0x180d] }
                     : { filters: [{ services: [0x180d] }], optionalServices: ['battery_service'] };
    } else {
      if (!cfg.service || !cfg.char) throw new Error('Completa UUID de servicio y característica del Chaski');
      const filters = cfg.namePrefix ? [{ namePrefix: cfg.namePrefix }] : null;
      opts = filters ? { filters, optionalServices: [norm(cfg.service)] }
                     : { acceptAllDevices: true, optionalServices: [norm(cfg.service)] };
    }
    this.dev = await navigator.bluetooth.requestDevice(opts);
    this.dev.addEventListener('gattserverdisconnected', () => this._lost());
    this.wantConnected = true; this.retries = 0;
    await this._open();
  }

  async _open() {
    this.h.onState('conectando…', false);
    const server = await this.dev.gatt.connect();
    if (this.kind === 'hr') {
      const svc = await server.getPrimaryService(0x180d);
      this.char = await svc.getCharacteristic(0x2a37);
      this.char.addEventListener('characteristicvaluechanged', (e) => {
        const dv = e.target.value; this.h.onRaw && this.h.onRaw(hex(dv));
        this.h.onData(parseHR(dv));
      });
      await this.char.startNotifications();
    } else {
      const cfg = this.getCfg();
      const svc = await server.getPrimaryService(norm(cfg.service));
      this.char = await svc.getCharacteristic(norm(cfg.char));
      const handle = (dv) => { this.h.onRaw && this.h.onRaw(hex(dv)); const v = parseChaski(dv, cfg); if (v != null && isFinite(v)) this.h.onData(v); };
      if (cfg.mode === 'poll') {
        clearInterval(this.pollT);
        this.pollT = setInterval(async () => { try { handle(await this.char.readValue()); } catch (e) {} }, 1000);
      } else {
        this.char.addEventListener('characteristicvaluechanged', (e) => handle(e.target.value));
        await this.char.startNotifications();
      }
    }
    this.retries = 0;
    this.h.onState('conectado · ' + this.name, true);
  }

  _lost() {
    clearInterval(this.pollT);
    if (!this.wantConnected) { this.h.onState('desconectado', false); return; }
    if (this.retries >= 6) { this.h.onState('conexión perdida', false); return; }
    const wait = Math.min(1000 * 2 ** this.retries, 8000); this.retries++;
    this.h.onState(`reconectando (${this.retries}/6)…`, false);
    this.timer = setTimeout(async () => { try { await this._open(); } catch (e) { this._lost(); } }, wait);
  }

  disconnect() {
    this.wantConnected = false; clearTimeout(this.timer); clearInterval(this.pollT);
    if (this.dev && this.dev.gatt.connected) this.dev.gatt.disconnect();
    this.h.onState('desconectado', false);
  }
}

/** Explora un servicio: lista características y muestra en vivo las que notifican. */
export async function explore(svcUuid, namePrefix, onLine) {
  const opt = { optionalServices: [norm(svcUuid)] };
  const dev = await navigator.bluetooth.requestDevice(namePrefix ? { filters: [{ namePrefix }], ...opt } : { acceptAllDevices: true, ...opt });
  const srv = await dev.gatt.connect();
  const svc = await srv.getPrimaryService(norm(svcUuid));
  const chars = await svc.getCharacteristics();
  for (const c of chars) {
    const pr = ['read', 'notify', 'indicate', 'write', 'writeWithoutResponse'].filter((k) => c.properties[k]);
    onLine(c.uuid, pr, null);
    try {
      if (c.properties.notify || c.properties.indicate) { c.addEventListener('characteristicvaluechanged', (e) => onLine(c.uuid, pr, hex(e.target.value))); await c.startNotifications(); }
      else if (c.properties.read) onLine(c.uuid, pr, hex(await c.readValue()));
    } catch (e) {}
  }
  return () => { try { dev.gatt.disconnect(); } catch (e) {} };
}
