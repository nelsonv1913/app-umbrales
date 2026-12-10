// Estima frecuencia respiratoria (resp/min) desde una señal respiratoria cruda (banda/impedancia).
const ma = (v, w) => { // media móvil centrada con sumas acumuladas
  const n = v.length, c = [0]; for (let i = 0; i < n; i++) c.push(c[i] + v[i]); const h = Math.floor(w / 2);
  return v.map((_, i) => { const a = Math.max(0, i - h), b = Math.min(n, i + h + 1); return (c[b] - c[a]) / (b - a); });
};
const median = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
export class RespRate {
  constructor() { this.buf = []; }
  push(v, t) { this.buf.push([t, v]); while (this.buf.length && t - this.buf[0][0] > 60) this.buf.shift(); }
  rate() {
    const b = this.buf; if (b.length < 20) return null;
    const span = b[b.length - 1][0] - b[0][0]; if (span < 15) return null;
    const fs = b.length / span, v = b.map((p) => p[1]);
    const sm = ma(v, Math.max(1, Math.round(fs * 0.6))), base = ma(v, Math.max(3, Math.round(fs * 8)));
    const x = sm.map((s, i) => s - base[i]);
    const sd = Math.sqrt(x.reduce((s, q) => s + q * q, 0) / x.length); if (!sd) return null;
    const hi = 0.2 * sd, lo = -0.2 * sd; let armed = false; const ts = [];
    for (let i = 0; i < x.length; i++) {
      if (x[i] < lo) armed = true;
      else if (armed && x[i] > hi) { if (!ts.length || b[i][0] - ts[ts.length - 1] >= 1.0) ts.push(b[i][0]); armed = false; }
    }
    if (ts.length < 3) return null;
    const iv = ts.slice(1).map((t, i) => t - ts[i]).slice(-8);
    return 60 / median(iv);
  }
}
