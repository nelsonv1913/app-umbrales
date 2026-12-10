import { analyze } from '../js/analysis.js';
// Sesión sintética: 3' reposo, etapas de 1' (rampa), 12 etapas, 5' recuperación.
// Umbrales reales: I=0.4 (etapa ~5) y I=0.75 (etapa ~9).
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
const phases = [], samples = [], rr = [];
let t = 0, hr = 64, fr = 14, ar = 0;
const add = (kind, dur, I, label, load) => {
  phases.push({ kind, t0: t, t1: t + dur, label, load });
  for (let i = 0; i < dur; i++, t++) {
    hr += (62 + 120 * I - hr) * .06;
    fr += ((14 + 12 * Math.min(I, .4) + 26 * Math.min(Math.max(I - .4, 0), .35) + 75 * Math.max(I - .75, 0)) - fr) * .12;
    ar = .92 * ar + rnd() * 18;
    const r = 60000 / hr + (1 - I) * ar * 2 + I * rnd() * 15;
    rr.push([t, r]); samples.push({ t, hr: hr + rnd() * 2, fr: fr + rnd() * 2.5 });
  }
};
add('rest', 180, 0, '—');
for (let k = 0; k < 12; k++) add('stage', 60, (k + 1) / 12, `${8 + k * .5} km/h`, 8 + k * .5);
add('recovery', 300, 0, '—');
const R = analyze({ phases, samples, rr });
const f = (x) => x ? `t=${x.t.toFixed(0)}s carga=${x.load} FC=${x.hr?.toFixed(0)} FR=${x.fr?.toFixed(1)} conf=${x.conf || ''}` : '—';
console.log('Etapa real VT1: tras 0.4*12=4.8 etapas -> t≈', 180 + 4.8 * 60, ' VT2: 0.75*12=9 -> t≈', 180 + 9 * 60);
console.log('VT1', f(R.vt1)); console.log('VT2', f(R.vt2)); console.log('HRDP', f(R.hrdp));
console.log('HRVT1', f(R.hrvt1)); console.log('HRVT2', f(R.hrvt2));
console.log('HRmax', R.hrmax?.toFixed(0), 'FRmax', R.frmax?.toFixed(0), 'reposo', R.hrrest?.toFixed(0));
console.log('Recup', JSON.stringify(R.recovery, (k, v) => typeof v === 'number' ? +v.toFixed(1) : v));
console.log('DFA', R.dfa?.filter((_,i)=>i%4==0).map(p=>p[0].toFixed(0)+':'+p[1].toFixed(2)).join(' '));
console.log('Zonas', JSON.stringify(R.zones), 'avisos', R.warnings);
