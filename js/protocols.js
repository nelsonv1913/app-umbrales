// Biblioteca de modalidades y protocolos de prueba.
import { pace, lapTime } from './physio.js';

export const MODES = {
  treadmill: { name: 'Trotadora', unit: 'km/h', icon: 'gauge' },
  bike: { name: 'Bicicleta', unit: 'W', icon: 'bike' },
  field: { name: 'Campo', unit: 'km/h', icon: 'flag' },
};

export const FIELDS = {
  rest: { label: 'Reposo inicial (min)', step: .5, min: 0 },
  stage: { label: 'Duración de etapa (min)', step: .5, min: .25 },
  start: { label: 'Carga inicial', step: 'any' },
  inc: { label: 'Incremento por etapa', step: 'any' },
  grade: { label: 'Inclinación (%)', step: .5, min: 0 },
  cad: { label: 'Cadencia objetivo (rpm)', step: 1, min: 0 },
  lap: { label: 'Largo de vuelta/pista (m)', step: 50, min: 0 },
  rec: { label: 'Recuperación (min)', step: .5, min: 0 },
  dur: { label: 'Duración (min)', step: .5, min: 1 },
};

export const PROTOCOLS = [
  // ---- Trotadora ----
  { id: 'tm-step', mode: 'treadmill', type: 'incr', name: "Escalonado 3'", desc: 'Etapas de 3 min con +1 km/h. El más fiable para detectar umbrales.', fields: ['rest', 'stage', 'start', 'inc', 'grade', 'rec'], p: { rest: 3, stage: 3, start: 8, inc: 1, grade: 1, rec: 5 } },
  { id: 'tm-ramp', mode: 'treadmill', type: 'incr', name: "Rampa 1' (VAM)", desc: '+0,5 km/h por minuto. Da umbrales y la velocidad aeróbica máxima (VAM).', fields: ['rest', 'stage', 'start', 'inc', 'grade', 'rec'], p: { rest: 3, stage: 1, start: 8, inc: .5, grade: 1, rec: 5 }, peak: 'VAM' },
  // ---- Bicicleta ----
  { id: 'bk-step', mode: 'bike', type: 'incr', name: "Escalonado 3'", desc: 'Etapas de 3 min con +25 W. Umbrales y potencia máxima.', fields: ['rest', 'stage', 'start', 'inc', 'cad', 'rec'], p: { rest: 3, stage: 3, start: 75, inc: 25, cad: 90, rec: 5 }, peak: 'Pmáx' },
  { id: 'bk-ramp', mode: 'bike', type: 'incr', name: "Rampa 1'", desc: '+15 W por minuto. Umbrales y Pmáx de rampa.', fields: ['rest', 'stage', 'start', 'inc', 'cad', 'rec'], p: { rest: 3, stage: 1, start: 50, inc: 15, cad: 90, rec: 5 }, peak: 'Pmáx' },
  { id: 'bk-ftp20', mode: 'bike', type: 'tt', name: 'FTP 20 min', desc: 'Esfuerzo máximo sostenido de 20 min; FTP ≈ 95 % de la potencia media.', fields: ['dur', 'rec'], p: { dur: 20, rec: 5 } },
  // ---- Campo ----
  { id: 'fd-umtt', mode: 'field', type: 'incr', name: 'VAM · UM-TT (Montreal)', desc: 'Pista, etapas de 2 min con +1 km/h desde 8. Mide la VAM (velocidad aeróbica máxima).', fields: ['rest', 'start', 'inc', 'lap', 'rec'], p: { rest: 3, stage: 2, start: 8, inc: 1, lap: 200, rec: 5 }, peak: 'VAM', vo2: 'x3.5' },
  { id: 'fd-leger', mode: 'field', type: 'incr', name: 'Léger 20 m (ida y vuelta)', desc: 'Cambios de 20 m al ritmo de la app; 8,5 km/h +0,5 por minuto. VAM y VO₂máx (Léger).', fields: ['rest', 'start', 'inc', 'rec'], p: { rest: 2, stage: 1, start: 8.5, inc: .5, lap: 20, rec: 5 }, peak: 'VAM', vo2: 'leger' },
  { id: 'fd-3015', mode: 'field', type: 'incr', name: '30-15 IFT (intermitente)', desc: '30 s corriendo / 15 s de pausa, lanzaderas de 40 m. 8 km/h +0,5 por etapa. Resultado: VIFT.', fields: ['rest', 'start', 'inc', 'rec'], p: { rest: 2, stage: .75, start: 8, inc: .5, lap: 40, rec: 5 }, interval: { work: 30, rest: 15 }, thr: false, peak: 'VIFT' },
  { id: 'fd-step', mode: 'field', type: 'incr', name: "Escalonado en pista 3'", desc: 'Velocidad fija por etapa; la app indica el tiempo por vuelta. Umbrales.', fields: ['rest', 'stage', 'start', 'inc', 'lap', 'rec'], p: { rest: 3, stage: 3, start: 8, inc: 1, lap: 400, rec: 5 }, peak: 'Vmáx' },
  { id: 'fd-cooper', mode: 'field', type: 'tt', name: 'Cooper 12 min', desc: 'Máxima distancia en 12 min. Estima el VO₂máx.', fields: ['dur', 'rec'], p: { dur: 12, rec: 5 } },
  { id: 'fd-mas6', mode: 'field', type: 'tt', name: 'Test de 6 min (VAM)', desc: 'Máxima distancia en 6 min; la velocidad media ≈ VAM.', fields: ['dur', 'rec'], p: { dur: 6, rec: 5 } },
  // ---- Cualquier modalidad ----
  { id: 'any-rec', mode: 'any', type: 'rec', name: 'Recuperación post-esfuerzo', desc: 'Esfuerzo libre; al terminar se mide la caída de FC y FR.', fields: ['rec'], p: { rec: 5 } },
  { id: 'any-hrv', mode: 'any', type: 'hrv', name: 'HRV en reposo', desc: 'Acostado y quieto 5 min: RMSSD, SDNN, FC y FR basales.', fields: ['dur'], p: { dur: 5 } },
  { id: 'any-free', mode: 'any', type: 'free', name: 'Registro libre', desc: 'Graba FC y FR sin protocolo.', fields: [], p: {} },
];
export const protocolsFor = (mode) => PROTOCOLS.filter((p) => p.mode === mode || p.mode === 'any');
export const protoById = (id) => PROTOCOLS.find((p) => p.id === id);

/** Etiqueta de una carga, p. ej. «12 km/h · 1%», «150 W», «12 km/h». */
export function loadLabel(mode, v, P) {
  v = +(+v).toFixed(2);
  if (mode === 'bike') return `${v} W`;
  if (mode === 'treadmill') return `${v} km/h${P.grade ? ' · ' + P.grade + '%' : ''}`;
  return `${v} km/h`;
}
export function loadSub(mode, v, P) {
  if (mode === 'bike') return P.cad ? `${P.cad} rpm objetivo` : '';
  if (mode === 'treadmill') return `${pace(v)} min/km`;
  return `${pace(v)} min/km` + (P.lap ? ` · ${P.lap} m en ${lapTime(v, P.lap)}` : '');
}
