// Legge una busta in due passaggi: trova dove sono i dati, poi ingrandisce e raddrizza solo quel riquadro.
import { prepara, inclinazione } from './immagine.js';
import { trovaIndirizzo, unisciLetture, nomeSopra, parole, corto } from './logica.js';

const CAP = /\b\W?[8£S]4\d{3}\b.{0,3}\p{L}{3}/iu;
const DATI = /\b(VIA|VIALE|V\.LE|PIAZZA|P\.ZA|CORSO|CONTRADA|C\.DA|LOC|LOCALITA|LARGO|VICOLO|STRADA|TRAVERSA|LUNGOMARE)\b.{4}/i;
// riconosci(tela) -> { testo, righe: [{ testo, x0, y0, x1, y1 }] }
export async function leggiBusta(img, riconosci, zone) {
  const tela = prepara(img, { larghezza: img.height > img.width ? 1250 : 1900 }), uno = await riconosci(tela), a = trovaIndirizzo(uno.testo, zone);
  // Il punto fermo è la riga del CAP; senza, la riga della via.
  const cap = uno.righe.filter((r) => CAP.test(r.testo)).at(-1), via = uno.righe.filter((r) => DATI.test(r.testo));
  const righe = cap ? [cap, ...via.filter((r) => r.y1 <= cap.y1 && cap.y0 - r.y1 < 3 * (cap.y1 - cap.y0))] : via.slice(-1);
  let riquadro = img.height > img.width ? [0, 0.36, 1, 0.4] : [0, 0, 1, 1];
  if (righe.length) {
    const h = Math.max(...righe.map((r) => r.y1 - r.y0)), x0 = Math.min(...righe.map((r) => r.x0)) - 3 * h, x1 = Math.max(...righe.map((r) => r.x1)) + 14 * h; // il nome può essere più lungo della via
    const y0 = Math.min(...righe.map((r) => r.y0)) - 5 * h, y1 = Math.max(...righe.map((r) => r.y1)) + 3 * h; // sopra ci sono nome e codice
    const l = Math.max(0, x0) / tela.width, t = Math.max(0, y0) / tela.height;
    riquadro = [l, t, Math.min(1, x1 / tela.width) - l, Math.min(1, y1 / tela.height) - t];
  }
  const vicino = prepara(img, { gradi: tela.gradi, riquadro, larghezza: 1150 }), storto = inclinazione(vicino);
  const grande = prepara(img, { gradi: tela.gradi + storto, riquadro, larghezza: 1150 }), due = await riconosci(grande), b = trovaIndirizzo(due.testo, zone);
  const codici = [a.codice, b.codice];
  let esito = unisciLetture(b, a), testo = `${uno.testo}\n${due.testo}`;
  if (!esito.sicuro || !esito.nome) {
    const tre = await riconosci(prepara(img, { gradi: tela.gradi + storto, riquadro, larghezza: 1150, modo: 'netto' }));
    const c = trovaIndirizzo(tre.testo, zone); codici.push(c.codice);
    esito = unisciLetture(esito, c); testo += `\n${tre.testo}`;
  }
  const discorde = a.civico && b.civico && a.via === b.via && a.civico !== b.civico; // "5" e "55": meglio chiedere
  const dubbi = esito.sicuro && !discorde ? [] : ['indirizzo'];
  if (!await nomeConfermato(esito.nome, grande, due.righe, riconosci)) dubbi.push('nome');
  const corti = codici.filter(corto);
  if (new Set(corti).size > 1 || (corti.length === 1 && corti[0].length === 4)) dubbi.push('codice'); // 4 cifre viste una volta sola: forse ne manca una
  return { ...esito, testo, dubbi };
}
// Occhiata mentre si inquadra: un passaggio solo sul riquadro bianco della fotocamera. Serve a mirare, i dati li dà leggiBusta dopo lo scatto.
export async function occhiata(img, riconosci, zone, larghezza = 1000) {
  const { testo } = await riconosci(prepara(img, { riquadro: [0.06, 0.22, 0.88, 0.56], larghezza }));
  return { ...trovaIndirizzo(testo, zone), parole: parole(testo).filter((p) => p.length > 2).length };
}
// Rilegge solo la riga del nome, più piccola e più grande: una lettera incerta (Iannone, Tannone) cambia, una chiara no.
async function nomeConfermato(nome, tela, righe, riconosci) {
  const n = parole(nome), r = n.length && righe.find((x) => n.every((p) => parole(x.testo).includes(p)));
  if (!r) return false;
  const h = r.y1 - r.y0, x = Math.max(0, r.x0 - 1.5 * h), y = Math.max(0, r.y0 - h / 2), l = Math.min(tela.width - x, r.x1 - x + 1.5 * h), a = 2 * h;
  for (const k of [0.7, 2.5]) {
    const c = document.createElement('canvas'); c.width = l * k; c.height = a * k;
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(tela, x, y, l, a, 0, 0, c.width, c.height);
    const riga = (await riconosci(c, true)).testo.trim().split('\n')[0];
    if (/[^\p{L}\d\s.'’-]/u.test(riga)) continue; // simboli al posto di lettere: rilettura rovinata, non dice nulla
    if (parole(nomeSopra([riga], 1)).join('') !== n.join('')) return false;
  }
  return true;
}
export const conTesseract = (lettore) => async (tela, unaRiga) => {
  await lettore.setParameters({ tessedit_pageseg_mode: unaRiga ? '7' : '6' });
  const { data } = await lettore.recognize(tela, {}, { text: true, blocks: true });
  return { testo: data.text, righe: (data.blocks || []).flatMap((b) => b.paragraphs).flatMap((p) => p.lines).map((l) => ({ testo: l.text.trim(), ...l.bbox })) };
};
