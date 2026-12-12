// Análisis de pruebas: umbrales ventilatorios (FR), deflexión de FC, DFA-a1 (RR) y recuperación.
const mean = (a) => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
const median = (a) => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const num = (v) => v != null && isFinite(v);

export function movAvg(a, w) {
  const h = Math.floor(w / 2);
  return a.map((_, i) => { const s = a.slice(Math.max(0, i - h), i + h + 1).filter(num); return mean(s); });
}

function lsq(X, y) {
  const p = X[0].length, A = Array.from({ length: p }, () => new Array(p + 1).fill(0));
  for (let r = 0; r < X.length; r++) for (let i = 0; i < p; i++) {
    for (let j = 0; j < p; j++) A[i][j] += X[r][i] * X[r][j];
    A[i][p] += X[r][i] * y[r];
  }
  for (let i = 0; i < p; i++) {
    let m = i; for (let r = i + 1; r < p; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
    if (Math.abs(A[m][i]) < 1e-12) return null;
    [A[i], A[m]] = [A[m], A[i]];
    for (let r = 0; r < p; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let c = i; c <= p; c++) A[r][c] -= f * A[i][c]; }
  }
  return A.map((row, i) => row[p] / row[i]);
}

/** Regresión lineal continua por tramos con nb quiebres (0,1,2). Busca exhaustivamente. */
export function fitPiecewise(x, y, nb, minSeg) {
  const n = x.length;
  const evalBp = (bps) => {
    const X = x.map((xi) => [1, xi, ...bps.map((b) => Math.max(0, xi - b))]);
    const c = lsq(X, y); if (!c) return null;
    let s = 0; for (let i = 0; i < n; i++) { let f = 0; for (let k = 0; k < c.length; k++) f += c[k] * X[i][k]; s += (y[i] - f) ** 2; }
    return { sse: s, c, bps };
  };
  if (nb === 0) return evalBp([]);
  let best = null;
  if (nb === 1) {
    for (let i = minSeg; i < n - minSeg; i++) { const r = evalBp([x[i]]); if (r && (!best || r.sse < best.sse)) best = r; }
  } else {
    for (let i = minSeg; i < n - 2 * minSeg; i++) for (let j = i + minSeg; j < n - minSeg; j++) {
      const r = evalBp([x[i], x[j]]); if (r && (!best || r.sse < best.sse)) best = r;
    }
  }
  if (best) { best.slopes = []; let s = 0; best.c.slice(1).forEach((v) => { s += v; best.slopes.push(s); }); }
  return best;
}

// ---------- DFA alpha1 ----------
function cleanRR(rr) {
  const out = [];
  for (let i = 0; i < rr.length; i++) {
    const lo = Math.max(0, i - 3), hi = Math.min(rr.length, i + 4);
    const med = median(rr.slice(lo, hi).map((r) => r[1]));
    if (rr[i][1] > 300 && rr[i][1] < 2000 && Math.abs(rr[i][1] - med) < 0.25 * med) out.push(rr[i]);
  }
  return out;
}
export function dfaA1(vals, nmin = 4, nmax = 16) {
  const N = vals.length; if (N < 4 * nmax) return null;
  const m = mean(vals); const y = []; let c = 0; for (const v of vals) { c += v - m; y.push(c); }
  const lx = [], ly = [];
  for (let n = nmin; n <= nmax; n++) {
    const nb = Math.floor(N / n); let F = 0;
    for (let b = 0; b < nb; b++) {
      const seg = y.slice(b * n, (b + 1) * n); const t = seg.map((_, i) => i);
      const mt = mean(t), ms = mean(seg);
      let sxy = 0, sxx = 0; t.forEach((ti, i) => { sxy += (ti - mt) * (seg[i] - ms); sxx += (ti - mt) ** 2; });
      const sl = sxy / sxx, ic = ms - sl * mt;
      seg.forEach((v, i) => { F += (v - (ic + sl * i)) ** 2; });
    }
    F = Math.sqrt(F / (nb * n)); if (F > 0) { lx.push(Math.log(n)); ly.push(Math.log(F)); }
  }
  const mx = mean(lx), my = mean(ly); let sxy = 0, sxx = 0;
  lx.forEach((v, i) => { sxy += (v - mx) * (ly[i] - my); sxx += (v - mx) ** 2; });
  return sxy / sxx;
}
function dfaSeries(rrAll, t0, t1, win = 120, step = 10) {
  const rr = cleanRR(rrAll.filter((r) => r[0] >= t0 - win && r[0] <= t1));
  const out = [];
  for (let te = t0 + win / 2; te <= t1; te += step) {
    const w = rr.filter((r) => r[0] > te - win && r[0] <= te + 0);
    const a = w.length >= 80 ? dfaA1(w.map((r) => r[1])) : null;
    if (a != null && isFinite(a)) out.push([te, a]);
  }
  return out;
}
function crossing(series, thr) {
  const sm = series.map((p, i) => [p[0], mean(series.slice(Math.max(0, i - 1), i + 2).map((q) => q[1]))]);
  if (!sm.length || sm[0][1] < thr) return null;
  for (let i = 1; i < sm.length; i++) if (sm[i][1] < thr) {
    const [ta, a] = sm[i - 1], [tb, b] = sm[i]; return ta + (tb - ta) * (a - thr) / (a - b);
  }
  return null;
}

/** Métricas de HRV en reposo sobre RR [[t, ms]] dentro de [t0, t1]. */
export function hrvStats(rrAll, t0, t1) {
  const rr = cleanRR(rrAll.filter((r) => r[0] >= t0 && r[0] <= t1)).map((r) => r[1]);
  if (rr.length < 60) return null;
  const m = mean(rr), sd = Math.sqrt(mean(rr.map((v) => (v - m) ** 2)));
  const d = rr.slice(1).map((v, i) => v - rr[i]).filter((x) => Math.abs(x) < 400);
  const rmssd = Math.sqrt(mean(d.map((x) => x * x)));
  return { n: rr.length, meanRR: m, hr: 60000 / m, sdnn: sd, rmssd, lnrmssd: Math.log(rmssd), pnn50: 100 * d.filter((x) => Math.abs(x) > 50).length / d.length };
}

// ---------- utilidades de sesión ----------
const valuesIn = (samples, key, t0, t1) => samples.filter((s) => s.t >= t0 && s.t <= t1 && num(s[key])).map((s) => s[key]);
const phaseAt = (phases, t) => phases.find((p) => t >= p.t0 && t < (p.t1 ?? Infinity));

export function analyze(S) {
  const R = { warnings: [] };
  const doThr = (S.type === 'incr' || S.type === undefined) && !(S.params && S.params.thr === false);
  const eff = S.phases.filter((p) => p.kind === 'stage' || p.kind === 'effort' || p.kind === 'free');
  const smp = S.samples;
  if (smp.length < 30) { R.warnings.push('Registro demasiado corto para analizar.'); return R; }
  if (S.type === 'hrv') {
    const ph = S.phases.find((p) => p.kind === 'rest') || { t0: 0 }, t1 = ph.t1 ?? smp[smp.length - 1].t;
    R.hrv = hrvStats(S.rr || [], ph.t0 + 60, t1); R.frmean = mean(valuesIn(smp, 'fr', ph.t0 + 60, t1));
    if (!R.hrv) R.warnings.push('Sin suficientes intervalos RR (se necesitan ≥ 2 min con el Coospo transmitiendo RR).');
    return R;
  }
  const e0 = eff.length ? eff[0].t0 : 0;
  const e1 = eff.length ? eff[eff.length - 1].t1 ?? smp[smp.length - 1].t : smp[smp.length - 1].t;
  R.effort = { t0: e0, t1: e1 };

  const hrAll = smp.map((s) => s.hr).filter(num), frAll = smp.map((s) => s.fr).filter(num);
  R.hrmax = hrAll.length ? Math.max(...movAvg(hrAll, 5).filter(num)) : null;
  R.frmax = frAll.length ? Math.max(...movAvg(frAll, 5).filter(num)) : null;
  R.hrrest = (() => { const r = S.phases.find((p) => p.kind === 'rest'); return r ? mean(valuesIn(smp, 'hr', Math.max(r.t0, (r.t1 ?? 0) - 60), r.t1 ?? 0)) : null; })();

  // etapas
  R.stages = S.phases.filter((p) => p.kind === 'stage').map((p) => {
    const t1 = p.t1 ?? smp[smp.length - 1].t, ta = Math.max(p.t0, t1 - 30);
    return { label: p.label, load: p.load, dur: t1 - p.t0, hr: mean(valuesIn(smp, 'hr', ta, t1)), fr: mean(valuesIn(smp, 'fr', ta, t1)) };
  });

  // carga máxima: última etapa completada y valor interpolado con la etapa parcial
  const stg = S.phases.filter((p) => p.kind === 'stage' && p.load != null);
  if (stg.length) {
    const last = stg[stg.length - 1], sd = (S.params && S.params.stage) || last.dur || 60, tEnd = last.t1 ?? smp[smp.length - 1].t, dur = tEnd - last.t0;
    const inc = (S.params && S.params.inc) || 0, done = dur >= sd - 1;
    const completed = done ? last.load : (stg.length > 1 ? stg[stg.length - 2].load : null);
    R.peak = { completed, interp: done ? last.load : (completed ?? last.load - inc) + inc * Math.min(1, dur / sd), partial: !done, lastLabel: last.label };
  }

  // binning 10 s en esfuerzo
  const BIN = 10, bins = [];
  for (let t = e0; t + BIN <= e1 + 0.001; t += BIN) {
    bins.push({ t: t + BIN / 2 - e0, abs: t + BIN / 2, hr: mean(valuesIn(smp, 'hr', t, t + BIN)), fr: mean(valuesIn(smp, 'fr', t, t + BIN)) });
  }
  const mk = (b, key) => { const f = bins.filter((q) => num(q[key])); return { x: f.map((q) => q.t), y: movAvg(f.map((q) => q[key]), 3), abs: f.map((q) => q.abs) }; };
  const describe = (tAbs, extra = {}) => { const p = phaseAt(S.phases, tAbs);
    return { t: tAbs, load: p ? p.label : null, loadNum: p ? p.load : null, hr: mean(valuesIn(smp, 'hr', tAbs - 8, tAbs + 8)), fr: mean(valuesIn(smp, 'fr', tAbs - 8, tAbs + 8)), ...extra }; };

  // Umbrales ventilatorios desde FR
  const F = mk(bins, 'fr');
  if (doThr && F.x.length >= 24) {
    const minSeg = Math.max(4, Math.round(F.x.length * 0.15));
    const base = fitPiecewise(F.x, F.y, 0, 0), f2 = fitPiecewise(F.x, F.y, 2, minSeg);
    if (f2) {
      const [s1, s2, s3] = f2.slopes; const gain = f2.sse / base.sse;
      const ok = s2 > s1 * 1.2 && s3 > s2 * 1.2 && gain < 0.5;
      R.vt1 = describe(f2.bps[0] + e0, { conf: ok ? 'alta' : 'baja' });
      R.vt2 = describe(f2.bps[1] + e0, { conf: ok ? 'alta' : 'baja' });
      R.vtSlopes = f2.slopes; R.vtFit = { x: F.abs, bps: f2.bps.map((b) => b + e0), c: f2.c, e0 };
      if (!ok) R.warnings.push('Los quiebres de FR no son claros (pendientes poco crecientes): usa los umbrales con cautela.');
    }
  } else if (doThr) R.warnings.push('Muy poco esfuerzo con datos de FR (se necesitan ≥ 4 min) para detectar umbrales ventilatorios.');

  // Deflexión de FC
  const H = mk(bins, 'hr');
  if (doThr && H.x.length >= 16) {
    const f1 = fitPiecewise(H.x, H.y, 1, Math.max(4, Math.round(H.x.length * 0.2))), base = fitPiecewise(H.x, H.y, 0, 0);
    if (f1) { const [a, b] = f1.slopes; R.hrdp = describe(f1.bps[0] + e0, { conf: b < a * 0.7 && f1.sse / base.sse < 0.5 ? 'alta' : 'baja', slopes: f1.slopes }); }
  }

  // DFA a1
  const ds = doThr ? dfaSeries(S.rr || [], e0, e1) : [];
  if (ds.length >= 5) {
    R.dfa = ds;
    const c1 = crossing(ds, 0.75), c2 = crossing(ds, 0.5);
    if (c1 != null) R.hrvt1 = describe(c1);
    if (c2 != null) R.hrvt2 = describe(c2);
  } else if (doThr && (S.rr || []).length < 50) R.warnings.push('Sin intervalos RR suficientes: no se calcula DFA-a1 (¿el Coospo transmite RR?).');

  // Recuperación
  const rec = S.phases.find((p) => p.kind === 'recovery');
  if (rec) {
    const r0 = rec.t0, r1 = rec.t1 ?? smp[smp.length - 1].t;
    const pk = Math.max(...movAvg(valuesIn(smp, 'hr', r0 - 20, r0 + 3), 5).filter(num), 0);
    const at = (key, dt) => mean(valuesIn(smp, key, r0 + dt - 3, r0 + dt + 3));
    const out = { hrpeak: pk || null, dur: r1 - r0, hrr: {} };
    for (const dt of [60, 120, 180, 300]) if (r1 - r0 >= dt) { const h = at('hr', dt); if (num(h) && pk) out.hrr[dt] = pk - h; }
    // ajuste exponencial HR(t)=a+b·exp(-t/τ)
    const all = smp.filter((s) => s.t >= r0 + 5 && s.t <= r1 && num(s.hr));
    const minH = all.length ? Math.min(...all.map((p) => p.hr)) : 0;
    const a = num(R.hrrest) ? R.hrrest : minH - 3; // asíntota: FC de reposo si existe
    const sm = movAvg(all.map((p) => p.hr), 5);
    const pts = all.filter((p, i) => sm[i] - a > 8); // descarta el piso de ruido
    if (pts.length > 30) {
      const xs = pts.map((p) => p.t - r0), ys = pts.map((p) => Math.log(Math.max(1, p.hr - a)));
      const mx = mean(xs), my = mean(ys); let sxy = 0, sxx = 0; xs.forEach((x, i) => { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) ** 2; });
      const sl = sxy / sxx; if (sl < 0) { out.tau = -1 / sl; out.hrAsym = a; }
    }
    const f0 = mean(valuesIn(smp, 'fr', r0 - 15, r0));
    if (num(f0)) {
      out.frpeak = f0; out.fr = {};
      for (const dt of [60, 120, 180]) if (r1 - r0 >= dt) out.fr[dt] = at('fr', dt);
      const fr_rest = (() => { const r = S.phases.find((p) => p.kind === 'rest'); return r ? mean(valuesIn(smp, 'fr', Math.max(r.t0, (r.t1 ?? 0) - 60), r.t1 ?? 0)) : null; })();
      if (num(fr_rest)) { const half = fr_rest + (f0 - fr_rest) / 2; const hit = movAvg(smp.filter((s) => s.t >= r0 && s.t <= r1).map((s) => s.fr), 5);
        const idx = hit.findIndex((v) => num(v) && v <= half); if (idx >= 0) out.frT50 = idx; out.frrest = fr_rest; }
    }
    const h60 = out.hrr[60];
    out.rating = h60 == null ? null : h60 >= 25 ? 'buena' : h60 >= 12 ? 'normal' : 'lenta';
    R.recovery = out;
  }

  // Zonas de 3 niveles a partir de la mejor fuente de umbrales
  const src = (R.vt1 && R.vt2 && R.vt1.conf === 'alta' && 'FR (ventilatorio)') || (R.hrvt1 && R.hrvt2 && 'DFA-a1') || (R.vt1 && R.vt2 && 'FR (confianza baja)') || null;
  if (src) {
    const [a, b] = src === 'DFA-a1' ? [R.hrvt1, R.hrvt2] : [R.vt1, R.vt2];
    if (num(a.hr) && num(b.hr)) R.zones = { src, z1: [null, Math.round(a.hr)], z2: [Math.round(a.hr), Math.round(b.hr)], z3: [Math.round(b.hr), R.hrmax ? Math.round(R.hrmax) : null] };
  }
  return R;
}
