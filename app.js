import { leggiBusta, occhiata, conTesseract } from './lettura.js';
import { nitidezza } from './immagine.js';
import { disegna } from './mappa.js';
import { apri as apriStrade, tempi } from './strade.js';
import { metri, nomeComune, piuRecente, corto, ripara, perCittaVia, altriNomi, conNomi, sposta, perPaese, blocchi, ordinaPaesi, inserisciPaese, luogo, fermate, salta, gruppi, linkMaps, stessoLuogo, orari, dallArchivio, quanti, comuneIn, frazioniDa, ESITI, trovaIndirizzo, costruisciZona, posizione, lunghezza, avvisi, postiPer, bustaDaCopia, postoDaCopia, chiaveCodice, trovaDoppione, fondi, daVoce } from './logica.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const oggi = () => new Date().toLocaleDateString('sv');
const dataOra = (t) => new Date(t).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

// --- Archivio sul telefono (IndexedDB) ---
let db;
const apriDb = () => new Promise((ok, no) => {
  const r = indexedDB.open('raccomandate', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('tappe', { keyPath: 'id' }); r.result.createObjectStore('altro'); };
  r.onsuccess = () => { db = r.result; ok(); }; r.onerror = () => no(r.error);
});
await apriDb();
// App aperta due volte (icona e Chrome): quella rimasta indietro ha dati vecchi, e salvando cancellerebbe gli esiti dell'altra. Quando torna davanti si ricarica.
let vecchia = false;
const canale = window.BroadcastChannel && new BroadcastChannel('raccomandate');
if (canale) canale.onmessage = () => { vecchia = true; };
async function usa(dove, modo, fai) {
  let t;
  try { t = db.transaction(dove, modo); } catch { await apriDb(); t = db.transaction(dove, modo); } // Android può chiudere l'archivio mentre l'app è in sottofondo
  return new Promise((ok, no) => {
    const r = fai(t.objectStore(dove));
    t.oncomplete = () => { if (modo === 'readwrite') canale?.postMessage(1); ok(r?.result); }; t.onerror = t.onabort = () => no(t.error);
  });
}
const tappe = new Map((await usa('tappe', 'readonly', (s) => s.getAll())).map(ripara).filter(Boolean).map((t) => [t.id, t]));
let zone = await usa('altro', 'readonly', (s) => s.get('zone'));
if (!zone) { // versione precedente: un comune solo
  const v = await usa('altro', 'readonly', (s) => s.get('zona'));
  zone = v?.comune ? { [v.comune]: { vie: v.vie, frazioni: [] } } : {};
}
const salvaZone = () => usa('altro', 'readwrite', (s) => s.put(zone, 'zone'));
let posti = ((await usa('altro', 'readonly', (s) => s.get('posti'))) || []).map(postoDaCopia).filter(Boolean);
const salvaPosti = () => usa('altro', 'readwrite', (s) => s.put(posti, 'posti'));
// Note sull'indirizzo: { via, civico, comune, testo, palazzo }, valgono per ogni busta di quel posto.
let note = (await usa('altro', 'readonly', (s) => s.get('note'))) || [];
const notaDi = (t) => (t.via ? note.find((n) => stessoLuogo(n, t)) : null);
async function salvaNota(t, testo, palazzo = notaDi(t)?.palazzo || '') {
  note = note.filter((n) => !stessoLuogo(n, t));
  if (testo || palazzo) note.push({ via: t.via, civico: t.civico || '', comune: t.comune || '', testo, palazzo, modificata: Date.now() });
  await usa('altro', 'readwrite', (s) => s.put(note, 'note'));
}
// Altri nomi delle strade aggiunti a mano: { via, comune, nome }, uno per strada.
let nomi = (await usa('altro', 'readonly', (s) => s.get('nomi'))) || [];
const mioNome = (t) => nomi.find((n) => stessoLuogo(n, { via: t.via, comune: t.comune }));
async function salvaNome(t, nome) {
  nomi = nomi.filter((n) => n !== mioNome(t));
  if (nome) nomi.push({ via: t.via, comune: t.comune, nome, modificata: Date.now() });
  conNomi(zone, nomi);
  await usa('altro', 'readwrite', (s) => s.put(nomi, 'nomi'));
}
// "Via Roma 4 (Palazzo Verdi)", "Corso Armando Diaz 40 (anche Via Armando Diaz)".
function conDoppio(t) {
  const altri = altriNomi(t, zone, nomi), palazzo = t.civico && notaDi(t)?.palazzo;
  const l = [altri.length && `anche ${altri.join(', ')}`, palazzo].filter(Boolean);
  return `${t.via} ${t.civico || ''}`.trim() + (l.length ? ` (${l.join('; ')})` : '');
}
// Partenza scelta ({ nome, lat, lon }; senza nome = dove sono adesso), quando è stato creato il giro, se è stato cambiato a mano.
const percorso = (await usa('altro', 'readonly', (s) => s.get('percorso'))) || {};
const salvaPercorso = () => usa('altro', 'readwrite', (s) => s.put(percorso, 'percorso'));
// Strade della provincia: il file resta nell'archivio, aperto solo quando serve un percorso.
let strade;
async function scaricaStrade() {
  const r = await fetch('dati/strade-salerno.bin');
  if (!r.ok) throw new Error(r.status);
  const file = await r.arrayBuffer();
  strade = await apriStrade(file); // prima si apre: un file rovinato non si salva
  await usa('altro', 'readwrite', (s) => s.put(file, 'strade'));
}
// Tempi su strada tra questi punti, oppure null: allora l'ordine è in linea d'aria.
async function suStrada(punti) {
  try {
    const file = strade ? null : await usa('altro', 'readonly', (s) => s.get('strade'));
    if (file) strade = await apriStrade(file);
    return strade ? tempi(strade, punti) : null;
  } catch (e) { // file rovinato: si toglie, e alla prossima apertura con internet si riscarica da solo
    console.error(e); strade = null;
    await usa('altro', 'readwrite', (s) => s.delete('strade')).catch(console.error);
    return null;
  }
}
// Resta scritto sopra il giro finché non si rifà.
const stima = (t) => (!t ? 'Ordine stimato in linea d\'aria: mancano le strade. Con internet le scarichi da Impostazioni, "Carica tutta la provincia di Salerno".'
  : t.lontane ? `${t.lontane === 1 ? 'Un punto è lontano' : `${t.lontane} punti sono lontani`} dalle strade che conosco: lì l'ordine è stimato in linea d'aria.` : '');
const FERMATE = 10; // in un link di Google Maps: 9 intermedie più l'arrivo
let scegliPunto = false;
async function salva(t) {
  const nuova = !tappe.has(t.id);
  t.modificata = Date.now(); // una copia più vecchia non deve coprirla
  tappe.set(t.id, t);
  try { await usa('tappe', 'readwrite', (s) => s.put(t)); } catch (e) { // memoria piena: dirlo subito, o alla riapertura la busta non c'è più
    if (nuova) tappe.delete(t.id);
    avvisa(e?.name === 'QuotaExceededError' ? 'NON SALVATO: la memoria del telefono è piena. Libera spazio e riprova.' : 'NON SALVATO: chiudi e riapri l\'app, poi riprova.');
    throw Object.assign(new Error('non salvato', { cause: e }), { detto: true });
  }
}
const togliTutte = async (ids) => { await usa('tappe', 'readwrite', (s) => { ids.forEach((id) => s.delete(id)); }); ids.forEach((id) => tappe.delete(id)); };
const togli = (id) => togliTutte([id]);
navigator.storage?.persist?.();

const storico = () => [...tappe.values()].filter((t) => t.esito).sort((a, b) => a.quando - b.quando);
const aperte = () => [...tappe.values()].filter((t) => !t.esito);
// t.per = giorno in cui va consegnata. Senza, o già passato, è nella borsa di oggi.
const domani = () => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toLocaleDateString('sv'); };
const perDomani = (t) => t.per > oggi();
let borsa = 'oggi', scelte = null; // scelte: buste spuntate mentre si modifica la borsa
const qui = () => (vista === 'percorsi' ? borsa : 'oggi');
const inBorsa = (t, b = qui()) => !!perDomani(t) === (b === 'domani');
const paese = (t) => postoDi(t)?.comune || t.comune || 'Paese non letto';
const pronte = (b = 'oggi') => aperte().filter((t) => t.stato === 'pronta' && inBorsa(t, b)).sort((a, b) => (a.ordine ?? 1e9) - (b.ordine ?? 1e9) || a.creato - b.creato);
// Anche quelle con l'esito già messo: l'indirizzo va letto e controllato lo stesso.
const daControllare = () => [...tappe.values()].filter((t) => t.stato === 'controllare' && inBorsa(t));
const inLettura = () => [...tappe.values()].filter((t) => t.stato === 'lettura');

// Dove andare davvero: il posto diverso registrato, se c'è, altrimenti l'indirizzo scritto.
function colloca(t, p) {
  Object.assign(t, posizione(t.via, t.civico, zone, storico(), t.comune));
  const { gps } = dallArchivio(t, storico());
  if (gps) Object.assign(t, gps, { precisione: 'civico' });
  delete t.posto;
  if (p) { t.posto = p.id; if (p.lat != null) Object.assign(t, { lat: p.lat, lon: p.lon, precisione: p.precisione || 'civico' }); }
  return t;
}
// Civico che manca sulla busta: se in archivio c'è la stessa persona si copia, e con lui arrivano posizione, posto diverso, note e avvisi.
function riconosci(t) {
  const { civico, comune, piu } = dallArchivio(t, [...posti, ...[...tappe.values()].filter((x) => x.stato === 'pronta')]);
  if (civico) Object.assign(t, { civico, comune, archivio: 'si' });
  else if (piu) t.archivio = piu.join(', ');
}
const mostraArchivio = (t) => (!t.archivio ? '' : t.archivio === 'si' ? `<span class="altrove">Stessa persona in archivio: civico ${esc(t.civico)} preso da lì, sulla busta non c'è o non si legge.</span>`
  : `<span class="avviso">Stessa persona in archivio con più civici (${esc(t.archivio)}): scegli tu.</span>`);
// Senza GPS: se "dove" è un indirizzo, la posizione viene dalla mappa. Il comune si ricava dal testo.
function completa(p) {
  p.comune ||= comuneIn(p.dove.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^A-Z0-9]+/), zone);
  if (p.lat != null || !/\b(via|viale|v\.le|piazza|corso|contrada|localit|largo|vicolo|strada)/i.test(p.dove)) return p;
  const q = trovaIndirizzo(`${p.dove}\n${p.comune}`, zone);
  if (q.via && p.comune) { const x = posizione(q.via, q.civico, zone, storico(), q.comune || p.comune); if (x.lat != null) Object.assign(p, x); }
  return p;
}
const unite = new Map(); // doppione eliminato -> raccomandata che resta
async function unisci(vecchia, nuova) {
  const primaEsito = vecchia.esito;
  fondi(vecchia, nuova, perDomani(nuova) ? Infinity : new Date().setHours(0, 0, 0, 0)); // assente oggi e rimessa nella borsa di domani: si riapre
  if (!vecchia.esito) colloca(vecchia, postoDi(vecchia) || postiPer(vecchia, posti, vecchia.nome).certo);
  // Rifotografata per l'altra borsa: vale l'ultima.
  const cambia = !vecchia.esito && !!perDomani(vecchia) !== !!perDomani(nuova);
  if (cambia) { vecchia.per = nuova.per; delete vecchia.ordine; }
  await salva(vecchia); await togli(nuova.id);
  unite.set(nuova.id, vecchia.id);
  if (ultima === nuova.id) ultima = vecchia.id;
  avvisa(`Codice già presente: unita a quella esistente, nessun doppione.${cambia ? ` Ora è nella borsa di ${perDomani(vecchia) ? 'domani' : 'oggi'}.` : ''}${primaEsito && vecchia.esito === primaEsito ? ` Oggi era già "${ESITI[primaEsito].nome}".` : ''}`);
  return vecchia;
}
// Codice a barre, se il telefono lo sa leggere (Chrome su Android).
async function codiceABarre(foto) {
  try {
    const d = new BarcodeDetector({ formats: ['code_128', 'code_39', 'itf', 'codabar'] });
    const img = await createImageBitmap(foto), trovati = (await d.detect(img)).map((x) => x.rawValue);
    img.close();
    return trovati.find((c) => (c.match(/\d/g) || []).length >= 6) || '';
  } catch { return ''; }
}
const postoDi = (t) => posti.find((p) => p.id === t.posto);

let vista = percorso.inGiro === oggi() ? 'tappa' : 'casa', timer; // dopo Google Maps Android può aver chiuso l'app: si riprende dalla fermata
function avvisa(testo) {
  const m = $('#msg'); m.textContent = testo; clearTimeout(timer);
  m.hidePopover(); m.showPopover(); // così resta sopra la finestra aperta
  timer = setTimeout(() => { m.hidePopover(); m.textContent = ''; }, Math.max(4500, testo.length * 60)); // i messaggi lunghi restano il tempo di leggerli
}

const dove = () => new Promise((ok) => {
  if (!navigator.geolocation) return ok(null);
  navigator.geolocation.getCurrentPosition(
    (p) => ok({ lat: p.coords.latitude, lon: p.coords.longitude, acc: Math.round(p.coords.accuracy) }),
    () => ok(null), { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 });
});

// --- Fotocamera e lettura ---
let flusso, siApre = false;
let torcia = false, luce, riapri = false, scatto = false;
function spegni() { clearInterval(luce); torcia = false; flusso?.getTracks().forEach((t) => t.stop()); flusso = null; leggi(); }
const conTorcia = () => !!flusso?.getVideoTracks()[0].getCapabilities?.().torch;
// Immagine minuscola del riquadro: se cambia, davanti c'è un'altra busta e il verde di prima non vale più.
// Sulle foto vere, in media per punto: mano che trema 1,5, altra busta 4,3.
let letta;
function miniatura(v) {
  const c = document.createElement('canvas'); c.width = 16; c.height = 12;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(v, 0, 0, 16, 12);
  const d = g.getImageData(1, 3, 14, 6).data, m = [];
  for (let i = 0; i < d.length; i += 4) m.push(0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]);
  return m;
}
const diversa = (a, b) => a.reduce((n, x, i) => n + Math.abs(x - b[i]), 0) / a.length > 3;
// Media di luce nel riquadro. Sulle foto vere: sopra 57 anche con l'ombra, circa 52 al buio.
function guardaLuce() {
  const v = $('.mira video'), p = $('#luce');
  if (!v?.videoWidth || !p) return;
  if (visto[0] === 'letta' && diversa(letta, miniatura(v))) mostraVisto('', 'Leggo…');
  const c = document.createElement('canvas'); c.width = 48; c.height = 36;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(v, 0, 0, 48, 36);
  const d = g.getImageData(3, 8, 42, 20).data; let n = 0;
  for (let i = 0; i < d.length; i += 4) n += 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
  const buio = n / (d.length / 4) < 55, testo = buio ? `Poca luce${conTorcia() && !torcia ? ': accendi la torcia' : ': spostati dove c\'è più luce'}` : 'Nel riquadro: nome e indirizzo del destinatario, non il mittente.';
  if (p.textContent !== testo) { p.textContent = testo; p.className = buio ? 'avviso' : 'tenue'; }
}
async function accendi() {
  if (flusso || siApre) return; // doppio tocco: la prima fotocamera resterebbe accesa
  siApre = true;
  try {
    flusso = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 2560 }, height: { ideal: 1920 } } });
    if (vista !== 'percorsi' || document.hidden) return spegni();
    const t = flusso.getVideoTracks()[0], puo = t.getCapabilities?.() || {};
    // Un'altra app o Android possono prendersi la fotocamera: senza questo resta un riquadro nero.
    t.onended = () => { spegni(); if (vista === 'percorsi') mostra(); avvisa('La fotocamera si è chiusa. Tocca "Fotografa le buste" per riaprirla.'); };
    const sempre = ['focusMode', 'exposureMode', 'whiteBalanceMode'].filter((k) => puo[k]?.includes('continuous')).map((k) => ({ [k]: 'continuous' }));
    if (sempre.length) await t.applyConstraints({ advanced: sempre }).catch(() => {});
    if (!flusso) return;
    luce = setInterval(guardaLuce, 300);
    visto = ['', 'Preparo la lettura dal vivo…']; dalVivo();
    mostra();
  } catch { avvisa('Fotocamera non disponibile: controlla il permesso, oppure usa "Foto dal telefono".'); } finally { siApre = false; }
}
// La mano trema: fra sei fotogrammi (meno di mezzo secondo) tiene il più fermo.
async function fotogramma(v) {
  let meglio, massimo = -1;
  const inizio = performance.now();
  for (let i = 0; i < 6 && (i < 2 || performance.now() - inizio < 400); i++) { // telefono lento: meno fotogrammi, non più attesa
    if (i) await new Promise((ok) => setTimeout(ok, 60));
    if (meglio && !flusso) break; // fotocamera chiusa nel frattempo: basta quello che c'è
    const f = await createImageBitmap(v), n = nitidezza(f);
    if (n > massimo) { meglio?.close(); meglio = f; massimo = n; } else f.close();
  }
  return meglio;
}
// Ritaglia il riquadro bianco. Ombre e inclinazione le toglie prepara(), al momento della lettura.
function ritaglia(img, w, h, mirino) {
  const c = document.createElement('canvas');
  let x = 0, y = 0, l = w, a = h;
  if (mirino) {
    const vw = Math.min(w, h * 4 / 3), vh = vw * 3 / 4;
    x = (w - vw) / 2; y = (h - vh) / 2; l = vw; a = vh; // più largo del riquadro: se la mira è imprecisa non si taglia nulla
  }
  const k = Math.min(1, 2200 / Math.max(l, a));
  c.width = l * k; c.height = a * k;
  const g = c.getContext('2d');
  g.drawImage(img, x, y, l, a, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => { c.width = c.height = 0; b ? ok(b) : no(new Error('foto vuota')); }, 'image/jpeg', 0.9)); // la tela va svuotata subito: 20 MB a foto
}
let ultima, fotoUltima; // la foto dell'ultima busta resta solo in memoria, per confrontarla mentre si corregge
async function aggiungi(foto) {
  ultima = crypto.randomUUID(); fotoUltima = foto;
  await salva({ id: ultima, giorno: oggi(), per: borsa === 'domani' ? domani() : oggi(), creato: Date.now(), stato: 'lettura', foto, nome: '', via: '', civico: '', nota: '' });
  conteggi(); leggi();
}
function caricaScript() {
  return new Promise((ok, no) => {
    if (window.Tesseract) return ok();
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js';
    s.integrity = 'sha384-2BQ3U3OdKOb0Uczxqr41I9UvZkzr4V9Hv8uSzMMZAlmhsFClvdZX5wi5fDCzG+tM';
    s.crossOrigin = 'anonymous'; s.onload = ok;
    s.onerror = () => { s.remove(); no(new Error('rete')); };
    document.head.append(s);
  });
}
// Due lettori insieme: sul telefono due buste costano 17,6 secondi, una sola 16.
const lettori = [null, null], occupati = [false, false], prese = new Set();
let registro = Promise.resolve();
async function leggiFoto(foto, lettore) {
  const img = await createImageBitmap(foto);
  try { return await leggiBusta(img, conTesseract(lettore), zone); } finally { img.close(); }
}
// Un lettore bloccato o rotto si butta e si rifà. Il tempo conta solo ad app visibile: in sottofondo Android la ferma.
const entro = (secondi, p) => new Promise((ok, no) => {
  const k = setInterval(() => { if (!document.hidden && --secondi <= 0) { clearInterval(k); no(new Error('lettura bloccata')); } }, 1000);
  p.then(ok, no).finally(() => clearInterval(k));
});
function chiudiLettore(k) { Promise.resolve(lettori[k]?.terminate()).catch(() => {}); lettori[k] = null; }
// Quante volte una lettura è cominciata senza finire: se è la foto a far chiudere l'app, alla terza si smette, o l'app si chiuderebbe a ogni apertura.
const tentativi = (id, n) => { try { const k = 'lettura:' + id; if (n == null) return +localStorage.getItem(k) || 0; if (n) localStorage.setItem(k, n); else localStorage.removeItem(k); } catch { /* senza questo conto si legge lo stesso */ } return 0; };
let riposo; // finite le foto i lettori si chiudono: con meno memoria occupata Android chiude meno spesso l'app mentre sei su Maps
const leggi = () => lettori.forEach((_, k) => leggiCon(k));
// --- Lettura dal vivo --- Mentre si inquadra, il secondo lettore dice cosa vede. Aiuta a mirare: i dati della busta li dà la lettura completa dopo lo scatto.
let visto = ['', ''], scatti = 0;
const soloVivo = (k) => k === 1 && flusso && inLettura().length <= 3; // con tante foto in coda servono tutti e due
function mostraVisto(classe, testo) {
  visto = [classe, testo];
  if ($('#visto')) { $('#visto').textContent = testo; $('.mira').classList.toggle('letta', classe === 'letta'); }
}
async function dalVivo() {
  const mio = flusso;
  while (flusso === mio) {
    await new Promise((ok) => setTimeout(ok, 300));
    const v = $('.mira video');
    if (flusso !== mio || document.hidden || scatto || occupati[1] || !soloVivo(1) || !v?.videoWidth) continue;
    occupati[1] = true; clearTimeout(riposo);
    const foto = scatti; let f;
    try {
      if (!lettori[1]) { await caricaScript(); lettori[1] = await entro(180, window.Tesseract.createWorker('ita')); }
      if (flusso !== mio) continue;
      const prima = miniatura(v);
      f = await createImageBitmap(v);
      const e = await entro(30, occhiata(f, conTesseract(lettori[1]), zone));
      if (flusso !== mio || foto !== scatti) continue;
      if (diversa(prima, miniatura(v))) { mostraVisto('', 'Leggo…'); continue; } // è già un'altra busta
      letta = prima;
      const dove = [[e.via, e.civico].filter(Boolean).join(' '), e.comune].filter(Boolean).join(', ');
      if (e.sicuro) mostraVisto('letta', `Letto: ${dove}${e.nome ? `, ${e.nome}` : ''}. Scatta!`);
      else if (e.via && e.civico) mostraVisto('', `Forse: ${dove}. Avvicinati un po'.`);
      else mostraVisto('', e.parole > 2 ? 'Vedo delle scritte: centra l\'indirizzo.' : 'Non vedo ancora scritte.');
    } catch (e) { console.error(e); chiudiLettore(1); mostraVisto('', 'Lettura dal vivo ferma: puoi scattare lo stesso.'); return; } finally { f?.close(); occupati[1] = false; leggi(); }
  }
}
async function leggiCon(k) {
  if (occupati[k] || soloVivo(k)) return;
  occupati[k] = true; clearTimeout(riposo);
  let t, avvio = false;
  try {
    while (!vecchia && !soloVivo(k) && (t = inLettura().find((x) => !prese.has(x.id)))) {
      prese.add(t.id);
      let barre = '', esito = { codice: '', nome: '', via: '', civico: '', comune: '', sicuro: false, dubbi: ['indirizzo'] };
      const busta = t, gia = tentativi(t.id);
      for (let giro = 0; giro < 2 && gia < 3; giro++) {
        if (!lettori[k]) { avvio = true; await caricaScript(); lettori[k] = await entro(180, window.Tesseract.createWorker('ita')); avvio = false; }
        tentativi(busta.id, gia + 1);
        try { barre ||= await codiceABarre(busta.foto); esito = await entro(120, leggiFoto(busta.foto, lettori[k])); break; } catch (e) { console.error(e); chiudiLettore(k); }
      }
      // Una alla volta: due buste con lo stesso codice finite insieme devono vedersi.
      await (registro = registro.catch(() => {}).then(() => registra(busta, esito, barre)));
      tentativi(busta.id, 0); prese.delete(t.id);
    }
  } catch (e) { console.error(e); if (!e?.detto) avvisa(avvio ? 'Per la prima lettura serve internet. Le foto restano salvate.' : 'Lettura interrotta. Le foto restano salvate.'); } finally {
    if (t) prese.delete(t.id); occupati[k] = false;
    if (!occupati.includes(true)) { clearTimeout(riposo); riposo = setTimeout(() => { if (!occupati.includes(true)) lettori.forEach((_, i) => chiudiLettore(i)); }, 60000); }
  }
}
async function registra(t, esito, barre) {
  // Il numero di 4 o 5 cifre sopra il nome vince: il codice a barre può essere di un'altra busta finita nella foto.
  const codice = corto(esito.codice) ? esito.codice : barre || esito.codice;
  if (vecchia || !tappe.has(t.id) || t.stato !== 'lettura') return; // eliminata o già corretta a mano
  Object.assign(t, { codice, codici: codice ? [chiaveCodice(codice)] : [], nome: esito.nome, via: esito.via, civico: esito.civico, comune: esito.comune, nota: esito.vecchia ? `Sulla busta: ${esito.vecchia} (altro nome)` : t.nota, stato: esito.dubbi.length ? 'controllare' : 'pronta', dubbi: esito.dubbi });
  t.letto = { codice, nome: t.nome, via: t.via, civico: t.civico, comune: t.comune }; // la prima lettura resta, per confrontarla con le correzioni
  riconosci(t);
  if (!t.esito) colloca(t, postiPer(t, posti, esito.testo || '').certo);
  const id = t.id, doppia = trovaDoppione(t, [...tappe.values()]);
  if (doppia?.conflitto) t.stato = 'controllare';
  if (t.stato === 'pronta') delete t.foto;
  if (doppia && !doppia.conflitto) t = await unisci(doppia.vecchia, t); else await salva(t);
  conteggi();
  if ($('#foglio').open && $('#foglio').dataset.id === id) { const n = $('#nota').value; scheda(t); $('#nota').value = n || t.nota; }
}
window.addEventListener('online', leggi);
window.addEventListener('unhandledrejection', (e) => { if (!e.reason?.detto) avvisa('NON SALVATO: qualcosa non ha funzionato. Riprova.'); }); // i moduli salvano fuori dal clic

// --- Dettatura (riconoscimento vocale di Chrome) ---
const Voce = window.SpeechRecognition || window.webkitSpeechRecognition;
const MIC = '<svg class="i" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
let ascolto;
function detta(bottone, suTesto) {
  if (ascolto) { const stesso = ascolto.bottone === bottone; ascolto.stop(); if (stesso) return; }
  const r = new Voce();
  Object.assign(r, { lang: 'it-IT', interimResults: true, bottone });
  bottone.setAttribute('aria-pressed', 'true');
  r.onresult = (e) => suTesto([...e.results].map((x) => x[0].transcript).join(' ').trim(), e.results[e.results.length - 1].isFinal);
  r.onerror = (e) => { if (e.error !== 'aborted') avvisa({ 'not-allowed': 'Microfono non consentito: controlla il permesso.', network: 'Per dettare serve internet.', 'no-speech': 'Non ho sentito nulla. Riprova.' }[e.error] || 'La dettatura non è disponibile adesso.'); };
  r.onend = () => { bottone.removeAttribute('aria-pressed'); if (ascolto === r) ascolto = null; };
  ascolto = r;
  try { r.start(); } catch { r.onend(); avvisa('La dettatura non è disponibile adesso.'); }
}
// Mette il microfono accanto ai campi di testo.
function microfoni(dove) {
  if (!Voce) return;
  dove.querySelectorAll('#fnome,#fvia,#fnota,#nota,#pnome,#pvia,#pdove,#cerca,#cercaposto').forEach((c) => {
    const riga = document.createElement('div'), b = document.createElement('button');
    riga.className = 'conmic'; c.before(riga); riga.append(c, b);
    Object.assign(b, { type: 'button', className: 'mic', innerHTML: MIC });
    b.setAttribute('aria-label', `Detta: ${dove.querySelector(`label[for=${c.id}]`)?.textContent || 'testo'}`);
    b.onclick = () => {
      const prima = /nota$/.test(c.id) && c.value ? c.value + ' ' : '';
      detta(b, (t) => { c.value = prima + t; c.dispatchEvent(new Event('input', { bubbles: true })); });
    };
  });
}
const dettaTutto = (esempio) => (Voce ? `<button type="button" class="largo mic" id="tutto">${MIC}<span>Detta tutto</span></button><p class="tenue" style="margin:4px 0" id="sentito">Esempio: "${esempio}"</p>` : '');
function collegaTutto(campi) {
  const b = $('#tutto');
  if (b) b.onclick = () => detta(b, (t, finito) => {
    $('#sentito').textContent = `Ho sentito: "${t}"`;
    if (!finito) return;
    const d = daVoce(t, zone);
    for (const [id, k] of Object.entries(campi)) if (d[k]) $('#' + id).value = d[k];
  });
}

// --- Schermate ---
const ICONE = {
  foto: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.500"/>', via: '<path d="M7 4v16l13-8z"/>', busta: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  giro: '<circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h7a3.500 3.500 0 0 0 0-7H9a3.500 3.500 0 0 1 0-7h7"/>', posto: '<path d="M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11z"/><circle cx="12" cy="10" r="2.500"/>',
  fatte: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="m8 12 3 3 5-6"/>',
  penna: '<path d="m4 20 1-5L16 4l4 4L9 19zM14 6l4 4"/>', domani: '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M4 10h16M8 3v4M16 3v4M9 15h6M13 13l2 2-2 2"/>',
};
const icona = (k) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONE[k]}</svg>`;
const fatteOggi = (mezzanotte = new Date().setHours(0, 0, 0, 0)) => storico().filter((t) => t.quando >= mezzanotte);
function avanzamento() {
  const n = aperte().filter((t) => inBorsa(t, 'oggi')).length, f = fatteOggi().length;
  return `<div class="carta"><div class="fatto"><strong>${n}</strong><span><b>da consegnare oggi</b><small>${n + f ? (n ? `${f} ${f === 1 ? 'fatta' : 'fatte'} su ${n + f}` : `Finito: ${f} ${f === 1 ? 'fatta' : 'fatte'}`) : 'Fotografa le buste per iniziare'}</small></span></div>
    ${n + f ? `<progress aria-label="Buste fatte oggi" value="${f}" max="${n + f}"></progress>` : ''}</div>`;
}
const senzaVie = () => (Object.keys(zone).length ? '' : '<div class="carta">Prima di fotografare scarica le vie dei comuni dove lavori.<button class="largo" style="margin-top:10px" data-vai="altro">Vai a scaricarle</button></div>');
function casa() {
  const domani = aperte().filter((t) => inBorsa(t, 'domani')).length;
  const riquadro = (azione, i, nome) => `<button ${azione}>${icona(i)}<span>${nome}</span></button>`;
  return `${avanzamento()}${senzaVie()}${incerte(daControllare().length)}
    <button class="pieno largo foto" data-a="fotografa">${icona('foto')}Fotografa le buste</button>
    <div class="riquadri">${riquadro('data-a="vaiGiro"', 'via', `${iniziato() && pezzi().dentro.length ? 'Riprendi' : 'Inizia'} il giro`)}${riquadro('data-a="apriBorsa" data-b="oggi"', 'busta', 'Buste di oggi')}
      ${riquadro('data-vai="giro"', 'giro', 'Crea percorso')}${riquadro('data-vai="posti"', 'posto', 'Posti diversi')}
      ${riquadro('data-a="scriviOggi"', 'penna', 'Scrivi a mano')}${riquadro('data-a="apriBorsa" data-b="domani"', 'domani', `Borsa di domani${domani ? ` (${domani})` : ''}`)}
      ${riquadro('data-vai="lavorate" style="grid-column:1/-1"', 'fatte', 'Archivio lavorate')}</div>`;
}
const VISTE = {
  casa: ['Raccoon\'s mail', () => `<div id="casa">${casa()}</div>`],
  posti: ['Posti diversi', () => `
    <button class="pieno largo" data-a="nuovoPosto" style="min-height:68px;font-size:19px">Aggiungi un posto diverso</button>
    <p class="tenue">Destinatari che hai trovato in un posto diverso dall'indirizzo scritto sulla busta.</p>
    <label for="cercaposto">Cerca</label><input id="cercaposto" type="search" autocomplete="off"><div id="elencoposti"></div>`],
  lavorate: ['Archivio lavorate', () => `<div class="carta">${conti()}</div>
    <label for="cerca">Cerca codice, nome, città, via, nota o esito</label><input id="cerca" type="search" autocomplete="off" value="${esc(cercato)}">
    <p class="tenue">Tocca una busta per correggere dati, nota o esito.</p><div id="trovate"></div>`],
  tappa: ['Prossima tappa', () => tappaOra()],
  giro: ['Crea percorso', () => '<div id="mappa"></div><div id="giro"></div>'],
  percorsi: ['Buste', () => `<div id="borse"></div>
    ${senzaVie()}
    ${flusso ? `<div class="mira ${visto[0]}"><video autoplay playsinline muted></video><i></i><span id="visto">${esc(visto[1])}</span></div>` + '<p id="luce" role="status" class="tenue">Nel riquadro: nome e indirizzo del destinatario, non il mittente.</p><button class="pieno largo" data-a="scatta" style="min-height:76px;font-size:20px">Scatta</button><div class="riga">' + (conTorcia() ? `<button data-a="torcia" aria-pressed="${torcia}">${torcia ? 'Spegni' : 'Accendi'} la torcia</button>` : '') + '<button data-a="spegni">Ho finito le foto</button></div>'
    : '<button class="pieno largo" data-a="accendi" style="min-height:68px;font-size:19px">Fotografa le buste</button>'}
    <div id="ultima"></div>
    <div class="riga"><label class="btn" style="margin:0">Foto dal telefono<input type="file" accept="image/*" multiple hidden id="file"></label><button data-a="nuova">Scrivi a mano</button></div>
    <div id="lista"></div>`],
  altro: ['Impostazioni', () => `<h2 style="margin-top:0">Comuni dove lavori</h2>
    <button class="pieno largo" data-a="provincia">Carica tutta la provincia di Salerno</button>
    <p class="tenue">158 comuni, circa 6 MB con le strade per il percorso. Serve internet, una volta sola.</p>
    ${daProvincia().length ? `<div class="carta"><b>Provincia di Salerno</b><br><small class="tenue">${daProvincia().length} comuni, ${conta(daProvincia())}</small></div>` : ''}
    ${Object.entries(zone).filter(([, z]) => !z.provincia).map(([c, z]) => `<div class="carta comune"><span><b>${esc(c)}</b><br><small class="tenue">${conta([z])}</small></span><button class="no" data-a="togliComune" data-c="${esc(c)}" aria-label="Togli ${esc(c)}">Togli</button></div>`).join('')}
    <label for="comune">Aggiungi altri comuni, separati da virgola</label><input id="comune" autocomplete="off" placeholder="Es. Potenza, Avellino">
    <div style="height:10px"></div><button class="pieno largo" data-a="scarica">Scarica le vie</button>
    <p class="tenue">Dati © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> e ANNCSU (Agenzia delle Entrate e Istat). Viene inviato solo il nome dei comuni, mai gli indirizzi delle raccomandate.</p>
    <p class="tenue">La dettatura usa il riconoscimento vocale di Chrome: quello che dici può essere inviato a Google.</p>
    <h2>Copia di sicurezza</h2><p class="tenue">I dati stanno solo su questo telefono. Salva una copia ogni settimana: contiene nomi e indirizzi, tienila privata.</p>
    <div class="riga"><button data-a="esporta">Salva copia</button><label class="btn" style="margin:0">Ripristina<input type="file" accept=".json" hidden id="copia"></label></div>
    <h2>Cancella raccomandate</h2><p class="tenue">I Posti diversi e le vie restano. Per cancellarne una sola: aprila, Modifica i dati, Elimina.</p>
    ${Object.entries(DA_CANCELLARE).map(([k, [nome, quali]]) => { const n = quali().length; return `<button class="largo no" style="margin-top:8px" data-a="cancella" data-q="${k}" ${n ? '' : 'disabled'}>${nome} (${n})</button>`; }).join('')}`],
};
const indirizzo = (t) => (t.via ? `${esc(conDoppio(t))}${t.comune ? `, ${esc(t.comune)}` : ''}` : t.stato === 'lettura' ? 'Leggo l\'indirizzo…' : 'Indirizzo non letto');
// La lettura dura anche 15-20 secondi: senza qualcosa che si muove l'app sembra bloccata.
const attesa = (t) => (t.stato === 'lettura' ? '<progress aria-label="Lettura della busta in corso" style="display:block;width:100%;height:12px;margin:8px 0"></progress><small class="tenue">Ci vogliono circa 20 secondi. Intanto puoi fotografare la prossima.</small><br>' : '');
function ultimaFoto() {
  const t = tappe.get(ultima), e = t && ESITI[t.esito];
  if (!t) return '';
  return `<div class="carta"><small class="tenue">Ultima busta fotografata</small><br><b>${indirizzo(t)}</b>${attesa(t)}${t.nome ? `<span class="chi">${esc(t.nome)}</span>` : '<br>'}${t.codice ? `<small class="tenue">Codice ${esc(t.codice)}</small><br>` : ''}${precedenti(t)}
    ${e ? `<span class="${e.positivo ? 'pos' : 'neg'}">${e.nome}</span>` : ''}
    <button class="largo ${e ? '' : 'pieno'}" style="margin-top:8px" data-a="apri" data-id="${t.id}">${e ? 'Cambia esito' : 'Metti l\'esito'}</button>
    <button class="largo" style="margin-top:8px" data-a="modifica" data-id="${t.id}" ${t.stato === 'lettura' ? 'hidden' : ''}>Modifica i dati</button></div>`;
}
const DA_CANCELLARE = {
  aperte: ['Da consegnare', aperte],
  lavorate: ['Già lavorate', storico],
  vecchie: ['Lavorate da più di 12 mesi', () => storico().filter((t) => t.quando < Date.now() - 365 * 864e5)],
  tutte: ['Tutte', () => [...tappe.values()]],
};
const daProvincia = () => Object.values(zone).filter((z) => z.provincia);
const conta = (l) => { const v = l.flatMap((z) => Object.values(z.vie)).filter((x) => !x.ora); return `${v.length.toLocaleString('it-IT')} vie, ${v.reduce((n, x) => n + quanti(x), 0).toLocaleString('it-IT')} civici`; };
const incerte = (n) => (n ? `<button class="largo" data-a="controlla" style="margin-bottom:8px">Controlla i dati incerti (${n})</button>` : '');
const borse = () => `<div class="riga" role="group" aria-label="Borsa">${['oggi', 'domani'].map((b) => `<button class="${b === borsa ? 'pieno' : ''}" aria-pressed="${b === borsa}" data-a="borsa" data-b="${b}">${b === 'oggi' ? 'Oggi' : 'Domani'} (${aperte().filter((t) => inBorsa(t, b)).length})</button>`).join('')}</div>`;
const chiusi = new Set(); // paesi richiusi nell'elenco
document.addEventListener('toggle', (e) => { const p = e.target.dataset?.paese; if (p) chiusi[e.target.open ? 'delete' : 'add'](p); }, true);
const incerteQui = (nome) => { const n = daControllare().filter((t) => !t.esito && paese(t) === nome).length; return n ? `<small class="tenue">più ${n} da controllare</small>` : ''; };
const alfabetico = (l) => l.sort((a, b) => a.nome.localeCompare(b.nome, 'it'));
// Numero sulla scheda: la fermata del giro, uguale a quello della mappa. Senza giro si conta in fila; le aggiunte dopo restano senza.
function numeri(gruppi) {
  const giri = borsa === 'oggi' ? fermate(pezzi().dentro) : [];
  return new Map(giri.length ? giri.flatMap((f, i) => f.tappe.map((t) => [t.id, i + 1])) : gruppi.flatMap((g) => g.tappe).map((t, i) => [t.id, i + 1]));
}
function lista() {
  const p = pronte(borsa), st = storico(), n = daControllare().length, l = inLettura().filter((t) => inBorsa(t)).length, tutte = aperte().filter((t) => inBorsa(t));
  if (scelte) return modificaLista(tutte);
  const gruppi = alfabetico(perPaese(p, paese)), num = numeri(gruppi);
  return `${borsa === 'oggi' ? avanzamento() : ''}<div class="carta"><b>${p.length}</b> pronte, <b>${l}</b> in lettura, <b>${n}</b> da controllare${borsa === 'domani' ? '<br><small class="tenue">Domani passano da sole nella borsa di oggi.</small>' : ''}</div>
    ${incerte(n)}
    ${tutte.length && borsa === 'oggi' ? '<button class="pieno largo" data-vai="giro">Ho finito: crea percorso</button>' : ''}
    ${tutte.length ? '<button class="largo" style="margin-top:8px" data-a="modificaBorsa">Modifica la borsa</button>' : ''}
    ${gruppi.map((g) => `<details data-paese="${esc(g.nome)}" ${chiusi.has(g.nome) ? '' : 'open'}><summary>${esc(g.nome)} <span class="num">${g.tappe.length}</span>${incerteQui(g.nome)}</summary>${g.tappe.map((t) => riga(t, num.get(t.id), st)).join('')}</details>`).join('')}`;
}
function modificaLista(l) {
  const ids = new Set(l.map((t) => t.id));
  for (const id of scelte) if (!ids.has(id)) scelte.delete(id); // unite o lavorate nel frattempo
  const altra = borsa === 'oggi' ? 'domani' : 'oggi', n = scelte.size;
  return `<h2>Modifica la borsa di ${borsa}</h2>${alfabetico(perPaese(l, paese)).map((g) => `<fieldset><legend>${esc(g.nome)} (${g.tappe.length})</legend>
      <label class="spunta"><input type="checkbox" data-gruppo ${g.tappe.every((t) => scelte.has(t.id)) ? 'checked' : ''}><b>Tutte</b></label>
      ${g.tappe.map((t) => `<label class="spunta"><input type="checkbox" value="${t.id}" ${scelte.has(t.id) ? 'checked' : ''}><span>${indirizzo(t)}<small class="tenue">${esc([t.nome, t.codice].filter(Boolean).join(', '))}</small></span></label>`).join('')}</fieldset>`).join('')}
    <div class="barra"><b id="quante" role="status">${n} scelte</b><div class="riga"><button class="pieno" data-a="spostaBorsa" ${n ? '' : 'disabled'}>Sposta a ${altra}</button><button class="no" data-a="togliBorsa" ${n ? '' : 'disabled'}>Togli</button><button data-a="fineBorsa">Fine</button></div></div>`;
}
document.addEventListener('change', (e) => {
  const c = e.target, f = scelte && c.closest('#lista fieldset');
  if (!f) return;
  const una = [...f.querySelectorAll('input[value]')], tutte = f.querySelector('[data-gruppo]');
  if (c === tutte) una.forEach((x) => { x.checked = c.checked; });
  una.forEach((x) => scelte[x.checked ? 'add' : 'delete'](x.value));
  tutte.checked = una.every((x) => x.checked);
  $('#quante').textContent = `${scelte.size} scelte`;
  document.querySelectorAll('.barra [data-a=spostaBorsa],.barra [data-a=togliBorsa]').forEach((b) => { b.disabled = !scelte.size; });
});
// --- Percorso ---
const pezzi = () => { const p = pronte(); return { dentro: p.filter((t) => t.ordine != null), nuove: p.filter((t) => t.ordine == null) }; };
const nomePartenza = () => percorso.partenza?.nome || 'dove sono adesso';
// A giro iniziato la partenza scelta non conta più: si continua da dove si è.
const iniziato = () => [...tappe.values()].some((t) => t.esito && t.ordine != null && t.quando > Math.max(percorso.creato || 0, new Date().setHours(0, 0, 0, 0))); // il giro di ieri non è quello di oggi
function giro() {
  const st = storico(), n = daControllare().length, l = inLettura().filter((t) => inBorsa(t)).length, { dentro, nuove } = pezzi();
  const fatte = fatteOggi().reverse();
  if (scegliPunto) return '<div class="carta"><b>Tocca sulla mappa il punto di partenza.</b><button class="largo" style="margin-top:10px" data-a="annullaPunto">Annulla</button></div>';
  const giri = fermate(dentro), paesi = blocchi(giri, paese), g = paesi.flatMap((b) => gruppi(b.tappe, FERMATE).map((x) => ({ ...x, da: x.da + b.da, a: x.a + b.da, nome: b.nome }))), senza = giri.filter((f) => f.lat == null).length, tutte = giri.length + fermate(nuove).length;
  return `${l ? `<div class="carta">Buste ancora in lettura: ${l}. Aspetta che finiscano.</div>` : ''}
    ${n ? `<div class="carta">${n === 1 ? '1 busta resta' : `${n} buste restano`} fuori dal percorso finché non controlli i dati.</div>${incerte(n)}` : ''}
    ${dentro.length ? `<button class="pieno largo" style="min-height:68px;font-size:19px;margin-bottom:8px" data-a="iniziaGiro">${iniziato() ? 'Riprendi' : 'Inizia'} il giro</button>` : ''}
    ${dentro.length + nuove.length ? `<button class="largo parti" data-a="partenza"><span class="num via" aria-hidden="true">P</span><span><small>Parto da</small><b>${esc(nomePartenza())}</b></span><span class="cambia">Cambia</span></button>
    <button class="${dentro.length ? '' : 'pieno '}largo" data-a="ordina">${dentro.length ? 'Ricrea il percorso più corto' : 'Crea il percorso'} (${tutte === 1 ? '1 fermata' : `${tutte} fermate`})</button>` : ''}
    ${!aperte().some((t) => inBorsa(t)) ? '<div class="carta">Non ci sono buste da consegnare oggi. Inseriscile prima in Buste.<button class="largo" style="margin-top:10px" data-vai="percorsi">Vai a Buste</button></div>' : ''}
    ${g.length ? `<h2>Apri in Google Maps</h2>${g.length > 1 ? `<p class="tenue" style="margin:0 0 8px">Google Maps prende al massimo ${FERMATE} fermate per volta: finito un gruppo, apri il successivo.</p>` : ''}
      <div class="gruppi">${g.map((x, i) => `<a class="btn" target="_blank" rel="noopener" href="${esc(linkMaps(x.punti, i || iniziato() || !percorso.partenza?.nome ? null : percorso.partenza))}"><span>${esc(x.nome)}<br>${x.da === x.a ? `Tappa ${x.da}` : `Tappe ${x.da}-${x.a}`}</span></a>`).join('')}</div>
      ${senza ? `<p class="avviso">${senza === 1 ? '1 tappa non ha' : `${senza} tappe non hanno`} una posizione: in Google Maps non c'è.</p>` : ''}` : ''}
    ${nuove.length ? `<h2>${dentro.length ? 'Aggiunte dopo' : 'Da mettere in ordine'}</h2>${dentro.length ? `<button class="pieno largo" data-a="aggiungiAlGiro">Metti nel giro senza cambiare l'ordine (${nuove.length})</button>` : ''}${nuove.map((t) => riga(t, 0, st)).join('')}` : ''}
    ${dentro.length ? `<h2>Il tuo giro</h2><p class="tenue" style="margin:0">Per spostare una tappa trascina la maniglia a destra, oppure toccala per scegliere il numero.</p>
      ${percorso.stima ? `<p class="avviso">${esc(percorso.stima)}</p>` : ''}
      <div id="tappe">${paesi.map((b) => { const buste = b.tappe.flatMap((f) => f.tappe); return `<h3>${esc(b.nome)} <span class="num">${buste.length}</span>${b.tappe.length < buste.length ? `<small class="tenue">in ${b.tappe.length === 1 ? '1 fermata' : `${b.tappe.length} fermate`}</small>` : ''}${fuori(b.nome, buste)}</h3>${b.tappe.map((f, k) => rigaFermata(f, b.da + k, st)).join('')}`; }).join('')}</div>` : ''}
    ${fatte.length ? `<h2>Fatte oggi</h2>${fatte.map((t) => riga(t)).join('')}` : ''}`;
}
const mostraNota = (t) => { const n = notaDi(t); return n?.testo ? `<span class="avviso notaposto">Nota sull'indirizzo: ${esc(n.testo)}</span>` : ''; };
function mostraOrari(t) {
  const { volte, solito } = orari(t, storico());
  if (!volte.length) return '';
  const ora = (q) => new Date(q).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  return `<span class="orari">${solito ? `<b>Di solito c'è tra le ${solito.da} e le ${solito.a}</b> (${solito.n} volte su ${volte.length})<br>` : ''}Consegnata qui: ${volte.slice(0, 3).map(ora).join('; ')}</span>`;
}
function moduloNota(t) {
  const f = $('#foglio'), n = notaDi(t);
  delete f.dataset.id;
  f.innerHTML = `<h2 style="margin-top:0">Palazzo e nota</h2><b>${indirizzo(t)}</b>
    ${t.civico ? '' : '<span class="avviso">Senza numero civico: la nota comparirà su tutte le buste di questa via senza numero.</span>'}
    <form>${t.civico ? `<label for="npal">Nome del palazzo o condominio</label><input id="npal" autocomplete="off" autocapitalize="words" value="${esc(n?.palazzo)}" placeholder="Es. Palazzo Verdi">` : ''}
    ${t.comune ? `<label for="naltro">Altro nome della strada</label><input id="naltro" autocomplete="off" autocapitalize="words" value="${esc(mioNome(t)?.nome)}" placeholder="Es. come si chiamava prima">
    <p class="tenue" style="margin:4px 0">Vale per tutta la strada, a ogni civico.</p>` : ''}
    <label for="nota">Cosa ricordare qui</label><input id="nota" autocomplete="off" value="${esc(n?.testo)}" placeholder="Es. citofono rotto, suonare al vicino, cane">
    <p class="tenue" style="margin:4px 0">Ricompare su ogni busta per questo indirizzo. Per togliere qualcosa svuota il campo.</p>
    <button class="pieno largo">Salva</button><button type="button" class="largo" style="margin-top:8px" data-a="tornaScheda" data-id="${t.id}">Indietro</button></form>`;
  microfoni(f);
  f.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    if ($('#naltro')) await salvaNome(t, $('#naltro').value.trim());
    await salvaNota(t, $('#nota').value.trim(), $('#npal')?.value.trim() || '');
    AZIONI.tornaScheda({ id: t.id });
    avvisa('Salvato per questo indirizzo.');
  };
  if (!f.open) f.showModal(); f.scrollTop = 0;
}
const linkNaviga = (t) => linkMaps([`${t.lat},${t.lon}`]);
// --- Prossima tappa: una fermata per volta, pulsanti sotto il pollice ---
let scelta = null, fatta = null, arrivo = null; // busta toccata nel palazzo, ultimo esito (per annullarlo), avviso "paese finito"
function tappaOra() {
  const giri = fermate(pezzi().dentro), f = giri[0], u = tappe.get(fatta);
  const ultimo = u?.esito ? '<button data-a="annullaUltimo">Annulla esito</button>' : '';
  if (!f) {
    const resta = aperte().filter((t) => inBorsa(t)).length;
    return `<div id="tappa"><h2 class="grande">Giro finito</h2>${resta ? `<span class="avviso">${resta === 1 ? '1 busta di oggi è rimasta' : `${resta} buste di oggi sono rimaste`} fuori dal giro.</span>` : '<p>Nessuna busta di oggi da consegnare.</p>'}
      <div class="barra"><div class="riga">${ultimo}</div><button class="pieno largo" data-a="esciGiro">Torna al percorso</button></div></div>`;
  }
  const t = f.tappe.find((x) => x.id === scelta) || f.tappe[0], n = f.tappe.length, posto = postoDi(t), st = storico();
  const fuoriGiro = aperte().filter((x) => luogo(x) === luogo(t) && !f.tappe.includes(x)).length, forse = posto ? 0 : postiPer(t, posti).possibili.length;
  return `<div id="tappa"><div class="riga su"><button data-a="esciGiro">Esci</button>${ultimo}<button data-a="salta">Salta</button></div>
    ${arrivo?.id === f.id ? `<span class="altrove" role="status">${esc(arrivo.testo)}</span>` : ''}
    <p class="tenue">${giri.length === 1 ? 'Ultima fermata' : `Restano ${giri.length} fermate`}, ${esc(paese(f))}</p>
    <h2 class="grande">${posto ? esc(posto.dove) : esc(conDoppio(t))}</h2>
    ${posto ? `<p class="tenue">Sulla busta: ${indirizzo(t)}</p>` : ''}
    ${t.lat == null ? '<span class="avviso">Via non in mappa: Naviga non c\'è.</span>' : t.precisione === 'via' || t.precisione === 'vicino' ? '<p class="tenue">Posizione stimata</p>' : ''}
    ${mostraNota(t)}${mostraOrari(t)}
    ${fuoriGiro ? `<span class="avviso">Qui hai ${fuoriGiro === 1 ? 'un\'altra busta' : `altre ${fuoriGiro} buste`} fuori dal giro.</span>` : ''}
    ${n > 1 ? `<h3>${n} buste qui: tocca quella che hai in mano</h3>` : ''}
    ${f.tappe.map((x) => `<${n > 1 ? `button aria-pressed="${x === t}" data-a="scegli" data-id="${x.id}"` : 'div'} class="destinatario"><b>${esc(x.nome || 'Nome non letto')}</b>${x.codice ? `<small>Codice ${esc(x.codice)}</small>` : ''}${x.nota ? `<small>${esc(x.nota)}</small>` : ''}${precedenti(x)}${avvisi(x, st).slice(-1).map((a) => `<span class="avviso">Già "${ESITI[a.esito].nome}" il ${dataOra(a.quando)}</span>`).join('')}</${n > 1 ? 'button' : 'div'}>`).join('')}
    ${forse ? '<span class="avviso">Qui qualcuno è stato trovato altrove: premi Altro per vedere chi.</span>' : ''}
    <div class="barra">
      ${n > 1 ? `<small class="tenue">Esito per ${esc(t.nome || 'la busta scelta')}</small>` : ''}
      <div class="riga">${t.lat != null ? `<a class="btn pieno" target="_blank" rel="noopener" href="${esc(linkNaviga(t))}">Naviga</a>` : ''}<button data-a="altro" data-id="${t.id}">Altro</button></div>
      <div class="riga">${[['assente', 'Assente'], ['sconosciuto', 'Sconosciuto']].map(([k, nome]) => `<button class="no" data-a="esito" data-e="${k}" data-id="${t.id}">${nome}</button>`).join('')}</div>
      <button class="ok largo" data-a="esito" data-e="consegnata" data-id="${t.id}">Consegnata</button></div></div>`;
}
function rigaFermata(f, i, st) {
  const n = f.tappe.length, posto = postoDi(f);
  return `<div class="rt" data-id="${f.id}">${n === 1 ? riga(f.tappe[0], i + 1, st) : `<div class="palazzo"><div class="testa"><span class="num">${i + 1}</span><span><b>${posto ? esc(posto.dove) : indirizzo(f)}</b><small class="tenue">${n} buste, una fermata</small>${posto ? '' : mostraNota(f)}</span></div>${f.tappe.map((t) => riga(t, 0, st, !posto)).join('')}</div>`}<button class="maniglia" data-a="sposta" data-id="${f.id}" aria-label="Sposta la tappa ${i + 1}"><svg class="i" aria-hidden="true"><path d="M5 8h14M5 12h14M5 16h14"/></svg></button></div>`;
}
// Buste dello stesso paese che il giro non mostra: da controllare, aggiunte dopo, borsa di domani.
function fuori(nome, dentro) {
  const n = aperte().filter((t) => paese(t) === nome && !dentro.includes(t) && !(t.stato === 'pronta' && t.ordine != null && !perDomani(t))).length;
  return n ? `<small class="avviso">${n === 1 ? 'Un\'altra busta' : `Altre ${n} buste`} qui, fuori dal giro</small>` : '';
}
function mostraGiro() {
  $('#giro').innerHTML = giro();
  const { dentro, nuove } = pezzi(), casa = $('#mappa');
  const punti = [...fermate(dentro).map((t, i) => ({ t, n: i + 1 })), ...nuove.map((t) => ({ t }))].filter(({ t }) => t.lat != null)
    .map(({ t, n }) => ({ n, id: t.id, lat: t.lat, lon: t.lon, descrizione: `${conDoppio(t)}${t.tappe?.length > 1 ? `, ${t.tappe.length} buste` : ''}` }));
  casa.hidden = !punti.length;
  if (!punti.length) return;
  const parte = percorso.partenza?.lat != null && !iniziato() ? percorso.partenza : null;
  disegna(casa, punti, parte, {
    linea: dentro.length > 0 && !nuove.length,
    apri(id) { if (scegliPunto) return; fila = fermate(dentro).flatMap((f) => f.tappe.map((t) => t.id)); scheda(tappe.get(id)); },
    tocca(p) { if (scegliPunto) { scegliPunto = false; parti({ nome: 'punto scelto sulla mappa', ...p }); } },
  }).catch(() => { casa.innerHTML = '<div class="carta">La mappa si vede solo con internet. L\'elenco funziona lo stesso.</div>'; });
}
async function parti(p) {
  percorso.partenza = p; await salvaPercorso(); chiudi(); mostra(); scrollTo(0, 0);
  avvisa(pezzi().dentro.length ? 'Partenza cambiata. L\'ordine è rimasto uguale: premi Ricrea per rifarlo da qui.' : 'Partenza scelta. Ora crea il percorso.');
}
function moduloPartenza() {
  const f = $('#foglio'), { dentro, nuove } = pezzi(), giri = fermate(dentro), l = [...giri, ...fermate(nuove)].filter((t) => t.lat != null);
  delete f.dataset.id;
  f.innerHTML = `<h2 style="margin-top:0">Da dove parti?</h2>
    <button class="pieno largo" data-a="partiQui">Da dove sono adesso</button>
    <button class="largo" style="margin-top:8px" data-a="partiMappa" ${l.length ? '' : 'disabled'}>Tocco un punto sulla mappa</button>
    <form><h2>Da un indirizzo</h2>
    <label for="pvia">Via</label><input id="pvia" list="vie" required autocomplete="off">
    <label for="pciv">Numero civico</label><input id="pciv" autocomplete="off">
    <label for="pcom">Comune</label><input id="pcom" list="comuni" required autocomplete="off">
    <button class="largo" style="margin-top:14px">Parti da questo indirizzo</button></form>
    ${l.length ? `<h2>Da una tappa</h2><label for="ptappa">Tappa</label><select id="ptappa">${l.map((t) => `<option value="${t.id}">${t.ordine != null ? `${giri.indexOf(t) + 1}. ` : ''}${indirizzo(t)}</option>`).join('')}</select>
    <button class="largo" style="margin-top:8px" data-a="partiTappa">Parti da questa tappa</button>` : ''}
    <button class="largo" style="margin-top:16px" data-a="chiudi">Chiudi</button>`;
  microfoni(f);
  f.querySelector('form').onsubmit = (e) => {
    e.preventDefault();
    const via = $('#pvia').value.trim(), civico = $('#pciv').value.trim(), comune = $('#pcom').value.trim(), x = posizione(via, civico, zone, storico(), comune);
    if (x.lat == null) return avvisa('Non trovo questa via sulla mappa. Controlla via e comune, oppure tocca il punto sulla mappa.');
    return parti({ nome: `${via} ${civico}, ${comune}`, lat: x.lat, lon: x.lon });
  };
  if (!f.open) f.showModal(); f.scrollTop = 0;
}
async function riordina(giri) {
  const l = giri.flatMap((f) => f.tappe);
  l.forEach((t, i) => { t.ordine = i; });
  await usa('tappe', 'readwrite', (s) => { l.forEach((t) => s.put(t)); });
}
async function spostata(l) { percorso.aMano = true; await riordina(l); await salvaPercorso(); }
function moduloSposta(id) {
  const f = $('#foglio'), dentro = fermate(pezzi().dentro), i = dentro.findIndex((t) => t.id === id);
  if (i < 0) return;
  delete f.dataset.id;
  f.innerHTML = `<h2 style="margin-top:0">Sposta la tappa ${i + 1}</h2><b>${indirizzo(dentro[i])}</b>
    <div class="riga"><button data-a="spostaA" data-id="${id}" data-n="${i - 1}" ${i ? '' : 'disabled'}>Una su</button><button data-a="spostaA" data-id="${id}" data-n="${i + 1}" ${i < dentro.length - 1 ? '' : 'disabled'}>Una giù</button></div>
    <form><label for="nuovon">Sposta al numero (da 1 a ${dentro.length})</label><input id="nuovon" type="number" inputmode="numeric" min="1" max="${dentro.length}" required>
    <button class="pieno largo">Sposta</button></form>
    <button class="largo" style="margin-top:8px" data-a="chiudi">Chiudi</button>`;
  f.querySelector('form').onsubmit = (e) => { e.preventDefault(); AZIONI.spostaA({ id, n: $('#nuovon').value - 1 }); };
  if (!f.open) f.showModal(); f.scrollTop = 0;
}
// Trascinare una tappa: si muovono le altre righe, quella presa resta dov'è nel documento e non perde il dito.
let presa = null, lasciata = 0;
document.addEventListener('pointerdown', (e) => {
  const m = e.target.closest('.maniglia');
  if (!m || presa || e.button) return;
  const r = m.closest('.rt'), y0 = e.clientY;
  let y = y0, mossa = false;
  presa = r;
  m.setPointerCapture(e.pointerId);
  const segui = (x) => { y = x.clientY; };
  const passo = () => {
    if (presa !== r) return;
    if (!mossa && Math.abs(y - y0) > 8) { mossa = true; r.classList.add('presa'); }
    if (mossa) {
      if (y < 110) scrollBy(0, -14); else if (y > innerHeight - 150) scrollBy(0, 14);
      const meta = (x) => { const q = x.getBoundingClientRect(); return q.top + q.height / 2; };
      for (let p; (p = r.previousElementSibling) && y < meta(p);) r.after(p);
      for (let p; (p = r.nextElementSibling) && y > meta(p);) r.before(p);
    }
    requestAnimationFrame(passo);
  };
  const fine = async (x) => {
    m.removeEventListener('pointermove', segui); m.removeEventListener('pointerup', fine); m.removeEventListener('pointercancel', fine);
    presa = null;
    if (!mossa) return;
    lasciata = Date.now();
    if (x.type === 'pointerup') { const giri = new Map(fermate(pezzi().dentro).map((f) => [f.id, f])); await spostata([...$('#tappe').children].map((q) => giri.get(q.dataset.id)).filter(Boolean)); }
    mostraGiro();
  };
  m.addEventListener('pointermove', segui); m.addEventListener('pointerup', fine); m.addEventListener('pointercancel', fine);
  requestAnimationFrame(passo);
});
const semplice = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); // "nicolo" trova "Nicolò"
function elencoPosti() {
  const q = semplice($('#cercaposto').value).trim();
  const l = [...posti].reverse().filter((p) => semplice(`${p.nome} ${conDoppio(p)} ${p.comune || ''} ${p.dove}`).includes(q));
  $('#elencoposti').innerHTML = l.map((p) => `<button class="tappa" data-a="apriPosto" data-id="${p.id}"><span>${p.nome ? `<b>${esc(p.nome)}</b>` : ''}
    <small>Scritto sulla busta:</small> ${p.via ? `${esc(conDoppio(p))}${p.comune ? `, ${esc(p.comune)}` : ''}` : 'non indicato'}<br><small>Trovato a:</small> <span class="pos">${esc(p.dove)}</span><br>
    <small>${new Date(p.quando).toLocaleDateString('it-IT')}${p.lat != null ? (p.precisione && p.precisione !== 'civico' ? ', posizione stimata' : ', posizione salvata') : ', senza posizione'}</small></span></button>`).join('')
    || `<div class="carta">${q ? 'Nessun risultato.' : 'Ancora nessun posto registrato.'}</div>`;
}
function riga(t, n, st, breve) { // breve: l'indirizzo è già scritto sopra
  const a = st ? avvisi(t, st) : [], ultimo = a.at(-1), e = ESITI[t.esito], posto = postoDi(t);
  const forse = st && !posto ? postiPer(t, posti).possibili.length : 0;
  const dubbio = { vicino: 'Posizione stimata dal civico vicino', via: 'Posizione stimata: centro della via', nessuna: 'Via non in mappa: messa in fondo' }[t.precisione];
  return `<button class="tappa" data-a="apri" data-id="${t.id}">${n ? `<span class="num">${n}</span>` : ''}<span>${breve ? '' : `<b>${indirizzo(t)}</b>`}${t.nome ? `<span class="chi">${esc(t.nome)}</span>` : st ? '<small>Nome non letto</small><br>' : ''}${t.codice ? `<small>Codice ${esc(t.codice)}</small><br>` : ''}${precedenti(t)}
    ${posto ? `<span class="altrove">Vai a: ${esc(posto.dove)}${posto.nome ? ` (${esc(posto.nome)})` : ''}</span>` : ''}${st && !breve ? mostraNota(t) : ''}${forse ? '<span class="avviso">Qui qualcuno è stato trovato altrove: tocca per vedere chi</span>' : ''}
    ${t.nota ? `<small>${esc(t.nota)}</small><br>` : ''}${e ? `<span class="${e.positivo ? 'pos' : 'neg'}">${e.nome}</span> <small>${dataOra(t.quando)}${t.gps ? ', GPS ±' + t.gps.acc + ' m' : ', senza GPS'}</small>` : dubbio ? `<small>${dubbio}</small>` : ''}
    ${ultimo ? `<span class="avviso">Già "${ESITI[ultimo.esito].nome}" il ${new Date(ultimo.quando).toLocaleDateString('it-IT')}${ultimo.nota ? ': ' + esc(ultimo.nota) : ''}${a.length > 1 ? ` (${a.length} volte)` : ''}</span>` : ''}</span></button>`;
}
const precedenti = (t) => (t.precedenti || []).map((p) => `<span class="avviso">Già "${ESITI[p.esito].nome}" il ${dataOra(p.quando)}</span>`).join('');
function conti() {
  const st = storico(), blocco = (nome, l) => { const ok = l.filter((t) => ESITI[t.esito].positivo).length; return `<b>${nome}:</b> ${l.length} lavorate, <span class="pos">${ok} consegnate</span>, <span class="neg">${l.length - ok} no</span>`; };
  const mese = new Date(new Date().setHours(0, 0, 0, 0)).setDate(1);
  return blocco('Oggi', fatteOggi()) + '<br>' + blocco('Questo mese', st.filter((t) => t.quando >= mese));
}
// Città e vie aperte restano aperte dopo una modifica. Le buste di una via si disegnano quando si apre: in un anno sono migliaia.
let cercato = '', vie = new Map();
const aperti = new Set();
const gruppo = (k, nome, l, dentro) => { const ok = l.filter((t) => ESITI[t.esito].positivo).length; return `<details data-gruppo="${esc(k)}" ${aperti.has(k) ? 'open' : ''}><summary>${esc(nome)} <span class="num">${l.length}</span><small class="tenue">${ok} sì, ${l.length - ok} no</small></summary>${dentro}</details>`; };
document.addEventListener('toggle', (e) => {
  const d = e.target, k = d.dataset?.gruppo;
  if (!k) return;
  aperti[d.open ? 'add' : 'delete'](k);
  if (d.open && vie.has(k) && !d.querySelector('.tappa')) d.insertAdjacentHTML('beforeend', vie.get(k).map((t) => riga(t)).join(''));
}, true);
function lavorate() {
  vie = new Map();
  return perCittaVia(storico()).map(([c, l]) => gruppo(c, c, l.flatMap(([, x]) => x), `<div class="vie">${l.map(([v, x]) => {
    const k = `${c}|${v}`; vie.set(k, x);
    return gruppo(k, v, x, aperti.has(k) ? x.map((t) => riga(t)).join('') : '');
  }).join('')}</div>`)).join('') || '<p class="tenue">Qui compaiono le buste con un esito.</p>';
}
function trovate() {
  cercato = $('#cerca').value;
  const q = semplice(cercato).trim();
  if (!q) { $('#trovate').innerHTML = lavorate(); return; }
  const l = storico().reverse().filter((t) => { const testo = semplice(`${t.codice || ''} ${t.nome || ''} ${conDoppio(t)} ${t.comune || ''} ${t.nota} ${ESITI[t.esito].nome}`); return q.split(/\s+/).every((p) => testo.includes(p)); });
  $('#trovate').innerHTML = `<p class="tenue" role="status">${l.length ? `${l.length === 1 ? '1 busta trovata' : `${l.length} buste trovate`}${l.length > 50 ? ', qui le ultime 50: aggiungi una parola' : ''}` : 'Nessun risultato.'}</p>${l.slice(0, 50).map((t) => riga(t)).join('')}`;
}
const bollo = (n, testo) => `${n}<span class="sr"> ${testo}</span>`;
const quante = () => bollo(aperte().filter((t) => inBorsa(t)).length, `da consegnare ${qui()}`);
function conteggi() {
  if (presa || $('#foglio').open || !['casa', 'percorsi', 'giro'].includes(vista)) return;
  if (vista === 'giro') mostraGiro();
  else if (vista === 'casa') $('#casa').innerHTML = casa();
  else { $('#borse').innerHTML = borse(); $('#lista').innerHTML = lista(); $('#ultima').innerHTML = ultimaFoto(); }
  $('#sotto').innerHTML = quante();
}
// Passaggi fluidi: la schermata nuova è già al suo posto e si può toccare subito, l'animazione è solo sopra.
const ORDINE = ['casa', 'percorsi', 'giro', 'tappa', 'posti', 'lavorate', 'altro'];
let mostrata = null; // schermata e fermata viste per ultime: se non cambiano, niente animazione
function scivola() {
  const f = vista === 'tappa' ? fermate(pezzi().dentro)[0] : null;
  const ora = { vista, fermata: f ? luogo(f) : '' }, prima = mostrata;
  mostrata = ora;
  if (!prima || (prima.vista === ora.vista && prima.fermata === ora.fermata) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const stessa = prima.vista === ora.vista, verso = !stessa && ORDINE.indexOf(ora.vista) < ORDINE.indexOf(prima.vista) ? -1 : 1;
  // Da una fermata all'altra i pulsanti in basso restano fermi sotto il pollice.
  const cosa = stessa ? document.querySelectorAll('#tappa > :not(.barra)') : [$('#vista')];
  for (const e of cosa) e.animate([{ opacity: 0, transform: `translateX(${verso * 32}px)` }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2,0,0,1)' });
}
function mostra() {
  try { disegnaVista(); } catch (e) { // una schermata rotta non deve lasciare l'app bianca
    console.error(e);
    $('#vista').innerHTML = '<div class="carta"><b>Questa schermata non si apre.</b><p>Le buste sono ancora sul telefono. Salva una copia e mandala a chi segue l\'app.</p><button class="pieno largo" data-a="esporta">Salva copia</button></div>';
  }
}
function disegnaVista() {
  $('#titolo').textContent = VISTE[vista][0];
  $('#sotto').innerHTML = { posti: bollo(posti.length, 'registrati'), altro: '', lavorate: bollo(storico().length, 'lavorate') }[vista] ?? quante();
  $('#vista').innerHTML = VISTE[vista][1]();
  document.querySelectorAll('nav button, header button').forEach((b) => (b.dataset.vai === vista ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  if (vista === 'giro') mostraGiro();
  if (vista === 'percorsi') { $('#borse').innerHTML = borse(); $('#lista').innerHTML = lista(); $('#ultima').innerHTML = ultimaFoto(); if (flusso) $('video').srcObject = flusso; }
  if (vista === 'posti') elencoPosti();
  if (vista === 'lavorate') trovate();
  microfoni($('#vista'));
  scivola();
}
const chiudi = () => $('#foglio').close();
// Solo a scheda aperta: chiusa, il campo resta nella pagina con la nota della busta di prima.
const notaAperta = () => $('#foglio[open] #nota')?.value.trim();
// Buste da scorrere senza tornare all'elenco: 'controlla' oppure gli id nell'ordine mostrato.
let fila = [], cambiata = 0;
const rimandate = new Set(); // da controllare, lasciate per dopo in questo passaggio
function avanti(id) {
  if (vista === 'tappa') return fermataDopo(tappe.get(id));
  const i = fila.indexOf(id), t = fila === 'controlla' ? daControllare().find((x) => !rimandate.has(x.id))
    : [...fila.slice(i + 1), ...fila.slice(0, i + 1)].map((x) => tappe.get(x)).find((x) => x && x.stato === 'pronta' && !x.esito);
  const prima = fila.length && fila !== 'controlla' && tappe.get(id);
  cambiata = Date.now();
  if (prima && (!t || paese(t) !== paese(prima))) return lascia(paese(prima), t);
  if (!t) return chiudi();
  if (fila === 'controlla') modulo(t, true); else scheda(t);
}
const ridisegna = () => ($('#foglio').open ? chiudi() : mostra()); // alla chiusura la schermata sotto si ridisegna da sola
function fermataDopo(t) { // t: busta appena lavorata
  const ora = fermate(pezzi().dentro)[0];
  cambiata = Date.now(); scelta = null;
  scrollTo(0, 0);
  if (t?.esito) { fatta = t.id; if (!ora || paese(ora) !== paese(t)) return lascia(paese(t), ora); }
  ridisegna();
}
// Prima di cambiare paese: cosa resta qui, in qualunque borsa o stato.
function lascia(nome, t) {
  const f = $('#foglio'), resta = aperte().filter((x) => paese(x) === nome), ignote = nome === 'Paese non letto' ? 0 : aperte().filter((x) => paese(x) === 'Paese non letto').length;
  const poi = t ? `Vai a ${esc(paese(t))}` : 'Chiudi';
  if (vista === 'tappa') arrivo = t && { id: t.id, testo: `${nome}: ${resta.length ? 'lasciato' : 'finito'}. Ora ${paese(t)}.` };
  if (!resta.length && !ignote && vista === 'tappa') return ridisegna();
  if (!resta.length && !ignote) return t ? scheda(t, `${nome}: finito. Ora ${paese(t)}.`) : chiudi();
  delete f.dataset.id;
  f.innerHTML = `<h2 style="margin-top:0">Prima di lasciare ${esc(nome)}</h2>
    ${resta.length ? `<p>${resta.length === 1 ? 'Qui hai ancora 1 busta:' : `Qui hai ancora ${resta.length} buste:`}</p>${resta.map((x) => `${riga(x, 0, storico())}${perDomani(x) ? '<small class="tenue">Nella borsa di domani</small>' : x.stato === 'controllare' ? '<small class="tenue">Da controllare</small>' : ''}`).join('')}` : ''}
    ${ignote ? `<span class="avviso">${ignote === 1 ? '1 busta non ha' : `${ignote} buste non hanno`} il paese: controlla se ${ignote === 1 ? 'è' : 'sono'} di qui.</span>` : ''}
    <button class="pieno largo" style="margin-top:12px" data-a="${t ? 'continua' : 'chiudi'}" data-id="${t?.id || ''}">${poi}</button>${t ? '<button class="largo" style="margin-top:8px" data-a="chiudi">Chiudi</button>' : ''}`;
  if (!f.open) f.showModal(); f.scrollTop = 0;
}
$('#foglio').addEventListener('close', () => {
  const t = tappe.get($('#foglio').dataset.id), n = $('#foglio #nota')?.value.trim();
  ascolto?.abort();
  const nota = t && n != null && n !== (t.nota || ''); // scritta e poi Chiudi: non si perde
  if (nota) { t.nota = n; salva(t).then(() => avvisa('Nota salvata.')).finally(() => vecchia && location.reload()); } else if (vecchia) return location.reload(); // l'altra app ha scritto mentre la scheda era aperta
  mostra();
});

function modulo(t, inFila) {
  const f = $('#foglio'), foto = t.foto || (t.id && t.id === ultima && fotoUltima);
  const doppia = t.separata ? null : trovaDoppione(t, [...tappe.values()]);
  delete f.dataset.id;
  f.innerHTML = `<h2 style="margin-top:0">${t.creato ? 'Modifica i dati' : 'Nuova raccomandata'}</h2>
    ${foto ? '<img class="busta" alt="Foto della busta">' : ''}<form>
    ${t.dubbi?.length ? `<span class="avviso">Confronta con la foto: ${esc(t.dubbi.join(', '))}</span>` : ''}
    ${mostraArchivio(t)}
    ${dettaTutto('Rossi Mario via Roma 12 Agropoli')}
    ${doppia ? `<span class="avviso">Stesso codice di: ${indirizzo(doppia.vecchia)} ${esc(doppia.vecchia.nome)}</span>` : ''}
    <label for="fcod">Codice raccomandata</label><input id="fcod" autocomplete="off" autocapitalize="characters" value="${esc(t.codice)}">
    <label for="fnome">Nome e cognome</label><input id="fnome" autocomplete="off" value="${esc(t.nome)}">
    <label for="fvia">Via</label><input id="fvia" list="vie" required autocomplete="off" value="${esc(t.via)}">
    <label for="fciv">Numero civico</label><input id="fciv" autocomplete="off" value="${esc(t.civico)}">
    <label for="fcom">Comune</label><input id="fcom" list="comuni" autocomplete="off" value="${esc(t.comune)}">
    <label for="fnota">Nota (facoltativa)</label><input id="fnota" autocomplete="off" value="${esc(t.nota)}">
    <button class="pieno largo">Salva</button>
    ${inFila && !t.esito ? '<button class="largo" style="margin-top:8px" value="esito">Salva e metti l\'esito</button>' : ''}
    ${inFila && daControllare().some((x) => x.id !== t.id && !rimandate.has(x.id)) ? `<button type="button" class="largo" style="margin-top:8px" data-a="dopo" data-id="${t.id}">Lasciala per dopo</button>` : ''}
    <div class="riga"><button type="button" data-a="chiudi">Chiudi</button>${t.creato ? `<button type="button" class="no" data-a="elimina" data-id="${t.id}">Elimina</button>` : ''}</div></form>`;
  microfoni(f); collegaTutto({ fnome: 'nome', fvia: 'via', fciv: 'civico', fcom: 'comune' });
  if (foto) { const i = f.querySelector('img'); i.onload = i.onerror = () => URL.revokeObjectURL(i.src); i.src = URL.createObjectURL(foto); }
  f.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    if (Date.now() - cambiata < 600) return;
    const via = $('#fvia').value.trim(), civico = $('#fciv').value.trim();
    const codice = $('#fcod').value.trim(), prima = t.civico, era = { lat: t.lat, lon: t.lon };
    if (codice !== (t.codice || '')) { t.codici = codice ? [chiaveCodice(codice)] : []; delete t.separata; }
    Object.assign(t, { codice, nome: $('#fnome').value.trim(), via, civico, comune: nomeComune($('#fcom').value.trim(), zone), nota: $('#fnota').value.trim(), stato: 'pronta' });
    const visto = t.archivio; // già proposto: se il civico è stato cambiato o tolto a mano, vale la mano
    if (visto && (visto !== 'si' || civico !== prima)) t.archivio = '';
    if (visto === undefined) riconosci(t);
    if (!t.esito) colloca(t, postiPer(t, posti, `${t.nome} ${t.nota}`).certo);
    t.id ??= crypto.randomUUID(); t.creato ??= Date.now(); t.giorno ??= oggi();
    delete t.foto; delete t.dubbi;
    const d = t.separata ? null : trovaDoppione(t, [...tappe.values()]);
    const uguale = d && (!d.conflitto || confirm(`Questo codice è già su ${d.vecchia.via} ${d.vecchia.civico}. È la stessa raccomandata? OK: ne resta una, con i dati appena scritti. Annulla: restano separate.`));
    if (uguale) {
      if (d.conflitto) Object.assign(d.vecchia, { nome: t.nome || d.vecchia.nome, via, civico, comune: t.comune });
      await unisci(d.vecchia, t);
    } else { if (d) t.separata = true; await salva(t); }
    const salvata = tappe.get(uguale ? d.vecchia.id : t.id);
    if (!uguale) avvisa(t.archivio === 'si' && !civico ? `Dati salvati. Civico ${t.civico} preso dall'archivio: stessa persona.` : t.ordine != null && !t.esito && !(era.lat != null && t.lat != null && metri(era, t) < 200) ? 'Dati salvati. Nel giro ha ancora il numero di prima: spostala, oppure premi Ricrea il percorso.' : 'Dati salvati.');
    if (!salvata.esito && (inFila ? e.submitter?.value === 'esito' : fila.length)) scheda(salvata); else avanti(t.id);
  };
  if (!f.open) f.showModal(); f.scrollTop = 0;
}
// Altre buste da consegnare nello stesso posto, in qualunque borsa o stato.
function stessoPosto(t) {
  const l = t.esito ? [] : aperte().filter((x) => x.id !== t.id && luogo(x) === luogo(t));
  return l.length ? `<span class="altrove">Qui hai ${l.length === 1 ? 'un\'altra busta' : `altre ${l.length} buste`}: ${l.map((x) => esc(x.nome || 'nome non letto') + (perDomani(x) ? ' (borsa di domani)' : x.stato === 'controllare' ? ' (da controllare)' : '')).join(', ')}</span>` : '';
}
const esiti = (t, positivi) => Object.entries(ESITI).filter(([, e]) => !!e.positivo === positivi).map(([k, e]) => `<button class="${positivi ? 'largo ok' : 'no'}" ${positivi ? 'style="margin:4px 0"' : ''} data-a="esito" data-e="${k}" data-id="${t.id}">${e.corto || e.nome}${t.esito === k ? ' (attuale)' : ''}</button>`).join('');
function scheda(t, finito) {
  const f = $('#foglio'), a = avvisi(t, storico()), posto = postoDi(t);
  f.dataset.id = t.id;
  const forse = posto ? [] : postiPer(t, posti).possibili;
  const naviga = linkNaviga(t);
  f.innerHTML = `${finito ? `<span class="altrove" role="status">${esc(finito)}</span>` : ''}<h2 style="margin:0">${indirizzo(t)}</h2>${attesa(t)}${t.nome ? `<span class="chi">${esc(t.nome)}</span>` : ''}${t.codice ? `<small class="tenue">Codice ${esc(t.codice)}</small>` : ''}
    ${a.map((s) => `<span class="avviso">${ESITI[s.esito].nome}, ${dataOra(s.quando)}${s.nota ? ': ' + esc(s.nota) : ''}</span>`).join('')}
    ${posto ? `<span class="altrove">Vai a: ${esc(posto.dove)}${posto.nome ? ` (${esc(posto.nome)})` : ''}</span>` : ''}
    ${t.esito ? '' : forse.map((p) => `<button class="largo" style="margin-top:8px" data-a="usaPosto" data-id="${t.id}" data-p="${p.id}">È per ${esc(p.nome || 'tutti')}: vai a ${esc(p.dove)}</button>`).join('')}
    ${mostraArchivio(t)}${stessoPosto(t)}${mostraNota(t)}${t.esito ? '' : mostraOrari(t)}
    <details class="note" ${t.nota ? 'open' : ''}><summary>Note e nome del palazzo</summary><label for="nota">Nota su questa busta (facoltativa)</label><input id="nota" autocomplete="off" value="${esc(t.nota)}">
      ${t.via ? `<button class="largo" style="margin-top:8px" data-a="notaPosto" data-id="${t.id}">Palazzo, altro nome o nota sull'indirizzo</button>` : ''}</details>
    <h2 class="esito">Consegnata</h2>${esiti(t, true)}
    <h2 class="esito">Non consegnata</h2><div class="esiti">${esiti(t, false)}</div>
    ${t.esito || !t.via ? '' : `<button class="largo" style="margin-top:16px" data-a="altrove" data-id="${t.id}">Trovato in un posto diverso</button>`}
    <div class="riga">${t.lat != null && !t.esito ? `<a class="btn" target="_blank" rel="noopener" href="${naviga}">Naviga</a>` : ''}<button data-a="modifica" data-id="${t.id}" ${t.stato === 'lettura' ? 'hidden' : ''}>Modifica i dati</button></div>
    ${t.esito ? `<button class="largo" data-a="riapri" data-id="${t.id}">Annulla esito</button>` : ''}
    <button class="largo" style="margin-top:8px" data-a="chiudi">Chiudi</button>`;
  microfoni(f);
  if (!f.open) f.showModal(); f.scrollTop = 0;
}

// Registra un posto diverso. Con t: arriva da una tappa del percorso, che viene chiusa come consegnata.
function moduloPosto(p, t) {
  const f = $('#foglio'), nuovo = !p.id;
  delete f.dataset.id;
  f.innerHTML = `<h2 style="margin-top:0">${nuovo ? 'Trovato in un posto diverso' : 'Posto diverso'}</h2><form>
    ${dettaTutto('Rossi Mario via Roma 12 Agropoli trovato in via Verdi 8')}
    <label for="pnome">Destinatario</label><input id="pnome" autocomplete="off" value="${esc(p.nome)}">
    <p class="tenue" style="margin:4px 0">Basta il cognome. Se lo lasci vuoto vale per tutte le buste a quell'indirizzo.</p>
    <label for="pvia">Via scritta sulla busta</label><input id="pvia" list="vie" required autocomplete="off" value="${esc(p.via)}">
    <label for="pciv">Numero civico scritto</label><input id="pciv" autocomplete="off" value="${esc(p.civico)}">
    <label for="pcom">Comune</label><input id="pcom" list="comuni" autocomplete="off" value="${esc(p.comune)}">
    <label for="pdove">Dove l'hai trovato</label><input id="pdove" required autocomplete="off" value="${esc(p.dove)}" placeholder="Es. Via Verdi 8, oppure bar in piazza">
    <label class="spunta"><input type="checkbox" id="pqui" ${nuovo ? 'checked' : ''}> Sono qui adesso: ${nuovo ? 'salva' : 'aggiorna'} la posizione GPS</label>
    <button class="pieno largo">Salva${t ? ' e segna consegnata' : ''}</button>
    <div class="riga"><button type="button" data-a="chiudi">Chiudi</button>${nuovo ? '' : `<button type="button" class="no" data-a="eliminaPosto" data-id="${p.id}">Elimina</button>`}</div></form>`;
  microfoni(f); collegaTutto({ pnome: 'nome', pvia: 'via', pciv: 'civico', pcom: 'comune', pdove: 'dove' });
  f.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    const b = e.submitter || f.querySelector('.pieno'), qui = $('#pqui').checked, dovera = p.dove;
    b.disabled = true; b.textContent = qui ? 'Prendo la posizione…' : 'Salvo…';
    Object.assign(p, { nome: $('#pnome').value.trim(), via: $('#pvia').value.trim(), civico: $('#pciv').value.trim(), comune: nomeComune($('#pcom').value.trim(), zone), dove: $('#pdove').value.trim() });
    if (p.dove !== dovera) p.lat = p.lon = null;
    let gps;
    try { // prima si salva, poi si aspetta il GPS: fino a 15 secondi, e intanto l'app può essere chiusa
      p.id ??= crypto.randomUUID(); p.quando ??= Date.now(); p.modificata = Date.now();
      posti = posti.some((x) => x.id === p.id) ? posti.map((x) => (x.id === p.id ? p : x)) : [...posti, p];
      await salvaPosti();
      if (t) { Object.assign(t, { esito: 'consegnata', quando: Date.now(), posto: p.id }); await salva(t); }
      gps = qui ? await dove() : null;
      if (gps) Object.assign(p, { lat: gps.lat, lon: gps.lon, precisione: 'civico' }); else completa(p);
      await salvaPosti();
      // Anche le altre buste aperte di quella persona: con la foto fatta dopo ci andrebbero da sole.
      for (const x of aperte().filter((y) => y.posto === p.id || (nuovo && !y.posto && y.nome && y.via && postiPer(y, [p], y.nome).certo))) await salva(colloca(x, postiPer(x, [p], x.posto ? p.nome : x.nome).certo));
      if (t && gps && t.esito) { t.gps = gps; await salva(t); }
    } catch (x) { b.disabled = false; b.textContent = 'Riprova a salvare'; throw x; }
    if (t) avanti(t.id); else chiudi();
    avvisa(p.lat != null ? 'Salvato con la posizione. Il percorso ne terrà conto.' : 'Salvato, ma senza posizione: il percorso userà l\'indirizzo scritto.');
  };
  if (!f.open) f.showModal(); f.scrollTop = 0;
}

async function ricolloca() {
  posti.forEach(completa); await salvaPosti();
  for (const t of aperte().filter((x) => x.via)) await salva(colloca(t, postoDi(t)));
}
const AZIONI = {
  accendi, chiudi,
  spegni() { spegni(); mostra(); },
  nuovoPosto: () => moduloPosto({ nome: '', via: '', civico: '', dove: '' }),
  apriPosto: (d) => moduloPosto({ ...posti.find((p) => p.id === d.id) }),
  async altrove(d) {
    const t = tappe.get(d.id), scritta = notaAperta();
    if (t.nome && scritta !== undefined && scritta !== (t.nota || '')) { t.nota = scritta; await salva(t); }
    moduloPosto({ nome: t.nome || scritta || '', via: t.via, civico: t.civico, comune: t.comune, dove: '' }, t);
  },
  async usaPosto(d) { const t = tappe.get(d.id); await salva(colloca(t, posti.find((p) => p.id === d.p))); chiudi(); avvisa('Destinazione cambiata. Ricrea il percorso per aggiornare l\'ordine.'); },
  async eliminaPosto(d) {
    if (!confirm('Eliminare questo posto?')) return;
    posti = posti.filter((p) => p.id !== d.id); await salvaPosti();
    for (const t of aperte().filter((x) => x.posto === d.id)) await salva(colloca(t));
    chiudi();
  },
  async scatta(_, b) {
    const v = $('.mira video');
    if (!v?.videoWidth) return avvisa('Un attimo, la fotocamera si sta aprendo.');
    if (scatto) return; // doppio tocco: una busta sola
    scatto = true; b.textContent = 'Tieni fermo…'; b.setAttribute('aria-disabled', true);
    let f;
    scatti++;
    try { f = await fotogramma(v); } finally { scatto = false; b.textContent = 'Scatta'; b.removeAttribute('aria-disabled'); }
    try {
      mostraVisto('', 'Foto presa. Passa alla prossima busta.');
      navigator.vibrate?.(40); // dopo lo scatto: prima muoveva il telefono e sfocava la foto
      $('.mira')?.animate([{ opacity: 0.2 }, { opacity: 1 }], 200);
      await aggiungi(await ritaglia(f, f.width, f.height, true));
    } finally { f.close(); }
  },
  async torcia(_, b) {
    try { await flusso.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: !torcia }] }); torcia = !torcia; } catch { return avvisa('La torcia non risponde.'); }
    b.textContent = `${torcia ? 'Spegni' : 'Accendi'} la torcia`; b.setAttribute('aria-pressed', torcia);
  },
  nuova: () => { fila = []; modulo({ nome: '', via: '', civico: '', nota: '', per: borsa === 'domani' ? domani() : oggi() }); },
  // Dalla Home
  fotografa() { borsa = 'oggi'; scelte = null; vista = 'percorsi'; mostra(); scrollTo(0, 0); return flusso ? null : accendi(); },
  apriBorsa(d) { borsa = d.b; scelte = null; vista = 'percorsi'; mostra(); scrollTo(0, 0); },
  scriviOggi() { borsa = 'oggi'; AZIONI.nuova(); },
  vaiGiro() {
    const { dentro, nuove } = pezzi();
    if (dentro.length && (iniziato() || !nuove.length)) return AZIONI.iniziaGiro();
    vista = 'giro'; mostra(); scrollTo(0, 0);
    if (dentro.length) avvisa(`${nuove.length === 1 ? '1 busta non è' : `${nuove.length} buste non sono`} ancora nel giro: mettile in ordine, poi premi Inizia il giro.`);
    else if (pronte().length) avvisa('Prima crea il percorso, poi premi Inizia il giro.');
  },
  borsa(d) { borsa = d.b; scelte = null; mostra(); },
  modificaBorsa() { scelte = new Set(); conteggi(); },
  fineBorsa() { scelte = null; conteggi(); },
  async spostaBorsa() {
    const l = [...scelte].map((id) => tappe.get(id)).filter(Boolean), verso = borsa === 'oggi' ? 'domani' : 'oggi', per = verso === 'domani' ? domani() : oggi();
    l.forEach((t) => { t.per = per; t.modificata = Date.now(); delete t.ordine; });
    await usa('tappe', 'readwrite', (s) => { l.forEach((t) => s.put(t)); });
    scelte = null; conteggi();
    avvisa(`${l.length === 1 ? '1 busta spostata' : `${l.length} buste spostate`} nella borsa di ${verso}.`);
  },
  async togliBorsa() {
    const l = [...scelte];
    if (!confirm(`Togliere ${l.length === 1 ? '1 busta' : `${l.length} buste`}? Da questa app ${l.length === 1 ? 'viene cancellata' : 'vengono cancellate'}.`)) return;
    await togliTutte(l);
    scelte = null; conteggi();
    avvisa(l.length === 1 ? 'Busta tolta.' : `${l.length} buste tolte.`);
  },
  async iniziaGiro() { percorso.inGiro = oggi(); await salvaPercorso(); fila = []; scelta = fatta = arrivo = null; vista = 'tappa'; mostra(); scrollTo(0, 0); },
  async esciGiro() { delete percorso.inGiro; await salvaPercorso(); vista = 'giro'; mostra(); scrollTo(0, 0); },
  scegli(d) { scelta = d.id; mostra(); },
  altro(d) { scheda(tappe.get(d.id)); },
  async notaPosto(d) { // la nota della busta, se la stava scrivendo, non si perde
    const t = tappe.get(d.id), scritta = notaAperta();
    if (scritta !== undefined && scritta !== (t.nota || '')) { t.nota = scritta; await salva(t); }
    moduloNota(t);
  },
  tornaScheda(d) { scheda(tappe.get(d.id)); },
  async salta() {
    if (Date.now() - cambiata < 600) return;
    cambiata = Date.now();
    const giri = fermate(pezzi().dentro), prima = paese(giri[0]), x = salta(giri, percorso.saltate, paese), poi = paese(x.giro[0]);
    await riordina(x.giro); percorso.saltate = x.saltate; await salvaPercorso();
    scelta = null; scrollTo(0, 0);
    if (poi !== prima) return lascia(prima, x.giro[0]);
    mostra();
    avvisa(x.finito ? 'Le hai saltate tutte: si ricomincia dalla prima.' : 'Fermata rimandata in fondo al paese.');
  },
  async annullaUltimo() { const id = fatta; fatta = null; scelta = id; 
    const t = tappe.get(id);
    if (!t?.esito) return mostra();
    const prima = pezzi().dentro[0]; // dopo un Salta i numeri sono cambiati: deve tornare davanti
    if (prima) t.ordine = prima.ordine - 1;
    const era = ESITI[t.esito].nome;
    if (t.posto) await AZIONI.riapri({ id }); // appena trovato altrove: la destinazione cambia
    else { delete t.esito; delete t.quando; delete t.gps; await salva(t); }
    mostra(); avvisa(`${t.nome || t.via}: tolto "${era}".`);
  },
  continua(d) { if (Date.now() - cambiata > 600 && vista === 'tappa') { cambiata = Date.now(); chiudi(); } else if (Date.now() - cambiata > 600) { cambiata = Date.now(); scheda(tappe.get(d.id)); } },
  controlla() { fila = 'controlla'; rimandate.clear(); avanti(); },
  dopo(d) { rimandate.add(d.id); avanti(d.id); },
  apri(d, b) {
    if (b.closest('#foglio')) { // dall'avviso di fine paese: prima queste, poi il resto del giro
      if (Date.now() - cambiata < 600) return;
      const l = [...b.closest('#foglio').querySelectorAll('[data-a=apri]')].map((x) => x.dataset.id);
      fila = [...l, ...fila.filter((id) => !l.includes(id))];
    } else fila = [...(b.closest('#lista, #giro')?.querySelectorAll('[data-a=apri]') || [])].map((x) => x.dataset.id);
    scheda(tappe.get(d.id));
  },
  modifica(d, b) { if (!b.closest('#foglio')) fila = []; const n = notaAperta(); modulo(tappe.get(d.id)); if (n != null) $('#fnota').value = n; },
  async elimina(d) { if (confirm('Eliminare questa raccomandata?')) { await togli(d.id); avanti(d.id); } },
  async ordina(_, b) {
    if (percorso.aMano && pezzi().dentro.length && !confirm('Hai spostato delle tappe a mano. Ricreare il percorso più corto e perdere il tuo ordine?')) return;
    b.disabled = true;
    let qui = percorso.partenza;
    if (!qui?.nome) {
      b.textContent = 'Cerco la tua posizione…';
      qui = await dove();
      percorso.partenza = qui && { lat: qui.lat, lon: qui.lon };
    }
    b.textContent = 'Calcolo il percorso…';
    await new Promise((ok) => setTimeout(ok, 50)); // il conto tiene fermo lo schermo: prima si vede la scritta
    const tutte = fermate(pronte()), t = await suStrada([...tutte, qui]), giro = ordinaPaesi(tutte, qui, paese, t?.secondi);
    await riordina(giro);
    Object.assign(percorso, { creato: Date.now(), aMano: false, saltate: [], stima: stima(t) }); await salvaPercorso();
    mostra();
    const con = giro.filter((f) => f.lat != null), km = (lunghezza(con, qui, t?.metri) / 1000).toFixed(1).replace('.', ',');
    avvisa(`Percorso pronto: circa ${km} km ${t ? `e ${Math.round(lunghezza(con, qui, t.secondi) / 60)} minuti di guida` : 'in linea d\'aria'}.${qui ? '' : ' GPS non disponibile: parto dalla prima tappa.'}`);
  },
  async aggiungiAlGiro() {
    const { dentro, nuove } = pezzi();
    const giri = fermate(dentro), altre = fermate(nuove), parte = iniziato() ? null : percorso.partenza, t = await suStrada([...giri, ...altre, parte]);
    await riordina(altre.reduce((g, f) => {
      const gia = g.find((x) => luogo(x) === luogo(f)); // palazzo già nel giro: si aggiunge lì
      if (gia) { gia.tappe.push(...f.tappe); return g; }
      return inserisciPaese(g, f, parte, paese, t?.secondi);
    }, giri));
    percorso.stima = stima(t); await salvaPercorso();
    mostra(); avvisa(nuove.length === 1 ? 'Tappa messa nel punto più comodo del giro.' : `${nuove.length} tappe messe nei punti più comodi del giro.`);
  },
  partenza: moduloPartenza,
  partiQui: () => parti(null),
  partiMappa() { scegliPunto = true; chiudi(); mostra(); scrollTo(0, 0); },
  annullaPunto() { scegliPunto = false; mostra(); },
  partiTappa() { const t = tappe.get($('#ptappa').value); return parti({ nome: `${t.via} ${t.civico}${t.comune ? `, ${t.comune}` : ''}`, lat: t.lat, lon: t.lon }); },
  sposta(d) { if (Date.now() - lasciata > 400) moduloSposta(d.id); },
  async spostaA(d) {
    const dentro = fermate(pezzi().dentro), i = dentro.findIndex((t) => t.id === d.id);
    if (i >= 0) await spostata(sposta(dentro, i, +d.n));
    chiudi();
  },
  async esito(d) {
    if (Date.now() - cambiata < 600) return; // doppio tocco: non deve finire sulla busta appena apparsa
    const t = tappe.get(d.id), nuovo = !t.esito, { esito, nota, quando: era } = t;
    Object.assign(t, { esito: d.e, nota: notaAperta() ?? t.nota ?? '' });
    if (nuovo) t.quando = Date.now();
    try { await salva(t); } catch (e) { Object.assign(t, { esito, nota, quando: era }); throw e; } // non salvato: la busta resta da fare anche sullo schermo navigator.vibrate?.(40);
    if (!nuovo) return chiudi();
    avanti(t.id);
    avvisa(`${ESITI[d.e].nome}: salvata, prendo la posizione…`);
    const quando = t.quando, gps = await dove();
    const resta = tappe.get(unite.get(t.id) || t.id); // nel frattempo può essere stata unita a un doppione
    if (resta?.quando !== quando) return;
    if (gps) { resta.gps = gps; await salva(resta); }
    conteggi();
    avvisa(gps ? `${ESITI[d.e].nome}: salvata con GPS (±${gps.acc} m).` : 'Esito salvato, ma senza posizione GPS.');
  },
  async riapri(d) { const t = tappe.get(d.id); delete t.esito; delete t.quando; delete t.gps; await salva(colloca(t, postiPer(t, posti, t.nome).certo)); chiudi(); },
  async provincia(_, b) {
    b.disabled = true; b.textContent = 'Carico, può servire un minuto…';
    try {
      const r = await fetch('dati/salerno.json');
      if (!r.ok) throw new Error(r.status);
      const d = await r.json();
      for (const z of Object.values(d.zone)) z.provincia = d.nome;
      zone = { ...zone, ...d.zone };
      await salvaZone(); await ricolloca(); elenco();
      const conStrade = await scaricaStrade().then(() => true, (e) => { console.error(e); return false; });
      mostra();
      avvisa(`Fatto: ${Object.keys(d.zone).length} comuni salvati sul telefono.${conStrade ? '' : ' Le strade per il percorso no: riprova più tardi.'}`);
    } catch (e) { console.error(e); b.disabled = false; b.textContent = 'Carica tutta la provincia di Salerno'; avvisa('Caricamento non riuscito: controlla internet e riprova.'); }
  },
  async togliComune(d) {
    if (!confirm(`Togliere le vie di ${d.c}? Le raccomandate restano.`)) return;
    delete zone[d.c]; await salvaZone(); elenco(); mostra();
  },
  async scarica(_, b) {
    const nomi = [...new Set($('#comune').value.split(',').map((x) => x.trim().replace(/["\\]/g, '')).filter(Boolean))];
    if (!nomi.length) return avvisa('Scrivi almeno un comune.');
    b.disabled = true;
    const fatti = [], no = [], errori = [];
    for (const [i, comune] of nomi.entries()) {
      b.textContent = `Scarico ${comune} (${i + 1} di ${nomi.length})…`;
      try {
        const q = `[out:json][timeout:60];area["boundary"="administrative"]["admin_level"="8"]["name"="${comune}"]["ref:ISTAT"]->.a;(nwr["addr:housenumber"]["addr:street"](area.a);way["highway"]["name"](area.a);node["place"]["name"](area.a););out tags center;`;
        const chiedi = () => fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: q }) });
        let r = await chiedi();
        if (r.status === 429 || r.status === 504) { await new Promise((ok) => setTimeout(ok, 8000)); r = await chiedi(); }
        if (!r.ok) throw new Error(r.status);
        const dati = (await r.json()).elements, vie = costruisciZona(dati);
        if (!Object.keys(vie).length) { no.push(comune); continue; }
        zone[comune] = { vie, frazioni: frazioniDa(dati).filter((f) => f !== comune) };
        await salvaZone(); fatti.push(comune);
      } catch (e) { console.error(e); errori.push(comune); }
    }
    await ricolloca();
    elenco(); if (vista === 'altro') { mostra(); $('#comune').value = [...no, ...errori].join(', '); }
    avvisa([fatti.length && `Scaricati: ${fatti.join(', ')}.`, no.length && `Non trovati: ${no.join(', ')}. Scrivili per intero, con maiuscole e accenti.`, errori.length && `Da riprovare tra un minuto: ${errori.join(', ')}.`].filter(Boolean).join(' '));
  },
  esporta() {
    const dati = JSON.stringify({ versione: 1, posti, note, nomi, tappe: [...tappe.values()].map(({ foto, ...t }) => (t.stato === 'lettura' ? { ...t, stato: 'controllare' } : t)) });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([dati], { type: 'application/json' })), download: `raccomandate-${oggi()}.json` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },
  async cancella(d) {
    const [nome, quali] = DA_CANCELLARE[d.q], l = quali();
    if (!l.length || !confirm(`${nome}: cancellare per sempre ${l.length} raccomandate? Non si possono recuperare, a meno che tu abbia salvato una copia.`)) return;
    await togliTutte(l.map((t) => t.id));
    mostra(); avvisa(`Cancellate ${l.length} raccomandate.`);
  },
};
function elenco() {
  conNomi(zone, nomi);
  const opzioni = (l) => [...new Set(l)].sort().map((v) => `<option value="${esc(v)}">`).join('');
  $('#comuni').innerHTML = opzioni(Object.keys(zone));
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-a],[data-vai]');
  if (!b) return;
  if (b.dataset.vai) { vista = b.dataset.vai; scegliPunto = false; if (vista !== 'percorsi') spegni(); mostra(); scrollTo(0, 0); } else {
    Promise.resolve(AZIONI[b.dataset.a](b.dataset, b)).catch((x) => { console.error(x); if (!x?.detto) avvisa('Qualcosa non ha funzionato. Riprova.'); });
  }
});
// Con tutta la provincia le vie sono migliaia: suggerisce solo quelle che contengono il testo, nel comune scelto.
function suggerisci(campo) {
  const q = campo.value.toLowerCase().trim(), z = zone[nomeComune($(campo.id === 'fvia' ? '#fcom' : '#pcom').value.trim(), zone)], l = new Set();
  if (q.length > 2) for (const x of z ? [z] : Object.values(zone)) { for (const v in x.vie) if (v.toLowerCase().includes(q)) l.add(v); if (l.size > 200) break; }
  $('#vie').innerHTML = [...l].sort().slice(0, 30).map((v) => `<option value="${esc(v)}">`).join('');
}
document.addEventListener('input', (e) => {
  if (e.target.id === 'fvia' || e.target.id === 'pvia') suggerisci(e.target);
  if (e.target.id === 'cerca') trovate(); if (e.target.id === 'cercaposto') elencoPosti(); });
document.addEventListener('change', async (e) => {
  if (e.target.id === 'file') {
    const rotte = [];
    for (const f of [...e.target.files]) {
      try { const b = await createImageBitmap(f), foto = await ritaglia(b, b.width, b.height); b.close(); await aggiungi(foto); } catch (x) { console.error(x); rotte.push(f.name); }
    }
    e.target.value = '';
    if (rotte.length) avvisa(`${rotte.length === 1 ? '1 foto non aggiunta' : `${rotte.length} foto non aggiunte`}: ${rotte.slice(0, 3).join(', ')}. Rifai la foto dall'app.`);
  }
  if (e.target.id === 'copia') {
    const file = e.target.files[0];
    try {
      const d = JSON.parse(await file.text());
      const buone = d.tappe.map((t) => bustaDaCopia(t, tappe.get(t?.id))).filter(Boolean), lasciate = d.tappe.length - buone.length;
      await usa('tappe', 'readwrite', (s) => { buone.forEach((t) => s.put(t)); });
      buone.forEach((t) => tappe.set(t.id, t));
      const nuovi = (d.posti || []).map(postoDaCopia).filter((n) => n && !piuRecente(posti.find((p) => p.id === n.id), n));
      posti = [...posti.filter((p) => !nuovi.some((n) => n.id === p.id)), ...nuovi];
      await salvaPosti();
      for (const n of (d.note || [])) if (typeof n?.testo === 'string' && typeof n.via === 'string' && !piuRecente(notaDi(n), n)) await salvaNota({ via: n.via, civico: String(n.civico ?? ''), comune: String(n.comune ?? '') }, n.testo.trim(), typeof n.palazzo === 'string' ? n.palazzo.trim() : undefined);
      for (const n of (d.nomi || [])) if ([n?.via, n?.comune, n?.nome].every((x) => typeof x === 'string' && x.trim()) && !piuRecente(mioNome(n), n)) await salvaNome(n, n.nome.trim());
      mostra(); avvisa(`Ripristinati ${nuovi.length} posti e ${buone.length} raccomandate.${lasciate ? ` ${lasciate} lasciate com'erano: sul telefono sono più recenti, o nel file sono rovinate.` : ''}`);
    } catch (x) { console.error(x); avvisa(x?.name === 'QuotaExceededError' ? 'NON RIPRISTINATO: la memoria del telefono è piena. Libera spazio e riprova.' : 'Questo file non è una copia valida.'); }
    e.target.value = ''; // così si può scegliere di nuovo lo stesso file
  }
});
let giorno = oggi();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (flusso) { spegni(); riapri = true; if (vista === 'percorsi') mostra(); } return; }
  if (vecchia && !$('#foglio').open) return location.reload();
  if (giorno !== oggi()) { // rimasta aperta da ieri: numeri, borse e giro sono cambiati
    giorno = oggi();
    if (vista === 'tappa') vista = 'casa';
    if (!$('#foglio').open) mostra();
  }
  if (riapri && vista === 'percorsi') accendi();
  riapri = false; leggi(); // le foto rimaste indietro
});

elenco(); mostra(); leggi();
// Chi ha già le vie della provincia riceve le strade da solo, alla prima apertura con internet.
if (daProvincia().length && !await usa('altro', 'readonly', (s) => s.count('strade'))) scaricaStrade().catch(console.error);
navigator.serviceWorker?.register('sw.js').catch(console.error);
