// Simulador de FC/FR para probar la app sin sensores.
// intensity(): 0..1 según la fase actual.
export class Simulator {
  constructor(onHR, onFR, intensity) {
    this.onHR = onHR; this.onFR = onFR; this.intensity = intensity;
    this.hr = 64; this.fr = 14; this.ar = 0; this.timer = null; this.beatT = null;
  }
  start() {
    this.stop();
    let acc = 0;
    this.timer = setInterval(() => {
      const I = this.intensity();
      const hrT = 62 + 120 * I;
      const frT = 14 + 12 * Math.min(I, .4) + 26 * Math.min(Math.max(I - .4, 0), .35) + 75 * Math.max(I - .75, 0);
      this.hr += (hrT - this.hr) * 0.06;
      this.fr += (frT - this.fr) * 0.12;
      // RR: ruido correlacionado (parasimpático) que se vuelve blanco al subir la intensidad
      this.ar = 0.92 * this.ar + (Math.random() - .5) * 18;
      const white = (Math.random() - .5) * 30;
      const rr = 60000 / this.hr + (1 - I) * this.ar * 2 + I * white * .5;
      this.onHR({ hr: Math.round(this.hr + (Math.random() - .5) * 2), rr: [rr] });
      acc += 1;
      if (acc % 1 === 0) this.onFR(Math.max(6, this.fr + (Math.random() - .5) * 2.5));
    }, 1000);
  }
  stop() { clearInterval(this.timer); this.timer = null; }
}
