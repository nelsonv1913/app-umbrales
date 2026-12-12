import { BleLink, bleSupported, explore } from './ble.js';
import { Simulator } from './sim.js';
import * as DB from './store.js';
import { analyze } from './analysis.js';
import { drawChart } from './chart.js';
import { RespRate } from './resp.js';

const $ = (id) => document.getElementById(id);
function dlg(msg, ask) {
  return new Promise((res) => {
    const o = document.createElement('div'); o.className = 'modal';
    o.innerHTML = '<div class="box"><p></p><div class="actions"></div></div>'; o.querySelector('p').textContent = msg;
    const a = o.querySelector('.actions'); const done = (v) => { o.remove(); res(v); };
    const mk = (t, v, cls) => { const b = document.createElement('button'); b.textContent = t; if (cls) b.className = cls; b.onclick = () => done(v); a.appendChild(b); };
    if (ask) { mk('Cancelar', false); mk('Aceptar', true, 'primary'); } else mk('OK', true, 'primary');
    document.body.appendChild(o);
  });
}
const alertDlg = (m) => dlg(m, false), confirmDlg = (m) => dlg(m, true);
const fmt = (s) => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const r1 = (v) => v == null || !isFinite(v) ? '—' : (Math.round(v * 10) / 10).toString();
const r0 = (v) => v == null || !isFinite(v) ? '—' : Math.round(v).toString();

// ---------- pestañas ----------
document.querySelectorAll('nav button').forEach((b) => b.onclick = () => showTab(b.dataset.tab));
function showTab(t) {
  document.querySelectorAll('nav button').forEach((x) => x.classList.toggle('active', x.dataset.tab === t));
  document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x.id === 'tab-' + t));
  if (t === 'hist') renderHist();
  if (t === 'test' && run) drawLive();
}

// ---------- estado en vivo ----------
const live = { hr: null, fr: null, hrT: 0, frT: 0 };
const fresh = (v, t) => (v != null && Date.now() - t < 6000) ? v : null;
let run = null; // sesión en curso

function onHR(d) {
  live.hr = d.hr; live.hrT = Date.now();
  if (run && d.rr && d.rr.length) { const t = (Date.now() - run.t0) / 1000; d.rr.forEach((ms, i) => run.rr.push([+(t - (d.rr.length - 1 - i) * ms / 1000).toFixed(2), Math.round(ms)])); }
}
const resp = new RespRate(); let lastRaw = null;
function onFR(v) {
  if (!sim.timer && $('cInterp').value === 'raw') {
    lastRaw = v; resp.push(v, performance.now() / 1000);
    const r = resp.rate(); if (r != null) { live.fr = r; live.frT = Date.now(); }
    return;
  }
  live.fr = v; live.frT = Date.now();
}

// ---------- Cfg Chaski ----------
const CK = 'chaskiCfg';
const PRESETS = { nus: { service: '6e400001-b5a3-f393-e0a9-e50e24dcca9e', char: '6e400003-b5a3-f393-e0a9-e50e24dcca9e', format: 'ascii', offset: 0, scale: 1, mode: 'notify' } };
const cfgEls = { namePrefix: 'cName', service: 'cSvc', char: 'cChr', format: 'cFmt', offset: 'cOff', scale: 'cScale', mode: 'cMode', interp: 'cInterp' };
const getCfg = () => Object.fromEntries(Object.entries(cfgEls).map(([k, id]) => [k, $(id).value.trim()]));
const setCfg = (c) => Object.entries(cfgEls).forEach(([k, id]) => { if (c[k] != null) $(id).value = c[k]; });
// Valores del Chaski conocidos por script Python (bleak): característica y lectura como entero little-endian
setCfg({ service: '0a407777-7a47-ed82-1806-137b8e67d94e', char: '0a4077aa-7a47-ed82-1806-137b8e67d94e', format: 'uintle', interp: 'raw', ...JSON.parse(localStorage.getItem(CK) || '{}') });
Object.values(cfgEls).forEach((id) => $(id).addEventListener('change', () => localStorage.setItem(CK, JSON.stringify(getCfg()))));
$('cPreset').onchange = (e) => { const p = PRESETS[e.target.value]; if (p) { setCfg(p); localStorage.setItem(CK, JSON.stringify(getCfg())); } };

// ---------- explorar servicio del Chaski ----------
let stopExp = null; const expRows = {};
function renderExp() {
  $('expOut').innerHTML = Object.entries(expRows).map(([u, r]) => `<div class="item" style="display:block"><b style="font-size:11px;word-break:break-all">${u}</b><small>${r.props.join(', ')}</small><small>${r.hex || '—'}</small><button data-u="${u}" style="margin-top:6px;padding:6px 12px">Usar esta</button></div>`).join('')
    + (stopExp ? '<div class="hint">Mueve/respira con el Chaski: la característica cuyos bytes cambian con tu respiración es la buena. Se desconecta solo a los 90 s.</div>' : '');
  $('expOut').querySelectorAll('button[data-u]').forEach((b) => b.onclick = () => { $('cChr').value = b.dataset.u; localStorage.setItem(CK, JSON.stringify(getCfg())); if (stopExp) stopExp(); stopExp = null; $('expBtn').textContent = '🔍 Explorar servicio (descubrir característica)'; alertDlg('Característica guardada. Ajusta formato/byte según los bytes vistos y conecta.'); });
}
$('expBtn').onclick = async () => {
  if (stopExp) { stopExp(); stopExp = null; $('expBtn').textContent = '🔍 Explorar servicio (descubrir característica)'; return; }
  const svc = $('cSvc').value.trim(); if (!svc) return alertDlg('Falta el UUID del servicio');
  for (const k in expRows) delete expRows[k];
  try {
    stopExp = await explore(svc, $('cName').value.trim(), (u, props, hex) => { expRows[u] = { props, hex: hex || (expRows[u] && expRows[u].hex) }; renderExp(); });
    $('expBtn').textContent = '⏹ Detener exploración'; renderExp();
    setTimeout(() => { if (stopExp) { stopExp(); stopExp = null; $('expBtn').textContent = '🔍 Explorar servicio (descubrir característica)'; } }, 90000);
  } catch (e) { stopExp = null; if (e.name !== 'NotFoundError') alertDlg('No se pudo explorar: ' + e.message); }
};

// ---------- enlaces BLE ----------
const rawBuf = [];
const state = (id, valId) => (txt, ok) => { const el = $(id); el.textContent = txt; el.classList.toggle('ok', ok); };
const hrLink = new BleLink('hr', { onData: onHR, onState: state('hrState'), onRaw: () => {} }, getCfg);
const frLink = new BleLink('fr', { onData: onFR, onState: state('frState'),
  onRaw: (h) => { rawBuf.unshift(h); rawBuf.length = Math.min(rawBuf.length, 8); $('rawLog').textContent = rawBuf.join('\n') + (lastRaw != null ? '\nvalor decodificado: ' + lastRaw : ''); } }, getCfg);

async function toggle(link, btn, showAll) {
  if (sim && sim.timer) return alertDlg('Desactiva el simulador para conectar sensores reales.');
  if (link.connected || link.wantConnected) { link.disconnect(); btn.textContent = 'Conectar'; return; }
  btn.disabled = true;
  try { await link.connect(showAll); btn.textContent = 'Desconectar'; }
  catch (e) { if (e.name !== 'NotFoundError') alertDlg('No se pudo conectar: ' + e.message); link.wantConnected = false; link.h.onState('desconectado', false); }
  btn.disabled = false;
}
$('hrBtn').onclick = () => toggle(hrLink, $('hrBtn'), $('hrAll').checked);
$('frBtn').onclick = () => toggle(frLink, $('frBtn'));
if (!bleSupported()) $('noBle').classList.remove('hidden');

// ---------- simulador ----------
let sim = new Simulator(onHR, onFR, () => run ? run.intensity() : 0);
$('simChk').onchange = (e) => {
  if (e.target.checked) { hrLink.disconnect(); frLink.disconnect(); $('hrBtn').textContent = $('frBtn').textContent = 'Conectar'; sim.start(); $('hrState').textContent = $('frState').textContent = 'simulado'; }
  else { sim.stop(); live.hr = live.fr = null; $('hrState').textContent = $('frState').textContent = 'desconectado'; }
};

// ---------- refresco de lecturas ----------
setInterval(() => {
  const h = fresh(live.hr, live.hrT), f = fresh(live.fr, live.frT);
  $('hrVal').textContent = h == null ? '--' : Math.round(h); $('frVal').textContent = f == null ? '--' : f.toFixed(1);
  $('lHr').textContent = $('hrVal').textContent; $('lFr').textContent = $('frVal').textContent;
}, 500);

// ---------- configuración de protocolo ----------
const syncType = () => { const t = $('pType').value; $('incrOpts').classList.toggle('hidden', t !== 'incr'); $('recOpts').classList.toggle('hidden', t !== 'rec'); };
$('pType').onchange = syncType; syncType();
document.querySelectorAll('.chip').forEach((c) => c.onclick = () => {
  if (c.dataset.preset === 'step') { $('pStage').value = 3; $('pStart').value = 8; $('pInc').value = 1; $('pUnit').value = 'km/h'; }
  else { $('pStage').value = 1; $('pStart').value = 8; $('pInc').value = 0.5; $('pUnit').value = 'km/h'; }
});

// ---------- motor de prueba ----------
let wake = null, audioCtx = null;
function cue() {
  if (!$('pBeep').checked) return;
  try { navigator.vibrate && navigator.vibrate([200, 80, 200]);
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain(); o.frequency.value = 880; g.gain.value = .15; o.connect(g); g.connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + .25); } catch (e) {}
}

function startRun() {
  const hrOk = fresh(live.hr, live.hrT) != null, frOk = fresh(live.fr, live.frT) != null;
  if (!hrOk && !frOk) { $('startMsg').textContent = 'No hay datos de ningún sensor. Conéctalos en «Sensores» o activa el simulador.'; return; }
  $('startMsg').textContent = !hrOk ? 'Aviso: sin FC.' : !frOk ? 'Aviso: sin FR (no se podrán calcular umbrales ventilatorios).' : '';
  const type = $('pType').value;
  const P = { type, rest: +$('pRest').value * 60, stage: +$('pStage').value * 60, start: +$('pStart').value, inc: +$('pInc').value, unit: $('pUnit').value || 'u',
    rec: (type === 'rec' ? +$('pRec2').value : +$('pRec').value) * 60 };
  run = { id: 'S' + Date.now(), created: Date.now(), t0: Date.now(), name: $('pName').value.trim(), type, params: P, phases: [], samples: [], rr: [],
    sim: !!(sim && sim.timer), devices: { hr: hrLink.name || null, fr: frLink.name || null }, k: 0 };
  run.intensity = () => { const c = cur(); if (!c) return 0; if (c.kind === 'stage') return Math.min(1, (c.idx + 1) / 12); if (c.kind === 'effort') return Math.min(1, (Date.now() - run.t0 - c.t0 * 1000) / 600000 + .3); return 0; };
  // primera fase
  if (type === 'incr' && P.rest > 0) beginPhase('rest', P.rest);
  else if (type === 'incr') beginPhase('stage', P.stage, 0);
  else if (type === 'rec') beginPhase('effort', null);
  else beginPhase('free', null);
  $('setup').classList.add('hidden'); $('live').classList.remove('hidden'); $('recDot').classList.remove('hidden');
  run.timer = setInterval(tick, 1000);
  navigator.wakeLock && navigator.wakeLock.request('screen').then((w) => wake = w).catch(() => {});
}
const cur = () => run && run.phases[run.phases.length - 1];
const now = () => (Date.now() - run.t0) / 1000;

function beginPhase(kind, dur, idx) {
  const t = now(), c = cur(); if (c) c.t1 = t;
  const P = run.params; let label = '—', load = null;
  if (kind === 'stage') { load = P.start + idx * P.inc; label = `${+load.toFixed(2)} ${P.unit}`; }
  run.phases.push({ kind, t0: t, t1: null, dur, idx, load, label });
  if (run.phases.length > 1) cue();
}
function nextPhase() {
  const c = cur(), P = run.params;
  if (c.kind === 'recovery') return stopRun();
  if (P.type === 'incr') {
    if (c.kind === 'rest') return beginPhase('stage', P.stage, 0);
    if (c.kind === 'stage') return beginPhase('stage', P.stage, c.idx + 1);
  }
}
function endEffort() { // pasar a recuperación
  const c = cur(); if (!c || c.kind === 'recovery' || c.kind === 'free') return;
  if (run.params.rec > 0) beginPhase('recovery', run.params.rec); else stopRun();
}

function tick() {
  const t = now(), c = cur();
  run.samples.push({ t: Math.round(t), hr: fresh(live.hr, live.hrT), fr: fresh(live.fr, live.frT) != null ? +live.fr.toFixed(1) : null });
  if (c.dur != null && t - c.t0 >= c.dur) nextPhase();
  if (!run) return;
  updateLive(); drawLive();
}
const NAMES = { rest: 'Reposo', stage: 'Esfuerzo', effort: 'Esfuerzo libre', recovery: 'Recuperación', free: 'Registro libre' };
function updateLive() {
  const c = cur(), t = now();
  $('phName').textContent = (c.kind === 'stage' ? `Etapa ${c.idx + 1}` : NAMES[c.kind]);
  $('phLoad').textContent = c.kind === 'stage' ? c.label : '';
  $('phTime').textContent = fmt(c.dur != null ? c.dur - (t - c.t0) : t - c.t0);
  $('phTot').textContent = c.dur != null ? 'restante · total ' + fmt(t) : 'total ' + fmt(t);
  const nb = $('nextBtn');
  if (c.kind === 'rest') nb.textContent = 'Saltar reposo → empezar'; else if (c.kind === 'stage') nb.textContent = 'Terminar esfuerzo → recuperar';
  else if (c.kind === 'effort') nb.textContent = 'Terminar esfuerzo → recuperar'; else if (c.kind === 'recovery') nb.textContent = 'Terminar recuperación'; else nb.textContent = 'Marcar evento';
  nb.disabled = c.kind === 'free';
}
const phaseColors = { rest: 'rgba(255,255,255,.04)', stage: 'rgba(255,184,77,.07)', effort: 'rgba(255,184,77,.09)', recovery: 'rgba(61,220,151,.08)', free: 'rgba(0,0,0,0)' };
function seriesOf(samples) { // media móvil de 5 s solo para dibujar
  const sm = (k) => samples.map((s, i) => { const v = samples.slice(Math.max(0, i - 2), i + 3).map((q) => q[k]).filter((x) => x != null); return [s.t, s[k] == null || !v.length ? null : v.reduce((a, b) => a + b, 0) / v.length]; });
  return [{ pts: sm('hr'), color: '#ff6b70', side: 'l' }, { pts: sm('fr'), color: '#4cc9f0', side: 'r' }];
}
const bandsOf = (phases, tEnd) => phases.map((p) => ({ t0: p.t0, t1: p.t1 ?? tEnd, color: phaseColors[p.kind] }));
function drawLive() { if (!run) return; drawChart($('liveChart'), { tmax: Math.ceil((now() + 10) / 30) * 30, series: seriesOf(run.samples), bands: bandsOf(run.phases, now()) }); }

$('startBtn').onclick = startRun;
$('nextBtn').onclick = () => { const c = cur(); if (c.kind === 'rest') nextPhase(); else if (c.kind === 'recovery') stopRun(); else endEffort(); };
$('stopBtn').onclick = async () => { if (await confirmDlg('¿Detener y guardar la prueba?')) stopRun(); };

async function stopRun() {
  if (!run) return;
  clearInterval(run.timer); const c = cur(); if (c && c.t1 == null) c.t1 = now();
  const S = { id: run.id, created: run.created, name: run.name, type: run.type, params: run.params, phases: run.phases, samples: run.samples, rr: run.rr, sim: run.sim, devices: run.devices };
  run = null; wake && wake.release && wake.release(); wake = null;
  $('live').classList.add('hidden'); $('setup').classList.remove('hidden'); $('recDot').classList.add('hidden');
  if (S.samples.length < 10) { alertDlg('Registro demasiado corto, no se guardó.'); return; }
  S.result = analyze(S);
  await DB.saveSession(S); showTab('hist'); openDetail(S.id);
}

// ---------- historial ----------
const TYPE_N = { incr: 'Test incremental', rec: 'Recuperación', free: 'Registro libre' };
async function renderHist() {
  $('detail').classList.add('hidden'); $('histList').classList.remove('hidden');
  const list = await DB.listSessions();
  $('histList').innerHTML = list.length ? list.map((s) => `<div class="item" data-id="${s.id}"><div><b>${TYPE_N[s.type] || s.type}</b>${s.sim ? '<span class="tag">SIM</span>' : ''}<small>${new Date(s.created).toLocaleString()}${s.name ? ' · ' + s.name : ''}</small></div><div style="text-align:right"><small>${fmt(s.samples.length)}</small><small>${s.result?.vt1 ? 'VT1 ' + r0(s.result.vt1.hr) + ' · VT2 ' + r0(s.result.vt2.hr) : ''}</small></div></div>`).join('')
    : '<div class="card hint">Aún no hay pruebas guardadas.</div>';
  $('histList').querySelectorAll('.item').forEach((e) => e.onclick = () => openDetail(e.dataset.id));
}

const row = (a, b, c = '') => `<tr><td>${a}</td><td class="n">${b}</td><td class="n">${c}</td></tr>`;
const thr = (name, x) => x ? `<tr><td>${name} ${x.conf ? `<span class="badge ${x.conf}">${x.conf}</span>` : ''}</td><td class="n">${r0(x.hr)} lpm</td><td class="n">${r1(x.fr)} /min${x.load && x.load !== '—' ? ' · ' + x.load : ''}</td></tr>` : '';

async function openDetail(id) {
  const S = await DB.getSession(id); if (!S) return;
  S.result = analyze(S); const R = S.result;
  $('histList').classList.add('hidden'); const d = $('detail'); d.classList.remove('hidden');
  let h = `<div class="row"><button id="back">← Volver</button><span class="state">${new Date(S.created).toLocaleString()}${S.sim ? ' · SIMULADO' : ''}</span></div>
  <div class="card"><h2>${TYPE_N[S.type]}${S.name ? ' · ' + S.name : ''}</h2><canvas id="dChart"></canvas>
  <div class="hint">FC (rojo, eje izq.) · FR (azul, eje der.) · VT1/VT2 = quiebres de FR · HRVT = DFA-a1</div></div>`;
  (R.warnings || []).forEach((w) => h += `<div class="warnl">⚠ ${w}</div>`);
  h += `<div class="card"><h2>Resumen</h2><table>${row('FC máx (suavizada)', r0(R.hrmax) + ' lpm')}${row('FR máx', r0(R.frmax) + ' /min')}${row('FC reposo', r0(R.hrrest) + ' lpm')}</table></div>`;
  if (R.vt1 || R.hrdp || R.hrvt1) {
    h += `<div class="card"><h2>Umbrales</h2><table><tr><th></th><th class="n">FC</th><th class="n">FR · carga</th></tr>
      ${thr('VT1 (1.er quiebre FR)', R.vt1)}${thr('VT2 / RCP (2.º quiebre FR)', R.vt2)}${thr('Deflexión FC', R.hrdp)}${thr('HRVT1 (DFA-a1 = 0.75)', R.hrvt1)}${thr('HRVT2 (DFA-a1 = 0.50)', R.hrvt2)}</table>
      <div class="hint">Sin gases no se mide VO₂/VCO₂: los umbrales de FR son una estimación (válidos para guiar entrenamiento; no sustituyen una prueba de laboratorio).</div></div>`;
  }
  if (R.zones) h += `<div class="card"><h2>Zonas de FC <small class="state">(fuente: ${R.zones.src})</small></h2>
    <div class="zone z1"><span>Z1 · Suave</span><b>&lt; ${R.zones.z1[1]}</b></div>
    <div class="zone z2"><span>Z2 · Umbral</span><b>${R.zones.z2[0]} – ${R.zones.z2[1]}</b></div>
    <div class="zone z3"><span>Z3 · Intenso</span><b>&gt; ${R.zones.z3[0]}</b></div></div>`;
  if (R.stages && R.stages.length) h += `<div class="card"><h2>Etapas</h2><table><tr><th>Carga</th><th class="n">FC</th><th class="n">FR</th></tr>${R.stages.map((s) => row(s.label, r0(s.hr), r1(s.fr))).join('')}</table><div class="hint">Medias de los últimos 30 s de cada etapa.</div></div>`;
  if (R.recovery) { const q = R.recovery;
    h += `<div class="card"><h2>Recuperación ${q.rating ? `<span class="badge">${q.rating}</span>` : ''}</h2><table>
      <tr><th></th><th class="n">FC</th><th class="n">FR</th></tr>
      ${row('Pico', r0(q.hrpeak), r1(q.frpeak))}
      ${[60, 120, 180, 300].filter((t) => q.hrr[t] != null || (q.fr && q.fr[t] != null)).map((t) => row(`a ${t / 60} min`, q.hrr[t] != null ? '−' + r0(q.hrr[t]) : '—', q.fr && q.fr[t] != null ? r1(q.fr[t]) : '—')).join('')}
      ${q.tau ? row('Constante τ (FC)', r0(q.tau) + ' s') : ''}${q.frT50 != null ? row('FR: mitad del exceso', q.frT50 + ' s') : ''}</table>
      <div class="hint">HRR1 = caída de FC en el 1.er minuto (&lt;12 lpm suele indicar recuperación lenta; &gt;25 buena, referencias orientativas).</div></div>`;
  }
  h += `<div class="actions"><button id="xCsv">Exportar CSV</button><button id="xJson">Exportar JSON</button><button id="xDel" class="danger" style="flex:0">Borrar</button></div>`;
  d.innerHTML = h;
  $('back').onclick = renderHist;
  const tEnd = S.samples.length ? S.samples[S.samples.length - 1].t : 60;
  const marks = [['vt1', 'VT1', '#ffd166', 0], ['vt2', 'VT2', '#ff9f43', 0], ['hrvt1', 'DFA.75', '#b794f6', 1], ['hrvt2', 'DFA.5', '#b794f6', 1]]
    .filter((m) => R[m[0]]).map((m) => ({ t: R[m[0]].t, label: m[1], color: m[2], row: m[3] }));
  const series = seriesOf(S.samples);
  requestAnimationFrame(() => drawChart($('dChart'), { tmax: tEnd, series, bands: bandsOf(S.phases, tEnd), marks }));
  $('xCsv').onclick = () => download(`prueba-${S.id}.csv`, toCsv(S), 'text/csv');
  $('xJson').onclick = () => download(`prueba-${S.id}.json`, JSON.stringify(S), 'application/json');
  $('xDel').onclick = async () => { if (await confirmDlg('¿Borrar esta prueba?')) { await DB.deleteSession(S.id); renderHist(); } };
}
function toCsv(S) {
  const ph = (t) => S.phases.find((p) => t >= p.t0 && t < (p.t1 ?? 1e9));
  return 't_s,fc_lpm,fr_rpm,fase,carga\n' + S.samples.map((s) => { const p = ph(s.t); return [s.t, s.hr ?? '', s.fr ?? '', p ? p.kind : '', p && p.load != null ? p.load : ''].join(','); }).join('\n')
    + '\n\nrr_t_s,rr_ms\n' + S.rr.map((r) => r.join(',')).join('\n');
}
function download(name, txt, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }

window.addEventListener('resize', () => { if (run) drawLive(); });
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
