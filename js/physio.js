// Fisiología: edad, FCmáx, zonas, ritmo y estimación de VO2 (ecuaciones ACSM, solo orientativas).
export const age = (dob) => { if (!dob) return null; const d = new Date(dob), n = new Date(); let a = n.getFullYear() - d.getFullYear(); if (n < new Date(n.getFullYear(), d.getMonth(), d.getDate())) a--; return a >= 0 && a < 120 ? a : null; };
export const tanaka = (a) => a ? Math.round(208 - 0.7 * a) : null;
export const hrmaxOf = (ath) => (ath && (+ath.hrmax || tanaka(age(ath.dob)))) || 190;

export const ZONES = [
  { n: 'Z1', name: 'Recuperación', lo: .5, hi: .6, c: '#60a5fa', t: '#1e5fc0' },
  { n: 'Z2', name: 'Aeróbica base', lo: .6, hi: .7, c: '#34d399', t: '#0b7a4f' },
  { n: 'Z3', name: 'Tempo', lo: .7, hi: .8, c: '#fbbf24', t: '#8a5a12' },
  { n: 'Z4', name: 'Umbral', lo: .8, hi: .9, c: '#fb923c', t: '#b4510a' },
  { n: 'Z5', name: 'Máximo', lo: .9, hi: 1.01, c: '#f43f5e', t: '#b4203a' },
];
export const zoneText = (z) => (document.documentElement.dataset.theme === 'dark' ? z.c : z.t);
/** Zona 0–4 (o -1 si <50 %) por %FCmáx. */
export const zoneIdx = (hr, hrmax) => { const p = hr / hrmax; return p < .5 ? -1 : Math.min(4, ZONES.findIndex((z) => p < z.hi)); };
export function zonesTable(hrmax, hrrest) {
  return ZONES.map((z) => {
    const f = (p) => Math.round(hrrest ? hrrest + (hrmax - hrrest) * p : hrmax * p);
    return { ...z, a: f(z.lo), b: z.hi > 1 ? Math.round(hrmax) : f(z.hi) };
  });
}
export const pace = (kmh) => { if (!kmh || kmh <= 0) return '—'; const s = 3600 / kmh; return Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0'); };
export const lapTime = (kmh, m) => { if (!kmh || !m) return '—'; const s = m / (kmh / 3.6); return Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0'); };

/** VO2 estimado (ml/kg/min) para una carga estable. */
export function vo2est(mode, load, kg, grade = 0) {
  if (load == null || !isFinite(load)) return null;
  if (mode === 'bike') return kg ? 10.8 * load / kg + 7 : null;
  const s = load * 1000 / 60; // m/min
  return 0.2 * s + 0.9 * s * (grade / 100) + 3.5;
}
export const cooperVO2 = (meters) => (meters - 504.9) / 44.73;
export const bmi = (kg, cm) => kg && cm ? kg / (cm / 100) ** 2 : null;
