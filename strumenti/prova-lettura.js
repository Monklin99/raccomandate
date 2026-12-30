// Banco di prova della lettura: buste finte con indirizzi veri e difetti da foto. Dalla console dell'app:
// const m = await import('/strumenti/prova-lettura.js'); await m.prova({ n: 24, leggi })
import { civici, parole } from '../logica.js';
const NOMI = 'Mario Anna Giuseppe Maria Antonio Rosa Luigi Carmela Vincenzo Angela Gerardo Filomena Raffaele Giovanna Michele Teresa Domenico Lucia Carmine Assunta'.split(' ');
const COGNOMI = "Russo,Esposito,De Luca,D'Amato,Ferrara,Di Matteo,Marino,Greco,Santoro,Della Corte,Voza,Cerruti,Marrocco,Iannuzzi,Pecora,Scovotto,Tancredi,Botti,Lo Schiavo,Quaglia".split(',');
export function buste(n, zone, seme = 7) {
  let s = seme; const r = (k) => (s = (s * 16807) % 2147483647) % k, f = () => r(10000) / 10000, C = Object.keys(zone).filter((c) => zone[c].provincia), out = [];
  while (out.length < n) {
    const comune = C[r(C.length)], V = Object.keys(zone[comune].vie).filter((v) => zone[comune].vie[v].n && !/\d/.test(v)); if (!V.length) continue;
    const via = V[r(V.length)], K = Object.keys(civici(zone[comune].vie[via])).filter((x) => /^[1-9]\d*[A-Z]?$/.test(x)); if (!K.length) continue;
    const civico = K[r(K.length)], nome = `${COGNOMI[r(20)]} ${NOMI[r(20)]}${r(4) ? '' : ' ' + NOMI[r(20)]}`;
    const c = Object.assign(document.createElement('canvas'), { width: 1690, height: 806 }), g = c.getContext('2d');
    const chiaro = 165 + r(80); g.fillStyle = `rgb(${chiaro},${chiaro - r(12)},${chiaro - r(30)})`; g.fillRect(0, 0, 1690, 806);
    const px = 25 + r(12), font = ['Arial', 'Courier New', 'Times New Roman', 'Consolas', 'Verdana', 'Calibri'][r(6)], ink = 25 + r(75);
    g.save(); g.translate(845, 403); g.rotate((f() * 10 - 5) * Math.PI / 180); g.transform(1, 0, f() * 0.1 - 0.05, 1, 0, 0); g.translate(-845, -403);
    g.fillStyle = `rgb(${ink},${ink},${ink})`; const x = 520 + r(350), y = 270 + r(120), h = px * (1.25 + f() * 0.35);
    g.font = `${px * 0.7}px ${font}`; g.fillText('Mittente: Ufficio Recapiti Srl - Casella 100 - 00100 Roma', 90, 110);
    for (let b = 0; b < 60; b++) if (r(2)) g.fillRect(x + b * 7, y - h * 3.6, 2 + r(4), h * 1.6);
    g.font = `${r(3) ? '' : 'bold '}${px}px ${font}`; const righe = [`${r(2) ? 'RB' : ''}${String(100000000 + r(899999999))}`, (r(3) ? '' : 'Sig. ') + nome, `${via}${[' ', ', ', ' N. '][r(3)]}${civico}`, `840${10 + r(89)} ${comune} SA`];
    righe.forEach((t, i) => g.fillText(r(5) ? t.toUpperCase() : t, x, y + i * h)); g.restore();
    const o = g.createLinearGradient(r(1690), 0, r(1690), 806); o.addColorStop(0, `rgba(0,0,0,${f() * 0.5})`); o.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = o; g.fillRect(0, 0, 1690, 806);
    const d = Object.assign(document.createElement('canvas'), { width: 1690, height: 806 }), q = d.getContext('2d'); q.filter = `blur(${(0.4 + f() * 1.3).toFixed(2)}px)`; q.drawImage(c, 0, 0);
    const im = q.getImageData(0, 0, 1690, 806), z = 6 + r(14); for (let i = 0; i < im.data.length; i += 4) { const e = (f() - 0.5) * 2 * z; im.data[i] += e; im.data[i + 1] += e; im.data[i + 2] += e; } q.putImageData(im, 0, 0);
    out.push({ tela: d, vero: { nome, via, civico, comune } });
  }
  return out;
}
const uguale = (a, b) => parole(a || '').join('') === parole(b || '').join('');
export async function prova({ n = 24, zone, seme, leggi }) {
  const o = { n, nome: 0, via: 0, civico: 0, comune: 0, tutto: 0, sicure: 0, sicureSbagliate: 0, ms: 0, errori: [] };
  for (const { tela, vero } of buste(n, zone, seme)) {
    const t = performance.now(), e = await leggi(tela); o.ms += performance.now() - t;
    const g = Object.fromEntries(['nome', 'via', 'civico', 'comune'].map((k) => [k, uguale(e[k], vero[k])]));
    for (const k in g) o[k] += g[k]; const ind = g.via && g.civico && g.comune; o.tutto += ind && g.nome; if (e.sicuro) { o.sicure++; o.sicureSbagliate += !ind; }
    if (!(ind && g.nome)) o.errori.push([Object.values(vero).join('|'), [e.nome, e.via, e.civico, e.comune].join('|'), (e.testo || '').split('\n').filter((x) => x.trim()).slice(-5).join(' / ')]);
  }
  o.ms = Math.round(o.ms / n); return o;
}
