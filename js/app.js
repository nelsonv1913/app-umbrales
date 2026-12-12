import { BleLink, bleSupported, explore } from './ble.js';
import { Simulator } from './sim.js';
import * as DB from './store.js';
import { analyze } from './analysis.js';
import { drawChart, drawTrend } from './chart.js';
import { RespRate } from './resp.js';
import { $, fmt, r0, r1, esc, icon, cssv, alertDlg, confirmDlg } from './ui.js';
import { MODES, FIELDS, protocolsFor, protoById, loadLabel, loadSub } from './protocols.js';
import { age, tanaka, hrmaxOf, ZONES, zoneText, zoneIdx, zonesTable, pace, lapTime, vo2est, cooperVO2, bmi } from './physio.js';

const jget = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch (e) { return d; } };
const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sin almacenamiento */ } };
const dstr = (ms) => new Date(ms).toLocaleDateString('es', { day: '2-digit', month: 'short', year: 'numeric' });
const dtstr = (ms) => new Date(ms).toLocaleString('es', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

// ================= pestañas =================
const NAV = { ath: ['users', 'Atletas'], dev: ['bluetooth', 'Sensores'], test: ['activity', 'Prueba'], hist: ['chart', 'Historial'] };
document.querySelectorAll('#nav button').forEach((b) => { const [i, t] = NAV[b.dataset.tab]; b.innerHTML = icon(i, 22) + '<span>' + t + '</span>'; b.onclick = () => showTab(b.dataset.tab); });
$('logo').innerHTML = icon('activity', 18); $('icHr').innerHTML = icon('heart', 22); $('icFr').innerHTML = icon('wind', 22);
// ---- tema claro (A «Clínico claro») / oscuro ----
let redrawFn = null;
function applyTheme(t) {
  document.documentElement.dataset.theme = t; jset('theme', t);
  $('themeBtn').innerHTML = icon(t === 'dark' ? 'sun' : 'moon', 18);
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = t === 'dark' ? '#0a0e17' : '#f3f5f8';
}
applyTheme(jget('theme', 'light'));
$('themeBtn').onclick = () => { applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); if (run) drawLive(); if (redrawFn) redrawFn(); };
function showTab(t) {
  redrawFn = null;
  document.querySelectorAll('#nav button').forEach((x) => x.classList.toggle('active', x.dataset.tab === t));
  document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x.id === 'tab-' + t));
  window.scrollTo(0, 0);
  if (t === 'ath') renderAthList();
  if (t === 'hist') renderHist();
  if (t === 'test') { if (run) drawLive(); else renderSetup(); }
}
$('whoBtn').onclick = () => showTab('ath');

// ================= estado en vivo =================
const live = { hr: null, fr: null, hrT: 0, frT: 0 };
const fresh = (v, t) => (v != null && Date.now() - t < 6000) ? v : null;
let run = null;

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

// ================= Chaski (configuración) =================
const CK = 'chaskiCfg';
const PRESETS = {
  chaski: { service: '0a407777-7a47-ed82-1806-137b8e67d94e', char: '0a4077aa-7a47-ed82-1806-137b8e67d94e', format: 'uintle', offset: 0, scale: 1, mode: 'notify', interp: 'raw', namePrefix: '' },
  nus: { service: '6e400001-b5a3-f393-e0a9-e50e24dcca9e', char: '6e400003-b5a3-f393-e0a9-e50e24dcca9e', format: 'ascii', offset: 0, scale: 1, mode: 'notify', interp: 'direct', namePrefix: '' },
};
const cfgEls = { namePrefix: 'cName', service: 'cSvc', char: 'cChr', format: 'cFmt', offset: 'cOff', scale: 'cScale', mode: 'cMode', interp: 'cInterp' };
const getCfg = () => Object.fromEntries(Object.entries(cfgEls).map(([k, id]) => [k, $(id).value.trim()]));
const setCfg = (c) => Object.entries(cfgEls).forEach(([k, id]) => { if (c[k] != null) $(id).value = c[k]; });
setCfg({ ...PRESETS.chaski, ...jget(CK, {}) });
Object.values(cfgEls).forEach((id) => $(id).addEventListener('change', () => jset(CK, getCfg())));
$('cPreset').onchange = (e) => { const p = PRESETS[e.target.value]; if (p) { setCfg(p); jset(CK, getCfg()); } };

// explorar servicio
let stopExp = null; const expRows = {};
const EXP_TXT = 'Explorar servicio (descubrir característica)';
function renderExp() {
  $('expOut').innerHTML = Object.entries(expRows).map(([u, r]) => `<div class="item" style="display:block;cursor:default"><b style="font-size:11px;word-break:break-all">${esc(u)}</b><small>${esc(r.props.join(', '))}</small><small>${esc(r.hex || '—')}</small><button class="sm" data-u="${esc(u)}" style="margin-top:6px">Usar esta</button></div>`).join('')
    + (stopExp ? '<div class="hint">Respira con el Chaski puesto: la característica cuyos bytes cambian es la buena. Se desconecta solo a los 90 s.</div>' : '');
  $('expOut').querySelectorAll('button[data-u]').forEach((b) => b.onclick = () => { $('cChr').value = b.dataset.u; jset(CK, getCfg()); if (stopExp) stopExp(); stopExp = null; $('expBtn').textContent = EXP_TXT; alertDlg('Característica guardada. Ajusta formato y byte según lo visto y conecta.'); });
}
$('expBtn').onclick = async () => {
  if (stopExp) { stopExp(); stopExp = null; $('expBtn').textContent = EXP_TXT; return; }
  const svc = $('cSvc').value.trim(); if (!svc) return alertDlg('Falta el UUID del servicio');
  for (const k in expRows) delete expRows[k];
  try {
    stopExp = await explore(svc, $('cName').value.trim(), (u, props, hex) => { expRows[u] = { props, hex: hex || (expRows[u] && expRows[u].hex) }; renderExp(); });
    $('expBtn').textContent = 'Detener exploración'; renderExp();
    setTimeout(() => { if (stopExp) { stopExp(); stopExp = null; $('expBtn').textContent = EXP_TXT; } }, 90000);
  } catch (e) { stopExp = null; if (e.name !== 'NotFoundError') alertDlg('No se pudo explorar: ' + e.message); }
};

// ================= enlaces BLE =================
const rawBuf = [];
const state = (id) => (txt, ok) => { const el = $(id); el.textContent = txt; el.classList.toggle('ok', ok); };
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

// ================= simulador =================
const sim = new Simulator(onHR, onFR, () => run ? run.intensity() : 0);
$('simChk').onchange = (e) => {
  if (e.target.checked) { hrLink.disconnect(); frLink.disconnect(); $('hrBtn').textContent = $('frBtn').textContent = 'Conectar'; sim.start(); $('hrState').textContent = $('frState').textContent = 'simulado'; }
  else { sim.stop(); live.hr = live.fr = null; $('hrState').textContent = $('frState').textContent = 'desconectado'; }
};

// ================= atletas =================
let ATH = [], activeId = jget('activeAthlete', null);
const active = () => ATH.find((a) => a.id === activeId) || null;
const initials = (n) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
const avColor = (n) => { let h = 0; for (const c of n) h = (h * 31 + c.charCodeAt(0)) % 360; return `hsl(${h} 55% 42%)`; };
const avatar = (a, cls = '') => `<span class="av ${cls}" style="background:${avColor(a.name)}">${esc(initials(a.name))}</span>`;
const sexTxt = (s) => s === 'F' ? 'Mujer' : s === 'M' ? 'Hombre' : '';
const metaTxt = (a) => [age(a.dob) != null ? age(a.dob) + ' años' : '', sexTxt(a.sex), a.weight ? a.weight + ' kg' : ''].filter(Boolean).join(' · ') || 'Sin datos';
async function loadAth() {
  ATH = (await DB.athletes.all()).sort((a, b) => a.name.localeCompare(b.name));
  if (activeId && !active()) activeId = null;
  renderWho();
}
function renderWho() {
  const a = active();
  $('whoAv').textContent = a ? initials(a.name) : '?'; $('whoAv').style.background = a ? avColor(a.name) : '#2a3550';
  $('whoName').textContent = a ? a.name : 'Sin atleta';
}
const setActive = (id) => { activeId = id; jset('activeAthlete', id); renderWho(); };
const snapshot = (a) => ({ name: a.name, dob: a.dob, sex: a.sex, weight: +a.weight || null, height: +a.height || null, hrmax: +a.hrmax || null, hrrest: +a.hrrest || null, age: age(a.dob) });
const emptyBlock = (ic, t, s) => `<div class="empty">${icon(ic, 40)}<div><b>${t}</b></div><div class="hint">${s}</div></div>`;

async function renderAthList() {
  await loadAth(); $('athView').classList.add('hidden'); const L = $('athList'); L.classList.remove('hidden');
  const sess = await DB.sessions.all(); const cnt = {}; sess.forEach((s) => { cnt[s.athleteId] = (cnt[s.athleteId] || 0) + 1; });
  L.innerHTML = `<div class="pagehead"><h1>Atletas</h1><button id="newAth" class="primary sm">${icon('plus', 16)} Nuevo</button></div>`
    + (ATH.length ? ATH.map((a) => `<div class="item" data-id="${a.id}">${avatar(a)}<div class="mid"><b>${esc(a.name)}${a.id === activeId ? '<span class="pill">activo</span>' : ''}</b><small>${esc(metaTxt(a))}</small></div><div class="r"><b style="color:var(--tx)">${cnt[a.id] || 0}</b>pruebas</div></div>`).join('')
      : emptyBlock('users', 'Aún no hay atletas', 'Crea el primer perfil para empezar a registrar pruebas.'));
  $('newAth').onclick = () => athleteForm(null);
  L.querySelectorAll('.item').forEach((e) => e.onclick = () => showAthlete(e.dataset.id));
}

function athleteForm(a) {
  const v = a || {}; $('athList').classList.add('hidden'); const V = $('athView'); V.classList.remove('hidden');
  const inp = (id, label, val, extra = '') => `<label>${label}<input id="${id}" value="${esc(val ?? '')}" ${extra}></label>`;
  V.innerHTML = `<div class="pagehead"><button id="back" class="sm">${icon('back', 16)} Atrás</button><h1>${a ? 'Editar atleta' : 'Nuevo atleta'}</h1></div>
  <div class="card">${inp('fN', 'Nombre completo', v.name, 'autocomplete="off"')}
    <div class="grid2">${inp('fDob', 'Fecha de nacimiento', v.dob, 'type="date"')}
      <label>Sexo<select id="fSex"><option value="">—</option><option value="M" ${v.sex === 'M' ? 'selected' : ''}>Hombre</option><option value="F" ${v.sex === 'F' ? 'selected' : ''}>Mujer</option></select></label>
      ${inp('fW', 'Peso (kg)', v.weight, 'type="number" step="0.1" inputmode="decimal"')}${inp('fH', 'Talla (cm)', v.height, 'type="number" step="1" inputmode="numeric"')}
      ${inp('fMax', 'FCmáx conocida (lpm)', v.hrmax, 'type="number" inputmode="numeric" placeholder="opcional"')}${inp('fRest', 'FC reposo (lpm)', v.hrrest, 'type="number" inputmode="numeric" placeholder="opcional"')}</div>
    <label>Deporte, objetivo y notas<textarea id="fNotes">${esc(v.notes || '')}</textarea></label>
    <div class="hint">Si no pones la FCmáx se usa la fórmula de Tanaka (208 − 0,7 × edad) hasta que una prueba la mida.</div>
    <button id="saveAth" class="primary wide">Guardar</button></div>`;
  $('back').onclick = () => a ? showAthlete(a.id) : renderAthList();
  $('saveAth').onclick = async () => {
    const name = $('fN').value.trim(); if (!name) return alertDlg('Escribe el nombre del atleta.');
    const n = (id) => { const x = parseFloat($(id).value); return isFinite(x) && x > 0 ? x : null; };
    const o = { ...(a || {}), id: a ? a.id : 'A' + Date.now(), created: a ? a.created : Date.now(), name, dob: $('fDob').value || null, sex: $('fSex').value, weight: n('fW'), height: n('fH'), hrmax: n('fMax'), hrrest: n('fRest'), notes: $('fNotes').value.trim() };
    await DB.athletes.save(o); await loadAth(); if (!activeId) setActive(o.id); showAthlete(o.id);
  };
}

async function showAthlete(id) {
  await loadAth(); const a = ATH.find((x) => x.id === id); if (!a) return renderAthList();
  $('athList').classList.add('hidden'); const V = $('athView'); V.classList.remove('hidden');
  const ag = age(a.dob), hm = hrmaxOf(a), est = !(+a.hrmax), im = bmi(+a.weight, +a.height);
  const sess = (await DB.sessions.all()).filter((s) => s.athleteId === id).sort((x, y) => y.created - x.created);
  const res = (s) => { try { return s.result || analyze(s); } catch (e) { return {}; } };
  const inc = sess.filter((s) => s.type === 'incr').reverse().map((s) => ({ s, r: res(s) }));
  const ptsOf = (f) => inc.filter((x) => f(x.r)).map((x) => [x.s.created, f(x.r)]);
  const hrv = sess.filter((s) => s.type === 'hrv').reverse().map((s) => [s.created, res(s).hrv?.rmssd]).filter((p) => p[1]);
  const zt = zonesTable(hm, +a.hrrest || null);
  V.innerHTML = `<div class="pagehead"><button id="back" class="sm">${icon('back', 16)} Atletas</button><button id="edit" class="sm">${icon('edit', 14)} Editar</button></div>
  <div class="card" style="display:flex;gap:14px;align-items:center">${avatar(a, 'lg')}<div style="min-width:0"><h2 style="font-size:20px">${esc(a.name)}</h2><div class="hint" style="margin:2px 0">${esc(metaTxt(a))}</div>${a.notes ? `<div class="hint" style="color:var(--tx)">${esc(a.notes)}</div>` : ''}</div></div>
  <div class="actions"><button id="useAth" class="primary">${a.id === activeId ? 'Atleta activo ✓' : 'Usar para pruebas'}</button><button id="goTest">${icon('play', 16)} Nueva prueba</button></div>
  <div class="tiles"><div class="tile"><small>Peso</small><b>${a.weight ? r1(a.weight) : '—'}</b><i>kg</i></div><div class="tile"><small>Talla</small><b>${a.height ? r0(a.height) : '—'}</b><i>cm</i></div><div class="tile"><small>IMC</small><b>${im ? r1(im) : '—'}</b></div>
    <div class="tile"><small>FCmáx ${est ? '(estim.)' : ''}</small><b>${r0(hm)}</b><i>lpm</i></div><div class="tile"><small>FC reposo</small><b>${a.hrrest ? r0(a.hrrest) : '—'}</b><i>lpm</i></div><div class="tile"><small>Pruebas</small><b>${sess.length}</b></div></div>
  <div class="card"><h2>Zonas de FC</h2><div class="hint">${a.hrrest ? 'Método Karvonen (reserva de FC)' : 'Porcentaje de la FCmáx'}</div>${zt.map((z) => `<div class="zone" style="border-color:${z.c};background:${z.c}22"><span>${z.n} · ${z.name}</span><b>${z.a} – ${z.b}</b></div>`).join('')}</div>
  <div class="card"><h2>Progreso de umbrales</h2>${ptsOf((r) => r.vt1?.hr).length >= 1 ? '<canvas id="tr1" style="height:190px"></canvas><div class="hint">FC en VT1 y VT2 de cada test incremental. Si suben con carga igual o mayor, mejora la forma aeróbica.</div>' : '<div class="hint">Aún no hay tests incrementales con umbrales para este atleta.</div>'}
  ${hrv.length >= 2 ? '<h3>HRV en reposo (RMSSD, ms)</h3><canvas id="tr2" style="height:150px"></canvas>' : ''}</div>
  <div class="label">Pruebas de ${esc(a.name.split(' ')[0])}</div>
  ${sess.length ? sess.map(itemHtml).join('') : '<div class="hint">Sin pruebas todavía.</div>'}
  <div class="actions"><button id="aSum">${icon('download', 16)} Resumen CSV</button><button id="aBak">${icon('download', 16)} Respaldo JSON</button></div>
  <button id="delAth" class="ghost wide">${icon('trash', 16)} Eliminar atleta</button>`;
  $('aSum').onclick = () => exportSummary(a.id); $('aBak').onclick = () => exportBackup(a.id);
  $('back').onclick = renderAthList; $('edit').onclick = () => athleteForm(a);
  $('useAth').onclick = () => { setActive(a.id); showAthlete(a.id); };
  $('goTest').onclick = () => { setActive(a.id); showTab('test'); };
  $('delAth').onclick = async () => { if (await confirmDlg(`¿Eliminar a ${a.name}? Sus pruebas se conservan en el historial.`)) { await DB.athletes.del(a.id); await loadAth(); renderAthList(); } };
  V.querySelectorAll('.item').forEach((e) => e.onclick = () => { showTab('hist'); openDetail(e.dataset.id); });
  const drawTr = () => {
    if ($('tr1')) drawTrend($('tr1'), { series: [{ label: 'VT1', color: '#d97706', pts: ptsOf((r) => r.vt1?.hr) }, { label: 'VT2', color: '#c2410c', pts: ptsOf((r) => r.vt2?.hr) }].filter((s) => s.pts.length) });
    if ($('tr2')) drawTrend($('tr2'), { series: [{ label: 'RMSSD', color: '#0f9d8f', pts: hrv }] });
  };
  redrawFn = drawTr; requestAnimationFrame(drawTr);
}

// ================= configuración de la prueba =================
let sel = jget('sel', { mode: 'treadmill', proto: 'tm-step' }); const pvals = jget('pvals', {});
const curProto = () => protoById(sel.proto);
const getVals = (p) => ({ ...p.p, ...(pvals[p.id] || {}) });

function renderSetup() {
  const a = active();
  $('setupAth').innerHTML = a
    ? `<div class="athbar">${avatar(a)}<div><b>${esc(a.name)}</b><small>${esc(metaTxt(a))} · FCmáx ${hrmaxOf(a)}</small></div><button class="sm" id="chgAth">Cambiar</button></div>`
    : `<div class="athbar empty"><div><b>Sin atleta seleccionado</b><small>Elige o crea un atleta para guardar la prueba.</small></div><button class="sm" id="chgAth">Elegir</button></div>`;
  $('chgAth').onclick = () => showTab('ath');
  $('modeSeg').innerHTML = Object.entries(MODES).map(([k, m]) => `<button data-m="${k}" class="${sel.mode === k ? 'on' : ''}">${icon(m.icon, 24)}${m.name}</button>`).join('');
  $('modeSeg').querySelectorAll('button').forEach((b) => b.onclick = () => { sel.mode = b.dataset.m; jset('sel', sel); renderSetup(); });
  const list = protocolsFor(sel.mode); if (!list.find((p) => p.id === sel.proto)) sel.proto = list[0].id;
  $('protoList').innerHTML = list.map((p) => `<button class="proto ${p.id === sel.proto ? 'on' : ''}" data-p="${p.id}"><b>${esc(p.name)}${p.peak ? `<span class="tagr">${p.peak}</span>` : ''}</b><span>${esc(p.desc)}</span></button>`).join('');
  $('protoList').querySelectorAll('button').forEach((b) => b.onclick = () => { sel.proto = b.dataset.p; jset('sel', sel); renderSetup(); });
  renderParams();
}
function renderParams() {
  const p = curProto(), v = getVals(p), unit = MODES[sel.mode].unit;
  $('paramCard').classList.toggle('hidden', !p.fields.length);
  $('paramForm').innerHTML = p.fields.map((f) => { const F = FIELDS[f]; const lb = (f === 'start' || f === 'inc') ? `${F.label} (${unit})` : F.label;
    return `<label>${lb}<input data-f="${f}" type="number" inputmode="decimal" step="${F.step}" ${F.min != null ? `min="${F.min}"` : ''} value="${v[f]}"></label>`; }).join('');
  $('paramForm').querySelectorAll('input').forEach((i) => i.oninput = () => { pvals[p.id] = { ...(pvals[p.id] || {}), [i.dataset.f]: parseFloat(i.value) }; jset('pvals', pvals); planPreview(); });
  planPreview();
}
function readParams() {
  const p = curProto(), P = { ...p.p, ...getVals(p) }; const n = (x) => (isFinite(+x) ? +x : 0);
  return { type: p.type, mode: sel.mode, protoId: p.id, protoName: p.name, unit: MODES[sel.mode].unit, rest: n(P.rest) * 60, stage: n(P.stage) * 60, start: n(P.start), inc: n(P.inc), grade: n(P.grade), cad: n(P.cad), lap: n(P.lap), rec: n(P.rec) * 60, dur: n(P.dur) * 60, interval: p.interval || null, thr: p.thr !== false };
}
function planPreview() {
  const P = readParams(); let t = '';
  if (P.type === 'incr') {
    const loads = [0, 1, 2, 3, 4].map((i) => +(P.start + i * P.inc).toFixed(2));
    t = `Cargas: ${loads.join(' → ')} ${P.unit} … cada ${+(P.stage / 60).toFixed(2)} min hasta el agotamiento. Reposo ${P.rest / 60} min · recuperación ${P.rec / 60} min.`;
    if (P.interval) t += ` Cada etapa: ${P.interval.work} s corriendo + ${P.interval.rest} s de pausa (lanzaderas de ${P.lap} m: ${P.lap} m cada ${lapTime(P.start, P.lap)} a ${P.start} km/h).`;
    else if (P.lap && P.mode === 'field') t += ` Pista de ${P.lap} m: ${lapTime(P.start, P.lap)} por vuelta a ${P.start} km/h.`;
  } else if (P.type === 'tt') t = `Esfuerzo máximo de ${P.dur / 60} min y luego ${P.rec / 60} min de recuperación. Al guardar podrás anotar ${P.mode === 'bike' ? 'la potencia media' : 'la distancia recorrida'}.`;
  else if (P.type === 'hrv') t = `${P.dur / 60} min acostado, en silencio y sin hablar. Mejor por la mañana.`;
  else if (P.type === 'rec') t = `Haz el esfuerzo que quieras; toca «Terminar esfuerzo» y quédate quieto ${P.rec / 60} min.`;
  else t = 'Graba FC y FR hasta que detengas la prueba.';
  $('planPrev').textContent = t;
}
$('startBtn').onclick = () => startRun();
$('csBtn').onclick = () => showCS();

// ================= motor de prueba =================
let wake = null, audioCtx = null;
function cue() {
  if (!$('pBeep').checked) return;
  try { navigator.vibrate && navigator.vibrate([200, 80, 200]);
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain(); o.frequency.value = 880; g.gain.value = .15; o.connect(g); g.connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + .25); } catch (e) { /* sin audio */ }
}
const cur = () => run && run.phases[run.phases.length - 1];
const now = () => (Date.now() - run.t0) / 1000;
const NAMES = { rest: 'Reposo', stage: 'Esfuerzo', effort: 'Esfuerzo máximo', recovery: 'Recuperación', free: 'Registro libre' };
const HINTS = { rest: 'Relájate y respira normal', recovery: 'Quédate quieto y respira normal', effort: '', free: '' };

async function startRun() {
  const A = active();
  if (!A) { await alertDlg('Primero elige o crea un atleta en la pestaña «Atletas».'); return showTab('ath'); }
  const hrOk = fresh(live.hr, live.hrT) != null, frOk = fresh(live.fr, live.frT) != null;
  if (!hrOk && !frOk) { $('startMsg').textContent = 'No hay datos de ningún sensor. Conéctalos en «Sensores» o activa el simulador.'; return; }
  $('startMsg').textContent = !hrOk ? 'Aviso: sin FC.' : !frOk ? 'Aviso: sin FR (no se calcularán umbrales ventilatorios).' : '';
  const P = readParams();
  if (P.type === 'incr' && (!(P.stage > 0) || !(P.inc > 0) || !(P.start > 0))) return alertDlg('Revisa la carga inicial, el incremento y la duración de etapa.');
  const hmax = hrmaxOf(A);
  run = { id: 'S' + Date.now(), created: Date.now(), t0: Date.now(), name: $('pName').value.trim(), athleteId: A.id, athlete: snapshot(A), hmax, mode: P.mode, protoId: P.protoId, protoName: P.protoName,
    type: P.type, params: P, phases: [], samples: [], rr: [], sim: !!sim.timer, devices: { hr: hrLink.name || null, fr: frLink.name || null }, meta: {} };
  run.intensity = () => { const c = cur(); if (!c) return 0; if (c.kind === 'stage') return Math.min(1, (c.idx + 1) / 12); if (c.kind === 'effort') return Math.min(1, (Date.now() - run.t0 - c.t0 * 1000) / 600000 + .3); return 0; };
  if (P.type === 'incr') P.rest > 0 ? beginPhase('rest', P.rest) : beginPhase('stage', P.stage, 0);
  else if (P.type === 'tt') beginPhase('effort', P.dur);
  else if (P.type === 'hrv') beginPhase('rest', P.dur);
  else if (P.type === 'rec') beginPhase('effort', null);
  else beginPhase('free', null);
  $('setup').classList.add('hidden'); $('live').classList.remove('hidden'); $('recDot').classList.remove('hidden');
  $('zBar').innerHTML = ZONES.map((z) => `<i style="background:${z.c};color:${z.c}"></i>`).join('');
  window.scrollTo(0, 0); run.timer = setInterval(tick, 1000); updateLive(); drawLive();
  navigator.wakeLock && navigator.wakeLock.request('screen').then((w) => { wake = w; }).catch(() => {});
}
function beginPhase(kind, dur, idx) {
  const t = now(), c = cur(); if (c) c.t1 = t;
  const P = run.params; let label = '—', load = null, sub = '';
  if (kind === 'stage') { load = +(P.start + idx * P.inc).toFixed(3); label = loadLabel(P.mode, load, P); sub = loadSub(P.mode, load, P); }
  run.phases.push({ kind, t0: t, t1: null, dur, idx, load, label, sub }); run.lastWork = null;
  if (run.phases.length > 1) cue();
}
function nextPhase() {
  const c = cur(), P = run.params;
  if (c.kind === 'recovery') return stopRun();
  if (P.type === 'incr') { if (c.kind === 'rest') return beginPhase('stage', P.stage, 0); if (c.kind === 'stage') return beginPhase('stage', P.stage, c.idx + 1); }
  if (P.type === 'tt' && c.kind === 'effort') return P.rec > 0 ? beginPhase('recovery', P.rec) : stopRun();
  if (P.type === 'hrv') return stopRun();
}
function endEffort() {
  const c = cur(); if (!c || c.kind === 'recovery' || c.kind === 'free' || c.kind === 'rest') return;
  run.params.rec > 0 ? beginPhase('recovery', run.params.rec) : stopRun();
}
function tick() {
  const t = now(), c = cur();
  run.samples.push({ t: Math.round(t), hr: fresh(live.hr, live.hrT), fr: fresh(live.fr, live.frT) != null ? +live.fr.toFixed(1) : null });
  if (c.dur != null && t - c.t0 >= c.dur) nextPhase();
  if (!run) return;
  const iv = run.params.interval, cc = cur();
  if (iv && cc.kind === 'stage') { const w = ((t - cc.t0) % (iv.work + iv.rest)) < iv.work; if (run.lastWork !== null && run.lastWork !== w) cue(); run.lastWork = w; }
  updateLive(); drawLive();
}
function updateLive() {
  const c = cur(), t = now(), P = run.params;
  $('phName').textContent = c.kind === 'stage' ? `Etapa ${c.idx + 1}` : NAMES[c.kind];
  let sub = HINTS[c.kind] || '';
  if (P.interval && c.kind === 'stage') { const w = (t - c.t0) % (P.interval.work + P.interval.rest); sub = w < P.interval.work ? `CORRE · ${Math.ceil(P.interval.work - w)} s` : `PAUSA · ${Math.ceil(P.interval.work + P.interval.rest - w)} s`; }
  $('phSub').textContent = sub;
  $('phLoad').innerHTML = c.kind === 'stage' ? `${esc(c.label)}${c.sub ? `<small>${esc(c.sub)}</small>` : ''}` : (c.kind === 'effort' && P.type === 'tt' ? 'Máximo esfuerzo' : c.kind === 'rest' ? 'Reposo' : c.kind === 'recovery' ? 'Quieto' : '');
  $('phTime').textContent = fmt(c.dur != null ? c.dur - (t - c.t0) : t - c.t0);
  $('phTot').textContent = c.dur != null ? 'restante · total ' + fmt(t) : 'total ' + fmt(t);
  $('phBar').style.width = c.dur != null ? Math.min(100, (t - c.t0) / c.dur * 100) + '%' : '0';
  $('phNext').innerHTML = c.kind === 'stage' ? `Siguiente: <b>${esc(loadLabel(P.mode, P.start + (c.idx + 1) * P.inc, P))}</b>` : c.kind === 'rest' && P.type === 'incr' ? `Primera etapa: <b>${esc(loadLabel(P.mode, P.start, P))}</b>` : '';
  const nb = $('nextBtn');
  nb.textContent = c.kind === 'rest' ? (P.type === 'hrv' ? 'Terminar registro' : 'Saltar reposo') : c.kind === 'recovery' ? 'Terminar recuperación' : c.kind === 'free' ? '—' : (P.rec > 0 ? 'Terminar esfuerzo → recuperar' : 'Terminar esfuerzo');
  nb.disabled = c.kind === 'free';
}
const phaseColor = (k) => ({ rest: cssv('--bandRest'), stage: cssv('--bandStage'), effort: cssv('--bandStage'), recovery: cssv('--bandRec'), free: 'rgba(0,0,0,0)' }[k]);
function seriesOf(samples) {
  const sm = (k) => samples.map((s, i) => { const v = samples.slice(Math.max(0, i - 2), i + 3).map((q) => q[k]).filter((x) => x != null); return [s.t, s[k] == null || !v.length ? null : v.reduce((a, b) => a + b, 0) / v.length]; });
  return [{ pts: sm('hr'), color: cssv('--hr'), side: 'l' }, { pts: sm('fr'), color: cssv('--fr'), side: 'r' }];
}
const bandsOf = (phases, tEnd) => phases.map((p) => ({ t0: p.t0, t1: p.t1 ?? tEnd, color: phaseColor(p.kind) }));
function drawLive() { if (!run) return; drawChart($('liveChart'), { tmax: Math.ceil((now() + 10) / 30) * 30, series: seriesOf(run.samples), bands: bandsOf(run.phases, now()) }); }

$('nextBtn').onclick = () => { const c = cur(); if (c.kind === 'rest') { run.params.type === 'hrv' ? stopRun() : nextPhase(); } else if (c.kind === 'recovery') stopRun(); else endEffort(); };
$('stopBtn').onclick = async () => { if (await confirmDlg('¿Detener y guardar la prueba?')) stopRun(); };

async function stopRun() {
  if (!run) return;
  clearInterval(run.timer); const c = cur(); if (c && c.t1 == null) c.t1 = now();
  const S = { id: run.id, created: run.created, name: run.name, athleteId: run.athleteId, athlete: run.athlete, mode: run.mode, protoId: run.protoId, protoName: run.protoName, type: run.type, params: run.params, phases: run.phases, samples: run.samples, rr: run.rr, sim: run.sim, devices: run.devices, meta: {}, notes: '' };
  run = null; wake && wake.release && wake.release(); wake = null;
  $('live').classList.add('hidden'); $('setup').classList.remove('hidden'); $('recDot').classList.add('hidden');
  if (S.samples.length < 10) { alertDlg('Registro demasiado corto, no se guardó.'); renderSetup(); return; }
  S.result = analyze(S);
  await DB.sessions.save(S); showTab('hist'); openDetail(S.id);
}

// live: lecturas y zona
setInterval(() => {
  const h = fresh(live.hr, live.hrT), f = fresh(live.fr, live.frT);
  $('hrVal').textContent = h == null ? '--' : Math.round(h); $('frVal').textContent = f == null ? '--' : f.toFixed(1);
  $('lHr').textContent = $('hrVal').textContent; $('lFr').textContent = $('frVal').textContent;
  if (run && h != null) {
    const zi = zoneIdx(h, run.hmax), z = ZONES[zi];
    $('zChip').textContent = z ? `${z.n} · ${z.name}` : 'Reposo'; $('zChip').style.color = z ? zoneText(z) : 'var(--mut)'; $('zChip').style.background = z ? z.c + '22' : 'var(--s3)';
    $('zBar').querySelectorAll('i').forEach((el, i) => el.classList.toggle('on', i === zi));
    $('pctChip').textContent = Math.round(100 * h / run.hmax) + ' % FCmáx';
  } else if (run) { $('zChip').textContent = '—'; $('pctChip').textContent = ''; }
}, 500);

// ================= historial =================
const TYPE_N = { incr: 'Test incremental', rec: 'Recuperación', free: 'Registro libre', hrv: 'HRV en reposo', tt: 'Contrarreloj', cs: 'Velocidad crítica' };
const modeIcon = (s) => s.type === 'hrv' ? 'moon' : s.type === 'cs' ? 'flame' : (MODES[s.mode] || { icon: 'activity' }).icon;
function summary(s) {
  const r = s.result || {}, m = s.meta || {};
  if (s.type === 'cs') return m.kind === 'bike' ? `CP ${r0(m.cs)} W` : `CS ${r1(m.cs * 3.6)} km/h`;
  if (s.type === 'hrv') return r.hrv ? `RMSSD ${r0(r.hrv.rmssd)} ms` : '';
  if (s.type === 'tt') return m.dist ? `${r0(m.dist)} m` : m.power ? `${r0(m.power)} W` : '';
  if (r.vt1 && r.vt2) return `VT1 ${r0(r.vt1.hr)} · VT2 ${r0(r.vt2.hr)}`;
  if (r.peak) return `Máx ${r1(r.peak.interp)}`;
  return '';
}
function itemHtml(s) {
  const nm = s.athlete ? s.athlete.name : '—';
  return `<div class="item" data-id="${s.id}"><span class="mi">${icon(modeIcon(s), 20)}</span><div class="mid"><b>${esc(s.protoName || TYPE_N[s.type] || s.type)}${s.sim ? '<span class="tag">SIM</span>' : ''}</b><small>${esc(nm)} · ${dtstr(s.created)}${s.name ? ' · ' + esc(s.name) : ''}</small></div><div class="r">${s.samples && s.samples.length ? fmt(s.samples.length) + '<br>' : ''}${esc(summary(s))}</div></div>`;
}
async function renderHist() {
  $('detail').classList.add('hidden'); const L = $('histList'); L.classList.remove('hidden'); await loadAth();
  const filt = jget('histFilter', 'all'); const all = (await DB.sessions.all()).sort((a, b) => b.created - a.created);
  const list = filt === 'all' ? all : all.filter((s) => s.athleteId === filt);
  L.innerHTML = `<div class="pagehead"><h1>Historial</h1></div>
  <select id="hFilt"><option value="all">Todos los atletas</option>${ATH.map((a) => `<option value="${a.id}" ${filt === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>
  <div class="card"><h2>Exportar</h2><div class="hint">Tabla resumen (una fila por prueba) para Excel o Google Sheets, y respaldo completo para guardar o pasar a otro celular.</div>
    <div class="actions" style="margin:8px 0 0"><button id="exSum">${icon('download', 16)} Resumen CSV</button><button id="exBak">${icon('download', 16)} Respaldo JSON</button><button id="exImp">Importar respaldo</button></div>
    <input type="file" id="impFile" accept=".json,application/json" class="hidden"></div>`
    + (list.length ? list.map(itemHtml).join('') : emptyBlock('chart', 'Aún no hay pruebas', 'Cuando guardes una prueba aparecerá aquí.'));
  $('hFilt').onchange = (e) => { jset('histFilter', e.target.value); renderHist(); };
  $('exSum').onclick = () => exportSummary(filt); $('exBak').onclick = () => exportBackup(filt);
  $('exImp').onclick = () => $('impFile').click(); $('impFile').onchange = (e) => importBackup(e.target);
  L.querySelectorAll('.item').forEach((e) => e.onclick = () => openDetail(e.dataset.id));
}

const tile = (l, v, u = '') => `<div class="tile"><small>${l}</small><b>${v}</b>${u ? `<i>${u}</i>` : ''}</div>`;
const delta = (a, b, unit, higherBetter = true) => { if (a == null || b == null) return ''; const d = a - b; if (Math.abs(d) < 0.05) return '<span class="delta">=</span>'; const good = higherBetter ? d > 0 : d < 0; return `<span class="delta ${good ? 'up' : 'dn'}">${d > 0 ? '+' : ''}${Math.abs(d) < 10 ? r1(d) : r0(d)} ${unit}</span>`; };

function thrBlock(name, x, S, hm, color) {
  if (!x) return '';
  const v = vo2est(S.mode, x.loadNum, S.athlete && S.athlete.weight, S.params && S.params.grade);
  const ld = x.load && x.load !== '—' ? ' · ' + esc(x.load) : '';
  return `<div class="thr" style="border-color:${color}"><h3>${name}${ld}${x.conf ? ` <span class="badge ${x.conf}">${x.conf}</span>` : ''}</h3>
    <div class="tiles t4">${tile('FC', r0(x.hr), 'lpm')}${tile('%FCmáx', x.hr ? r0(100 * x.hr / hm) : '—', '%')}${tile('FR', r1(x.fr), '/min')}${tile('VO₂ est.', v ? r1(v) : '—')}</div></div>`;
}

async function openDetail(id) {
  const S = await DB.sessions.get(id); if (!S) return;
  $('histList').classList.add('hidden'); const d = $('detail'); d.classList.remove('hidden'); window.scrollTo(0, 0);
  const A = S.athlete || {}, proto = protoById(S.protoId) || {};
  const head = `<div class="pagehead"><button id="back" class="sm">${icon('back', 16)} Volver</button><span class="state">${dtstr(S.created)}${S.sim ? ' · SIMULADO' : ''}</span></div>
    <div class="card" style="padding-bottom:12px"><h2 style="font-size:19px">${esc(S.protoName || TYPE_N[S.type])}</h2><div class="hint" style="margin:3px 0 0">${esc(A.name || '—')}${A.age ? ' · ' + A.age + ' años' : ''}${A.weight ? ' · ' + A.weight + ' kg' : ''}${S.name ? ' · ' + esc(S.name) : ''}${S.devices && S.devices.fr ? ' · ' + esc(S.devices.fr) : ''}</div>`;
  if (S.type === 'cs') { d.innerHTML = head + csDetail(S) + `</div><div class="actions"><button id="xShare" class="primary">${icon('download', 16)} Compartir</button><button id="xDel" class="danger">${icon('trash', 16)} Borrar</button></div>`; $('back').onclick = renderHist; $('xDel').onclick = () => delSession(S); $('xShare').onclick = () => shareSession(S, {}); return; }

  S.result = analyze(S); const R = S.result;
  const hm = +A.hrmax || R.hrmax || tanaka(A.age) || 190, hmSrc = +A.hrmax ? 'definida' : R.hrmax ? 'observada' : 'estimada (Tanaka)';
  let h = head + '</div>';
  if (S.samples.length) h += `<div class="card"><canvas id="dChart"></canvas><div class="hint">FC (rojo, izq.) · FR (azul, der.)${R.vt1 ? ' · líneas: VT1/VT2 (FR) y DFA-α1' : ''}</div></div>`;
  (R.warnings || []).forEach((w) => { h += `<div class="warnl">⚠ ${esc(w)}</div>`; });

  if (S.type === 'hrv' && R.hrv) {
    const q = R.hrv;
    const prev = (await DB.sessions.all()).filter((x) => x.type === 'hrv' && x.athleteId === S.athleteId && x.created < S.created).sort((a, b) => b.created - a.created).slice(0, 7).map((x) => analyze(x).hrv?.rmssd).filter(Boolean);
    const base = prev.length ? prev.reduce((a, b) => a + b, 0) / prev.length : null;
    h += `<div class="card"><h2>HRV en reposo</h2><div class="tiles">${tile('RMSSD', r0(q.rmssd), 'ms')}${tile('ln RMSSD', r1(q.lnrmssd))}${tile('SDNN', r0(q.sdnn), 'ms')}${tile('pNN50', r1(q.pnn50), '%')}${tile('FC reposo', r0(q.hr), 'lpm')}${tile('FR reposo', r1(R.frmean), '/min')}</div>
      ${base ? `<div class="hint">Frente al promedio de tus últimas ${prev.length} mediciones (${r0(base)} ms): ${delta(q.rmssd, base, 'ms')} (${r0(100 * (q.rmssd - base) / base)} %). Una caída sostenida suele indicar fatiga o estrés acumulado.</div>` : '<div class="hint">Repite esta prueba cada mañana en las mismas condiciones para tener tu línea base.</div>'}</div>`;
  }

  if (S.type === 'tt') h += ttCard(S);

  if (S.type === 'incr') {
    h += `<div class="card"><h2>Resumen</h2><div class="tiles">${tile('FCmáx obs.', r0(R.hrmax), 'lpm')}${tile('FRmáx', r0(R.frmax), '/min')}${tile('FC reposo', r0(R.hrrest), 'lpm')}</div>
      <div class="hint">FCmáx de referencia para zonas: <b>${r0(hm)}</b> lpm (${hmSrc})${A.age ? ` · Tanaka: ${tanaka(A.age)}` : ''}.</div></div>`;
    if (R.peak) {
      const pk = proto.peak || 'Carga máx.', val = pk === 'VIFT' ? R.peak.completed : R.peak.interp, bike = S.mode === 'bike';
      let vo = proto.vo2 === 'leger' ? 5.857 * val - 19.458 : proto.vo2 === 'x3.5' ? 3.5 * val : vo2est(S.mode, val, A.weight, S.params.grade);
      h += `<div class="card"><h2>${pk === 'VAM' || pk === 'VIFT' || pk === 'Vmáx' ? 'Velocidad máxima' : 'Potencia máxima'} · ${pk}</h2><div class="tiles">${tile(pk, bike ? r0(val) : r1(val), bike ? 'W' : 'km/h')}${bike ? tile('W/kg', A.weight ? r1(val / A.weight) : '—') : tile('Ritmo', pace(val), 'min/km')}${tile('VO₂ est.', vo ? r1(vo) : '—', 'ml/kg/min')}</div>
        <div class="hint">${pk === 'VIFT' ? 'Velocidad de la última etapa completada (30-15 IFT).' : 'Última etapa completada más la fracción de la etapa en curso.'} Última etapa: ${esc(R.peak.lastLabel)}${R.peak.partial ? ' (incompleta)' : ''}. VO₂ estimado con ecuaciones ${proto.vo2 === 'leger' ? 'de Léger' : 'ACSM'}; es orientativo.</div></div>`;
    }
    if (R.vt1 || R.hrdp || R.hrvt1) {
      h += `<div class="card"><h2>Umbrales</h2>${thrBlock('VT1', R.vt1, S, hm, '#d97706')}${thrBlock('VT2 / RCP', R.vt2, S, hm, '#c2410c')}${thrBlock('Deflexión de FC', R.hrdp, S, hm, '#d6334a')}${thrBlock('HRVT1 (DFA-α1 = 0,75)', R.hrvt1, S, hm, '#7c4dcc')}${thrBlock('HRVT2 (DFA-α1 = 0,50)', R.hrvt2, S, hm, '#7c4dcc')}
        <div class="hint">VT1/VT2 son los quiebres de la FR; sin gases (VO₂/VCO₂) son estimaciones útiles para entrenar, no sustituyen un test de laboratorio.</div></div>`;
      // comparación con el test anterior
      const prevS = (await DB.sessions.all()).filter((x) => x.type === 'incr' && x.athleteId === S.athleteId && x.mode === S.mode && x.created < S.created && x.params && x.params.thr !== false).sort((a, b) => b.created - a.created)[0];
      if (prevS) {
        const P = analyze(prevS);
        if (P.vt1 && R.vt1) h += `<div class="card"><h2>Frente al test anterior <span class="state">(${dstr(prevS.created)})</span></h2><table>
          <tr><th></th><th class="n">Antes</th><th class="n">Ahora</th><th class="n">Cambio</th></tr>
          <tr><td>FC en VT1</td><td class="n">${r0(P.vt1.hr)}</td><td class="n">${r0(R.vt1.hr)}</td><td class="n">${delta(R.vt1.hr, P.vt1.hr, 'lpm', false)}</td></tr>
          <tr><td>Carga en VT1</td><td class="n">${r1(P.vt1.loadNum)}</td><td class="n">${r1(R.vt1.loadNum)}</td><td class="n">${delta(R.vt1.loadNum, P.vt1.loadNum, S.mode === 'bike' ? 'W' : 'km/h')}</td></tr>
          ${P.vt2 && R.vt2 ? `<tr><td>FC en VT2</td><td class="n">${r0(P.vt2.hr)}</td><td class="n">${r0(R.vt2.hr)}</td><td class="n">${delta(R.vt2.hr, P.vt2.hr, 'lpm', false)}</td></tr><tr><td>Carga en VT2</td><td class="n">${r1(P.vt2.loadNum)}</td><td class="n">${r1(R.vt2.loadNum)}</td><td class="n">${delta(R.vt2.loadNum, P.vt2.loadNum, S.mode === 'bike' ? 'W' : 'km/h')}</td></tr>` : ''}
          </table><div class="hint">Mejora aeróbica = más carga en el mismo umbral (o misma carga con menor FC).</div></div>`;
      }
    }
    if (R.zones) h += `<div class="card"><h2>Zonas por umbrales <span class="state">(fuente: ${esc(R.zones.src)})</span></h2>
      <div class="zone" style="border-color:#34d399;background:#34d39922"><span>Z1 · Suave</span><b>&lt; ${R.zones.z1[1]}</b></div>
      <div class="zone" style="border-color:#fbbf24;background:#fbbf2422"><span>Z2 · Umbral</span><b>${R.zones.z2[0]} – ${R.zones.z2[1]}</b></div>
      <div class="zone" style="border-color:#f43f5e;background:#f43f5e22"><span>Z3 · Intenso</span><b>&gt; ${R.zones.z3[0]}</b></div></div>`;
  }
  if (S.type !== 'hrv' && S.type !== 'cs') {
    const zt = zonesTable(hm, +A.hrrest || null);
    h += `<div class="card"><h2>Zonas de FC (5)</h2><div class="hint">${A.hrrest ? 'Karvonen' : '% FCmáx'} · FCmáx ${r0(hm)} lpm</div>${zt.map((z) => `<div class="zone" style="border-color:${z.c};background:${z.c}22"><span>${z.n} · ${z.name}</span><b>${z.a} – ${z.b}</b></div>`).join('')}</div>`;
  }
  if (R.stages && R.stages.length) h += `<div class="card"><h2>Etapas</h2><table><tr><th>Carga</th><th class="n">FC</th><th class="n">FR</th></tr>${R.stages.map((s) => `<tr><td>${esc(s.label)}</td><td class="n">${r0(s.hr)}</td><td class="n">${r1(s.fr)}</td></tr>`).join('')}</table><div class="hint">Medias de los últimos 30 s de cada etapa.</div></div>`;
  if (R.recovery) {
    const q = R.recovery;
    h += `<div class="card"><h2>Recuperación ${q.rating ? `<span class="badge">${q.rating}</span>` : ''}</h2><table><tr><th></th><th class="n">FC</th><th class="n">FR</th></tr>
      <tr><td>Pico</td><td class="n">${r0(q.hrpeak)}</td><td class="n">${r1(q.frpeak)}</td></tr>
      ${[60, 120, 180, 300].filter((t) => q.hrr[t] != null || (q.fr && q.fr[t] != null)).map((t) => `<tr><td>a ${t / 60} min</td><td class="n">${q.hrr[t] != null ? '−' + r0(q.hrr[t]) : '—'}</td><td class="n">${q.fr && q.fr[t] != null ? r1(q.fr[t]) : '—'}</td></tr>`).join('')}
      ${q.tau ? `<tr><td>Constante τ (FC)</td><td class="n">${r0(q.tau)} s</td><td></td></tr>` : ''}${q.frT50 != null ? `<tr><td>FR: mitad del exceso</td><td></td><td class="n">${q.frT50} s</td></tr>` : ''}</table>
      <div class="hint">HRR1 = caída de FC en el 1.er minuto (&lt; 12 lpm suele indicar recuperación lenta; &gt; 25 buena; referencias orientativas).</div></div>`;
  }
  h += `<div class="card"><h2>Notas del entrenador</h2><textarea id="nNotes" placeholder="Sensaciones, condiciones, observaciones…">${esc(S.notes || '')}</textarea><button id="saveNotes" class="sm" style="margin-top:8px">Guardar nota</button></div>
    <div class="actions"><button id="xShare" class="primary">${icon('download', 16)} Compartir informe</button><button id="xPrint">${icon('print', 16)} Imprimir / PDF</button><button id="xCsv">${icon('download', 16)} CSV</button><button id="xJson">${icon('download', 16)} JSON</button><button id="xDel" class="danger">${icon('trash', 16)} Borrar</button></div>`;
  d.innerHTML = h;
  $('back').onclick = renderHist;
  $('xPrint').onclick = () => window.print(); $('xShare').onclick = () => shareSession(S, R);
  $('xCsv').onclick = () => download(`prueba-${S.id}.csv`, toCsv(S), 'text/csv');
  $('xJson').onclick = () => download(`prueba-${S.id}.json`, JSON.stringify(S), 'application/json');
  $('xDel').onclick = () => delSession(S);
  $('saveNotes').onclick = async () => { S.notes = $('nNotes').value; await DB.sessions.save(S); alertDlg('Nota guardada.'); };
  if ($('dChart')) {
    const tEnd = S.samples.length ? S.samples[S.samples.length - 1].t : 60;
    const marks = [['vt1', 'VT1', '#d97706', 0], ['vt2', 'VT2', '#c2410c', 0], ['hrvt1', 'DFA.75', '#7c4dcc', 1], ['hrvt2', 'DFA.5', '#7c4dcc', 1]].filter((m) => R[m[0]]).map((m) => ({ t: R[m[0]].t, label: m[1], color: m[2], row: m[3] }));
    const drawD = () => drawChart($('dChart'), { tmax: tEnd, series: seriesOf(S.samples), bands: bandsOf(S.phases, tEnd), marks });
    redrawFn = drawD; requestAnimationFrame(drawD);
  }
  const ttb = $('ttSave'); if (ttb) ttb.onclick = async () => { const v = parseFloat($('ttVal').value); if (!(v > 0)) return alertDlg('Escribe un valor válido.'); S.meta = { ...(S.meta || {}), [S.mode === 'bike' ? 'power' : 'dist']: v }; await DB.sessions.save(S); openDetail(S.id); };
}
async function delSession(S) { if (await confirmDlg('¿Borrar esta prueba?')) { await DB.sessions.del(S.id); renderHist(); } }

// contrarreloj: Cooper, test de 6 min, FTP 20
function ttCard(S) {
  const bike = S.mode === 'bike', m = S.meta || {}, mins = (S.params.dur || 0) / 60, A = S.athlete || {};
  let body = `<label>${bike ? 'Potencia media del esfuerzo (W)' : 'Distancia recorrida (m)'}<input id="ttVal" type="number" inputmode="decimal" value="${(bike ? m.power : m.dist) ?? ''}"></label><button id="ttSave" class="sm" style="margin-top:8px">Calcular y guardar</button>`;
  if (bike && m.power) body += `<div class="tiles t2" style="margin-top:12px">${tile('FTP (95 %)', r0(m.power * .95), 'W')}${tile('W/kg', A.weight ? r1(m.power * .95 / A.weight) : '—')}</div>`;
  if (!bike && m.dist) {
    const v = m.dist / 1000 / (mins / 60), vo = Math.abs(mins - 12) < .1 ? cooperVO2(m.dist) : null;
    body += `<div class="tiles" style="margin-top:12px">${tile('Vel. media', r1(v), 'km/h')}${tile('Ritmo', pace(v), 'min/km')}${tile(vo ? 'VO₂máx Cooper' : (mins <= 7 ? 'VAM ≈' : 'VO₂ est.'), vo ? r1(vo) : (mins <= 7 ? r1(v) : r1(vo2est('field', v, null, 0))), vo ? 'ml/kg/min' : (mins <= 7 ? 'km/h' : 'ml/kg/min'))}</div>`;
  }
  return `<div class="card"><h2>Resultado del esfuerzo de ${mins} min</h2>${body}</div>`;
}

function toCsv(S) {
  const ph = (t) => S.phases.find((p) => t >= p.t0 && t < (p.t1 ?? 1e9));
  const A = S.athlete || {};
  return `atleta,${(A.name || '').replace(/,/g, ' ')}\nprotocolo,${(S.protoName || S.type || '').replace(/,/g, ' ')}\nfecha,${new Date(S.created).toISOString()}\n\n`
    + 't_s,fc_lpm,fr_rpm,fase,carga\n' + S.samples.map((s) => { const p = ph(s.t); return [s.t, s.hr ?? '', s.fr ?? '', p ? p.kind : '', p && p.load != null ? p.load : ''].join(','); }).join('\n')
    + '\n\nrr_t_s,rr_ms\n' + S.rr.map((r) => r.join(',')).join('\n');
}
function download(name, txt, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }

// ================= exportar / respaldo / compartir =================
const csvCell = (v) => { if (v == null || v === '') return ''; const t = String(typeof v === 'number' ? +v.toFixed(2) : v); return /[",\n;]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
const resOf = (S) => { try { return analyze(S); } catch (e) { return {}; } };
const SUM_COLS = ['fecha', 'atleta', 'edad', 'sexo', 'peso_kg', 'modalidad', 'protocolo', 'nota', 'simulado', 'duracion_s', 'fcmax_obs', 'frmax_obs', 'fc_reposo',
  'vt1_fc', 'vt1_carga', 'vt1_fr', 'vt2_fc', 'vt2_carga', 'vt2_fr', 'hrvt1_fc', 'hrvt2_fc', 'carga_max', 'hrr_1min', 'tau_fc_s', 'rmssd_ms', 'sdnn_ms', 'cs_o_cp', 'dprime_o_wprime', 'distancia_m', 'potencia_media_w', 'notas_entrenador'];
function summaryRow(S) {
  const r = resOf(S), A = S.athlete || {}, m = S.meta || {}, q = r.recovery || {};
  return [new Date(S.created).toISOString().slice(0, 16).replace('T', ' '), A.name, A.age, A.sex, A.weight, (MODES[S.mode] || {}).name || '', S.protoName || S.type, S.name, S.sim ? 'si' : '', S.samples ? S.samples.length : '',
    r.hrmax, r.frmax, r.hrrest, r.vt1 && r.vt1.hr, r.vt1 && r.vt1.loadNum, r.vt1 && r.vt1.fr, r.vt2 && r.vt2.hr, r.vt2 && r.vt2.loadNum, r.vt2 && r.vt2.fr, r.hrvt1 && r.hrvt1.hr, r.hrvt2 && r.hrvt2.hr,
    r.peak && r.peak.interp, q.hrr && q.hrr[60], q.tau, r.hrv && r.hrv.rmssd, r.hrv && r.hrv.sdnn, S.type === 'cs' ? (m.kind === 'bike' ? m.cs : m.cs * 3.6) : '', S.type === 'cs' ? m.dprime : '', m.dist, m.power, S.notes];
}
const summaryCsv = (list) => SUM_COLS.join(',') + '\n' + list.map((x) => summaryRow(x).map(csvCell).join(',')).join('\n');
const slug = (t) => String(t || 'todos').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
async function exportSummary(athleteId) {
  let list = (await DB.sessions.all()).sort((a, b) => a.created - b.created); if (athleteId && athleteId !== 'all') list = list.filter((x) => x.athleteId === athleteId);
  if (!list.length) return alertDlg('No hay pruebas para exportar.');
  const nm = athleteId && athleteId !== 'all' ? slug((list[0].athlete || {}).name) : 'todos';
  download(`umbrales-resumen-${nm}.csv`, '\ufeff' + summaryCsv(list), 'text/csv');
}
async function exportBackup(athleteId) {
  let ath = await DB.athletes.all(), ses = await DB.sessions.all();
  if (athleteId && athleteId !== 'all') { ath = ath.filter((a) => a.id === athleteId); ses = ses.filter((x) => x.athleteId === athleteId); }
  const nm = athleteId && athleteId !== 'all' && ath[0] ? slug(ath[0].name) : 'completo';
  download(`umbrales-respaldo-${nm}-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ app: 'umbrales', version: 2, exported: Date.now(), athletes: ath, sessions: ses }), 'application/json');
}
function importBackup(input) {
  const f = input.files && input.files[0]; if (!f) return;
  const rd = new FileReader();
  rd.onload = async () => {
    try {
      const d = JSON.parse(rd.result); if (d.app !== 'umbrales' || !Array.isArray(d.sessions)) throw new Error('formato');
      if (!(await confirmDlg(`Se importarán ${(d.athletes || []).length} atletas y ${d.sessions.length} pruebas. Lo existente con el mismo ID se actualiza. ¿Continuar?`))) return;
      for (const a of d.athletes || []) await DB.athletes.save(a);
      for (const x of d.sessions) await DB.sessions.save(x);
      await loadAth(); await alertDlg('Respaldo importado.'); renderHist();
    } catch (e) { alertDlg('El archivo no es un respaldo válido de Umbrales.'); }
    input.value = '';
  };
  rd.readAsText(f);
}
function reportText(S, R) {
  const A = S.athlete || {}, L = [`Umbrales · ${A.name || ''}`, `${S.protoName || TYPE_N[S.type]} · ${dstr(S.created)}${S.sim ? ' (simulado)' : ''}`];
  if (R.hrmax) L.push(`FCmáx observada: ${r0(R.hrmax)} lpm`);
  if (R.peak) L.push(`${(protoById(S.protoId) || {}).peak || 'Carga máx.'}: ${S.mode === 'bike' ? r0(R.peak.interp) + ' W' : r1(R.peak.interp) + ' km/h'}`);
  if (R.vt1) L.push(`VT1: ${r0(R.vt1.hr)} lpm · ${R.vt1.load || ''}`);
  if (R.vt2) L.push(`VT2: ${r0(R.vt2.hr)} lpm · ${R.vt2.load || ''}`);
  if (R.recovery && R.recovery.hrr && R.recovery.hrr[60] != null) L.push(`Recuperación FC 1 min: −${r0(R.recovery.hrr[60])} lpm`);
  if (R.hrv) L.push(`HRV: RMSSD ${r0(R.hrv.rmssd)} ms · FC ${r0(R.hrv.hr)} lpm`);
  if (S.type === 'cs' && S.meta) L.push(S.meta.kind === 'bike' ? `CP ${r0(S.meta.cs)} W · W′ ${r1(S.meta.dprime / 1000)} kJ` : `CS ${r1(S.meta.cs * 3.6)} km/h (${pace(S.meta.cs * 3.6)} min/km) · D′ ${r0(S.meta.dprime)} m`);
  if (S.notes) L.push('Nota: ' + S.notes);
  return L.join('\n');
}
async function shareSession(S, R) {
  const text = reportText(S, R), title = `Umbrales · ${(S.athlete || {}).name || ''}`;
  try {
    const file = S.samples && S.samples.length ? new File([toCsv(S)], `prueba-${S.id}.csv`, { type: 'text/csv' }) : null;
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ title, text, files: [file] });
    else if (navigator.share) await navigator.share({ title, text });
    else { await navigator.clipboard.writeText(text); await alertDlg('Informe copiado al portapapeles.'); }
  } catch (e) { if (e && e.name !== 'AbortError') { try { await navigator.clipboard.writeText(text); await alertDlg('Informe copiado al portapapeles.'); } catch (e2) { alertDlg(text); } } }
}

// ================= velocidad / potencia crítica =================
const parseTime = (s) => { s = String(s).trim().replace(',', '.'); if (!s) return null; if (s.includes(':')) { const [m, x] = s.split(':'); return (+m) * 60 + (+x || 0); } return (+s) * 60; };
function csFit(pts) { // y = a·t + b por mínimos cuadrados; devuelve pendiente, intercepto y R²
  const n = pts.length, mx = pts.reduce((s, p) => s + p[0], 0) / n, my = pts.reduce((s, p) => s + p[1], 0) / n;
  let sxy = 0, sxx = 0, syy = 0; pts.forEach(([x, y]) => { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2; });
  const a = sxy / sxx, b = my - a * mx; return { a, b, r2: syy ? (sxy * sxy) / (sxx * syy) : 1 };
}
function csDetail(S) {
  const m = S.meta || {}, bike = m.kind === 'bike';
  return `<div class="tiles">${bike ? tile('CP', r0(m.cs), 'W') + tile("W'", r1(m.dprime / 1000), 'kJ') + tile('CP/kg', S.athlete && S.athlete.weight ? r1(m.cs / S.athlete.weight) : '—')
    : tile('CS', r1(m.cs * 3.6), 'km/h') + tile('Ritmo', pace(m.cs * 3.6), 'min/km') + tile("D'", r0(m.dprime), 'm')}</div>
    <table style="margin-top:10px"><tr><th>Tiempo</th><th class="n">${bike ? 'Potencia' : 'Distancia'}</th></tr>${m.trials.map((t) => `<tr><td>${fmt(t.t)}</td><td class="n">${bike ? r0(t.v) + ' W' : r0(t.v) + ' m'}</td></tr>`).join('')}</table>
    <div class="hint">Ajuste lineal (R² = ${r1(m.r2 * 100) } %). ${bike ? 'CP = potencia sostenible sin deriva; W′ = reserva de trabajo por encima de CP.' : 'CS = velocidad crítica (frontera entre esfuerzo pesado y severo); D′ = distancia disponible por encima de CS.'}</div>`;
}
function showCS() {
  const V = $('csView'); $('setup').classList.add('hidden'); V.classList.remove('hidden');
  let kind = 'run';
  const draw = () => {
    V.innerHTML = `<div class="pagehead"><button id="csBack" class="sm">${icon('back', 16)} Atrás</button><h1>Vel. crítica</h1></div>
    <div class="seg" style="grid-template-columns:1fr 1fr"><button data-k="run" class="${kind === 'run' ? 'on' : ''}">${icon('flag', 22)}Carrera (distancia)</button><button data-k="bike" class="${kind === 'bike' ? 'on' : ''}">${icon('bike', 22)}Bicicleta (potencia)</button></div>
    <div class="card"><div class="hint">Ingresa 2 o 3 esfuerzos máximos de <b>2 a 20 min</b> (en días distintos, descansado). Ejemplo en carrera: 3 min, 7 min y 12 min.</div>
      ${[0, 1, 2].map((i) => `<div class="trow"><label>Esfuerzo ${i + 1} · tiempo (mm:ss)<input class="ct" inputmode="decimal" placeholder="${['3:00', '7:00', '12:00'][i]}"></label><label>${kind === 'bike' ? 'Potencia media (W)' : 'Distancia (m)'}<input class="cv" inputmode="decimal"></label></div>`).join('')}
      <button id="csCalc" class="primary wide">Calcular</button></div><div id="csRes"></div>`;
    $('csBack').onclick = () => { V.classList.add('hidden'); $('setup').classList.remove('hidden'); };
    V.querySelectorAll('.seg button').forEach((b) => b.onclick = () => { kind = b.dataset.k; draw(); });
    $('csCalc').onclick = async () => {
      const ts = [...V.querySelectorAll('.ct')].map((i) => parseTime(i.value)), vs = [...V.querySelectorAll('.cv')].map((i) => parseFloat(i.value));
      const trials = ts.map((t, i) => ({ t, v: vs[i] })).filter((x) => x.t > 0 && x.v > 0);
      if (trials.length < 2) return alertDlg('Necesitas al menos 2 esfuerzos con tiempo y valor.');
      const pts = trials.map((x) => [x.t, kind === 'bike' ? x.v * x.t : x.v]); const f = csFit(pts);
      if (!(f.a > 0)) return alertDlg('Los datos no son coherentes (más tiempo debería dar más distancia/trabajo). Revisa los valores.');
      const A = active(); const m = { kind, trials, cs: f.a, dprime: Math.max(0, f.b), r2: f.r2 };
      const warn = trials.some((x) => x.t < 120 || x.t > 1200) ? '<div class="warnl">⚠ Hay esfuerzos fuera de 2–20 min: el modelo pierde validez.</div>' : trials.length === 2 ? '<div class="hint">Con 2 puntos el ajuste es exacto; con 3 puedes comprobar la calidad (R²).</div>' : '';
      $('csRes').innerHTML = `<div class="card"><h2>Resultado</h2>${csDetail({ meta: m, athlete: A ? snapshot(A) : null })}${warn}
        ${A ? `<button id="csSave" class="primary wide">Guardar en historial de ${esc(A.name.split(' ')[0])}</button>` : '<div class="hint">Elige un atleta para guardar el resultado.</div>'}</div>`;
      const sb = $('csSave'); if (sb) sb.onclick = async () => {
        const S = { id: 'S' + Date.now(), created: Date.now(), name: '', athleteId: A.id, athlete: snapshot(A), mode: kind === 'bike' ? 'bike' : 'field', protoId: 'cs', protoName: kind === 'bike' ? 'Potencia crítica' : 'Velocidad crítica', type: 'cs', params: {}, phases: [], samples: [], rr: [], meta: m, notes: '' };
        await DB.sessions.save(S); V.classList.add('hidden'); $('setup').classList.remove('hidden'); showTab('hist'); openDetail(S.id);
      };
    };
  };
  draw();
}

window.addEventListener('resize', () => { if (run) drawLive(); });
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
loadAth().then(() => renderAthList());
