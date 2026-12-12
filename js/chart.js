const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
// Gráfico canvas de doble eje (FC izq., FR der.) con bandas de fase y marcadores.
const nice = (lo, hi) => { const r = Math.max(hi - lo, 10); return [Math.floor((lo - r * .05) / 5) * 5, Math.ceil((hi + r * .05) / 5) * 5]; };
export function drawChart(cv, o) {
  const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  cv.width = w * dpr; cv.height = h * dpr;
  const g = cv.getContext('2d'); g.scale(dpr, dpr); g.clearRect(0, 0, w, h);
  const L = 34, R = 34, T = 10, B = 20, W = w - L - R, H = h - T - B;
  const tmax = Math.max(o.tmax || 60, 30), X = (t) => L + (t / tmax) * W;
  const rng = (side) => { const v = o.series.filter((s) => s.side === side).flatMap((s) => s.pts.map((p) => p[1])).filter((x) => x != null);
    return v.length ? nice(Math.min(...v), Math.max(...v)) : [0, 100]; };
  const ranges = { l: rng('l'), r: rng('r') };
  const Y = (v, side) => T + H - ((v - ranges[side][0]) / (ranges[side][1] - ranges[side][0])) * H;
  g.font = '10px system-ui'; g.textBaseline = 'middle';
  (o.bands || []).forEach((b) => { g.fillStyle = b.color; g.fillRect(X(b.t0), T, Math.max(1, X(Math.min(b.t1, tmax)) - X(b.t0)), H); });
  g.strokeStyle = css('--grid'); g.lineWidth = 1;
  for (let i = 0; i <= 4; i++) { const y = T + H * i / 4; g.beginPath(); g.moveTo(L, y); g.lineTo(L + W, y); g.stroke();
    g.fillStyle = css('--hr'); g.textAlign = 'right'; g.fillText(Math.round(ranges.l[1] - (ranges.l[1] - ranges.l[0]) * i / 4), L - 4, y);
    g.fillStyle = css('--fr'); g.textAlign = 'left'; g.fillText(Math.round(ranges.r[1] - (ranges.r[1] - ranges.r[0]) * i / 4), L + W + 4, y); }
  g.fillStyle = css('--mut'); g.textAlign = 'center'; g.textBaseline = 'top';
  const stepT = tmax > 1800 ? 600 : tmax > 600 ? 300 : tmax > 180 ? 60 : 30;
  for (let t = 0; t <= tmax; t += stepT) g.fillText(Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'), X(t), T + H + 4);
  o.series.forEach((s) => {
    g.strokeStyle = s.color; g.lineWidth = s.width || 1.8; g.beginPath(); let pen = false;
    s.pts.forEach(([t, v]) => { if (v == null) { pen = false; return; } const x = X(t), y = Y(v, s.side); pen ? g.lineTo(x, y) : g.moveTo(x, y); pen = true; });
    g.stroke();
  });
  (o.marks || []).forEach((m) => { g.strokeStyle = m.color; g.lineWidth = 1.5; g.setLineDash([5, 3]); g.beginPath(); g.moveTo(X(m.t), T); g.lineTo(X(m.t), T + H); g.stroke(); g.setLineDash([]);
    g.fillStyle = m.color; g.textAlign = 'center'; g.textBaseline = 'top'; g.font = 'bold 10px system-ui'; g.fillText(m.label, X(m.t), T + 2 + (m.row || 0) * 11); });
}

/** Tendencia en el tiempo: series [{label,color,pts:[[msFecha,valor]]}]. */
export function drawTrend(cv, o) {
  const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return;
  cv.width = w * dpr; cv.height = h * dpr; const g = cv.getContext('2d'); g.scale(dpr, dpr); g.clearRect(0, 0, w, h);
  const all = o.series.flatMap((s) => s.pts); if (!all.length) return;
  const L = 34, R = 12, T = 22, B = 22, W = w - L - R, H = h - T - B;
  let x0 = Math.min(...all.map((p) => p[0])), x1 = Math.max(...all.map((p) => p[0])); if (x1 === x0) { x0 -= 864e5 * 7; x1 += 864e5 * 7; }
  const [y0, y1] = nice(Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[1])));
  const X = (t) => L + (t - x0) / (x1 - x0) * W, Y = (v) => T + H - (v - y0) / (y1 - y0) * H;
  g.font = '10px system-ui'; g.textBaseline = 'middle'; g.strokeStyle = css('--grid');
  for (let i = 0; i <= 3; i++) { const y = T + H * i / 3; g.beginPath(); g.moveTo(L, y); g.lineTo(L + W, y); g.stroke(); g.fillStyle = css('--mut'); g.textAlign = 'right'; g.fillText(Math.round(y1 - (y1 - y0) * i / 3), L - 4, y); }
  const dt = (t) => { const d = new Date(t); return d.getDate() + '/' + (d.getMonth() + 1); };
  g.textAlign = 'left'; g.fillText(dt(x0), L, h - 8); g.textAlign = 'right'; g.fillText(dt(x1), L + W, h - 8);
  let lx = L; g.textAlign = 'left';
  o.series.forEach((s) => {
    g.strokeStyle = s.color; g.fillStyle = s.color; g.lineWidth = 2; g.beginPath();
    s.pts.forEach(([t, v], i) => i ? g.lineTo(X(t), Y(v)) : g.moveTo(X(t), Y(v))); g.stroke();
    s.pts.forEach(([t, v]) => { g.beginPath(); g.arc(X(t), Y(v), 3.5, 0, 7); g.fill(); });
    g.fillRect(lx, 8, 8, 8); g.fillStyle = css('--tx'); g.fillText(s.label, lx + 12, 12); lx += 22 + g.measureText(s.label).width;
  });
}
