import { RespRate } from '../js/resp.js';
for (const [rpm, fs] of [[12, 10], [18, 25], [30, 20], [45, 20]]) {
  const r = new RespRate(); let est = null;
  for (let i = 0; i < fs * 60; i++) { const t = i / fs;
    r.push(2.81e9 + 4e6 * Math.sin(2 * Math.PI * rpm / 60 * t) + 2e5 * t + (Math.random() - .5) * 1e6, t); if (i % fs === 0) est = r.rate(); }
  console.log(`real ${rpm} rpm @${fs}Hz -> estimado ${est?.toFixed(1)}`);
}
