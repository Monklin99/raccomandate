import { leggiBusta, conTesseract } from './lettura.js';
import { disegna } from './mappa.js';
import { sposta, inserisci, gruppi, linkMaps, quanti, comuneIn, frazioniDa, ESITI, trovaIndirizzo, costruisciZona, posizione, ordina, lunghezza, avvisi, postiPer, chiaveCodice, trovaDoppione, fondi, daVoce } from './logica.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const oggi = () => new Date().toLocaleDateString('sv');
const dataOra = (t) => new Date(t).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

// --- Archivio sul telefono (IndexedDB) ---
const db = await new Promise((ok, no) => {
  const r = indexedDB.open('raccomandate', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('tappe', { keyPath: 'id' }); r.result.createObjectStore('altro'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const usa = (dove, modo, fai) => new Promise((ok, no) => {
  const t = db.transaction(dove, modo), r = fai(t.objectStore(dove));
  t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => no(t.error);
});
const tappe = new Map((await usa('tappe', 'readonly', (s) => s.getAll())).map((t) => [t.id, t]));
let zone = await usa('altro', 'readonly', (s) => s.get('zone'));
if (!zone) { // versione precedente: un comune solo
  const v = await usa('altro', 'readonly', (s) => s.get('zona'));
  zone = v?.comune ? { [v.comune]: { vie: v.vie, frazioni: [] } } : {};
}
const salvaZone = () => usa('altro', 'readwrite', (s) => s.put(zone, 'zone'));
let posti = (await usa('altro', 'readonly', (s) => s.get('posti'))) || [];
const salvaPosti = () => usa('altro', 'readwrite', (s) => s.put(posti, 'posti'));
// Partenza scelta ({ nome, lat, lon }; senza nome = dove sono adesso), quando è stato creato il giro, se è stato cambiato a mano.
const percorso = (await usa('altro', 'readonly', (s) => s.get('percorso'))) || {};
const salvaPercorso = () => usa('altro', 'readwrite', (s) => s.put(percorso, 'percorso'));
const FERMATE = 10; // in un link di Google Maps: 9 intermedie più l'arrivo
let scegliPunto = false;
const salva = async (t) => { tappe.set(t.id, t); await usa('tappe', 'readwrite', (s) => s.put(t)); };
const togli = async (id) => { tappe.delete(id); await usa('tappe', 'readwrite', (s) => s.delete(id)); };
navigator.storage?.persist?.();

const storico = () => [...tappe.values()].filter((t) => t.esito).sort((a, b) => a.quando - b.quando);
const aperte = () => [...tappe.values()].filter((t) => !t.esito);
const pronte = () => aperte().filter((t) => t.stato === 'pronta').sort((a, b) => (a.ordine ?? 1e9) - (b.ordine ?? 1e9) || a.creato - b.creato);
// Anche quelle con l'esito già messo: l'indirizzo va letto e controllato lo stesso.
const daControllare = () => [...tappe.values()].filter((t) => t.stato === 'controllare');
const inLettura = () => [...tappe.values()].filter((t) => t.stato === 'lettura');

// Dove andare davvero: il posto diverso registrato, se c'è, altrimenti l'indirizzo scritto.
function colloca(t, p) {
  Object.assign(t, posizione(t.via, t.civico, zone, storico(), t.comune));
  delete t.posto;
  if (p) { t.posto = p.id; if (p.lat != null) Object.assign(t, { lat: p.lat, lon: p.lon, precisione: p.precisione || 'civico' }); }
  return t;
}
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
  fondi(vecchia, nuova, new Date().setHours(0, 0, 0, 0));
  if (!vecchia.esito) colloca(vecchia, postoDi(vecchia) || postiPer(vecchia, posti, vecchia.nome).certo);
  await salva(vecchia); await togli(nuova.id);
  unite.set(nuova.id, vecchia.id);
  if (ultima === nuova.id) ultima = vecchia.id;
  avvisa(`Codice già presente: unita a quella esistente, nessun doppione.${primaEsito && vecchia.esito === primaEsito ? ` Oggi era già "${ESITI[primaEsito].nome}".` : ''}`);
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

let vista = 'percorsi', timer;
function avvisa(testo) {
  const m = $('#msg'); m.textContent = testo; clearTimeout(timer);
  m.hidePopover(); m.showPopover(); // così resta sopra la finestra aperta
  timer = setTimeout(() => { m.hidePopover(); m.textContent = ''; }, 4500);
}

const dove = () => new Promise((ok) => {
  if (!navigator.geolocation) return ok(null);
  navigator.geolocation.getCurrentPosition(
    (p) => ok({ lat: p.coords.latitude, lon: p.coords.longitude, acc: Math.round(p.coords.accuracy) }),
    () => ok(null), { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 });
});

// --- Fotocamera e lettura ---
let flusso;
function spegni() { flusso?.getTracks().forEach((t) => t.stop()); flusso = null; }
async function accendi() {
  try {
    flusso = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 2560 }, height: { ideal: 1920 } } });
    if (vista !== 'percorsi') return spegni();
    mostra();
  } catch { avvisa('Fotocamera non disponibile: controlla il permesso, oppure usa "Foto dal telefono".'); }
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
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.9));
}
let ultima, fotoUltima; // la foto dell'ultima busta resta solo in memoria, per confrontarla mentre si corregge
async function aggiungi(foto) {
  ultima = crypto.randomUUID(); fotoUltima = foto;
  await salva({ id: ultima, giorno: oggi(), creato: Date.now(), stato: 'lettura', foto, nome: '', via: '', civico: '', nota: '' });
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
const leggi = () => lettori.forEach((_, k) => leggiCon(k));
async function leggiCon(k) {
  if (occupati[k]) return;
  occupati[k] = true;
  let t;
  try {
    while ((t = inLettura().find((x) => !prese.has(x.id)))) {
      prese.add(t.id);
      if (!lettori[k]) { await caricaScript(); lettori[k] = await window.Tesseract.createWorker('ita'); }
      let esito = { codice: '', nome: '', via: '', civico: '', comune: '', sicuro: false, dubbi: ['indirizzo'] };
      const busta = t, barre = await codiceABarre(t.foto);
      try { esito = await leggiFoto(t.foto, lettori[k]); } catch (e) { console.error(e); }
      // Una alla volta: due buste con lo stesso codice finite insieme devono vedersi.
      await (registro = registro.catch(() => {}).then(() => registra(busta, esito, barre)));
      prese.delete(t.id);
    }
  } catch (e) { console.error(e); avvisa('Per la prima lettura serve internet. Le foto restano salvate.'); } finally { if (t) prese.delete(t.id); occupati[k] = false; }
}
async function registra(t, esito, barre) {
  // Il numero di 5 cifre sopra il nome vince: il codice a barre può essere di un'altra busta finita nella foto.
  const codice = /^\d{5}$/.test(esito.codice) ? esito.codice : barre || esito.codice;
  if (!tappe.has(t.id) || t.stato !== 'lettura') return; // eliminata o già corretta a mano
  Object.assign(t, { codice, codici: codice ? [chiaveCodice(codice)] : [], nome: esito.nome, via: esito.via, civico: esito.civico, comune: esito.comune, nota: esito.vecchia ? `Sulla busta: ${esito.vecchia} (altro nome)` : t.nota, stato: esito.dubbi.length ? 'controllare' : 'pronta', dubbi: esito.dubbi });
  t.letto = { codice, nome: t.nome, via: t.via, civico: t.civico, comune: t.comune }; // la prima lettura resta, per confrontarla con le correzioni
  if (!t.esito) colloca(t, postiPer(t, posti, esito.testo || '').certo);
  const id = t.id, doppia = trovaDoppione(t, [...tappe.values()]);
  if (doppia?.conflitto) t.stato = 'controllare';
  if (t.stato === 'pronta') delete t.foto;
  if (doppia && !doppia.conflitto) t = await unisci(doppia.vecchia, t); else await salva(t);
  conteggi();
  if ($('#foglio').open && $('#foglio').dataset.id === id) { const n = $('#nota').value; scheda(t); $('#nota').value = n || t.nota; }
}
window.addEventListener('online', leggi);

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
const VISTE = {
  posti: ['Posti diversi', () => `
    <button class="pieno largo" data-a="nuovoPosto" style="min-height:68px;font-size:19px">Aggiungi un posto diverso</button>
    <p class="tenue">Destinatari che hai trovato in un posto diverso dall'indirizzo scritto sulla busta.</p>
    <label for="cercaposto">Cerca</label><input id="cercaposto" type="search" autocomplete="off"><div id="elencoposti"></div>`],
  giro: ['Crea percorso', () => '<div id="mappa"></div><div id="giro"></div>'],
  percorsi: ['Buste', () => `
    ${Object.keys(zone).length ? '' : '<div class="carta">Prima di fotografare scarica le vie dei comuni dove lavori.<button class="largo" style="margin-top:10px" data-vai="altro">Vai a scaricarle</button></div>'}
    ${flusso ? '<div class="mira"><video autoplay playsinline muted></video><i></i></div><p class="tenue">Metti nel riquadro nome e indirizzo del destinatario, non il mittente.</p><button class="pieno largo" data-a="scatta" style="min-height:76px;font-size:20px">Scatta</button><button class="largo" style="margin-top:8px" data-a="spegni">Ho finito le foto</button>'
    : '<button class="pieno largo" data-a="accendi" style="min-height:68px;font-size:19px">Fotografa le buste</button>'}
    <div id="ultima"></div>
    <div class="riga"><label class="btn" style="margin:0">Foto dal telefono<input type="file" accept="image/*" multiple hidden id="file"></label><button data-a="nuova">Scrivi a mano</button></div>
    <div id="lista"></div>`],
  altro: ['Impostazioni', () => `<h2 style="margin-top:0">Comuni dove lavori</h2>
    <button class="pieno largo" data-a="provincia">Carica tutta la provincia di Salerno</button>
    <p class="tenue">158 comuni, circa 5 MB. Serve internet, una volta sola.</p>
    ${daProvincia().length ? `<div class="carta"><b>Provincia di Salerno</b><br><small class="tenue">${daProvincia().length} comuni, ${conta(daProvincia())}</small></div>` : ''}
    ${Object.entries(zone).filter(([, z]) => !z.provincia).map(([c, z]) => `<div class="carta comune"><span><b>${esc(c)}</b><br><small class="tenue">${conta([z])}</small></span><button class="no" data-a="togliComune" data-c="${esc(c)}" aria-label="Togli ${esc(c)}">Togli</button></div>`).join('')}
    <label for="comune">Aggiungi altri comuni, separati da virgola</label><input id="comune" autocomplete="off" placeholder="Es. Potenza, Avellino">
    <div style="height:10px"></div><button class="pieno largo" data-a="scarica">Scarica le vie</button>
    <p class="tenue">Dati © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> e ANNCSU (Agenzia delle Entrate e Istat). Viene inviato solo il nome dei comuni, mai gli indirizzi delle raccomandate.</p>
    <p class="tenue">La dettatura usa il riconoscimento vocale di Chrome: quello che dici può essere inviato a Google.</p>
    <h2>Raccomandate lavorate</h2><div class="carta">${conti()}</div>
    <label for="cerca">Cerca codice, nome, via, nota o esito</label><input id="cerca" type="search" autocomplete="off"><div id="trovate"></div>
    <h2>Copia di sicurezza</h2><p class="tenue">I dati stanno solo su questo telefono. Salva una copia ogni settimana: contiene nomi e indirizzi, tienila privata.</p>
    <div class="riga"><button data-a="esporta">Salva copia</button><label class="btn" style="margin:0">Ripristina<input type="file" accept=".json" hidden id="copia"></label></div>
    <h2>Cancella raccomandate</h2><p class="tenue">I Posti diversi e le vie restano. Per cancellarne una sola: aprila, Modifica i dati, Elimina.</p>
    ${Object.entries(DA_CANCELLARE).map(([k, [nome, quali]]) => { const n = quali().length; return `<button class="largo no" style="margin-top:8px" data-a="cancella" data-q="${k}" ${n ? '' : 'disabled'}>${nome} (${n})</button>`; }).join('')}`],
};
const indirizzo = (t) => (t.via ? `${esc(t.via)} ${esc(t.civico)}${t.comune ? `, ${esc(t.comune)}` : ''}` : t.stato === 'lettura' ? 'Leggo l\'indirizzo…' : 'Indirizzo non letto');
// La lettura dura anche 15-20 secondi: senza qualcosa che si muove l'app sembra bloccata.
const attesa = (t) => (t.stato === 'lettura' ? '<progress aria-label="Lettura della busta in corso" style="display:block;width:100%;height:12px;margin:8px 0;accent-color:#2563eb"></progress><small class="tenue">Ci vogliono circa 20 secondi. Intanto puoi fotografare la prossima.</small><br>' : '');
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
function lista() {
  const p = pronte(), st = storico(), n = daControllare().length, l = inLettura().length;
  return `<div class="carta"><b>${p.length}</b> pronte, <b>${l}</b> in lettura, <b>${n}</b> da controllare</div>
    ${incerte(n)}
    ${aperte().length ? '<button class="pieno largo" data-vai="giro">Ho finito: crea percorso</button>' : ''}
    ${p.map((t) => riga(t, 0, st)).join('')}`;
}
// --- Percorso ---
const pezzi = () => { const p = pronte(); return { dentro: p.filter((t) => t.ordine != null), nuove: p.filter((t) => t.ordine == null) }; };
const nomePartenza = () => percorso.partenza?.nome || 'dove sono adesso';
// A giro iniziato la partenza scelta non conta più: si continua da dove si è.
const iniziato = () => [...tappe.values()].some((t) => t.esito && t.ordine != null && t.quando > (percorso.creato || 0));
function giro() {
  const st = storico(), n = daControllare().length, l = inLettura().length, { dentro, nuove } = pezzi();
  const fatte = st.filter((t) => new Date(t.quando).toLocaleDateString('sv') === oggi()).reverse();
  if (scegliPunto) return '<div class="carta"><b>Tocca sulla mappa il punto di partenza.</b><button class="largo" style="margin-top:10px" data-a="annullaPunto">Annulla</button></div>';
  const g = gruppi(dentro, FERMATE), senza = dentro.filter((t) => t.lat == null).length;
  return `${l ? `<div class="carta">Buste ancora in lettura: ${l}. Aspetta che finiscano.</div>` : ''}
    ${n ? `<div class="carta">${n === 1 ? '1 busta resta' : `${n} buste restano`} fuori dal percorso finché non controlli i dati.</div>${incerte(n)}` : ''}
    ${dentro.length + nuove.length ? `<button class="largo parti" data-a="partenza"><span class="num via" aria-hidden="true">P</span><span><small>Parto da</small><b>${esc(nomePartenza())}</b></span><span class="cambia">Cambia</span></button>
    <button class="${dentro.length ? '' : 'pieno '}largo" data-a="ordina">${dentro.length ? 'Ricrea il percorso più corto' : 'Crea il percorso'} (${dentro.length + nuove.length})</button>` : ''}
    ${!aperte().length ? '<div class="carta">Non ci sono buste da consegnare. Inseriscile prima in Buste.<button class="largo" style="margin-top:10px" data-vai="percorsi">Vai a Buste</button></div>' : ''}
    ${g.length ? `<h2>Apri in Google Maps</h2>${g.length > 1 ? `<p class="tenue" style="margin:0 0 8px">Google Maps prende al massimo ${FERMATE} fermate per volta: finito un gruppo, apri il successivo.</p>` : ''}
      <div class="gruppi">${g.map((x, i) => `<a class="btn ${i ? '' : 'pieno'}" target="_blank" rel="noopener" href="${esc(linkMaps(x.punti, i || iniziato() || !percorso.partenza?.nome ? null : percorso.partenza))}">${x.da === x.a ? `Tappa ${x.da}` : `Tappe ${x.da}-${x.a}`}</a>`).join('')}</div>
      ${senza ? `<p class="avviso">${senza === 1 ? '1 tappa non ha' : `${senza} tappe non hanno`} una posizione: in Google Maps non c'è.</p>` : ''}` : ''}
    ${nuove.length ? `<h2>${dentro.length ? 'Aggiunte dopo' : 'Da mettere in ordine'}</h2>${dentro.length ? `<button class="pieno largo" data-a="aggiungiAlGiro">Metti nel giro senza cambiare l'ordine (${nuove.length})</button>` : ''}${nuove.map((t) => riga(t, 0, st)).join('')}` : ''}
    ${dentro.length ? `<h2>Il tuo giro</h2><p class="tenue" style="margin:0">Per spostare una tappa trascina la maniglia a destra, oppure toccala per scegliere il numero.</p>
      <div id="tappe">${dentro.map((t, i) => `<div class="rt" data-id="${t.id}">${riga(t, i + 1, st)}<button class="maniglia" data-a="sposta" data-id="${t.id}" aria-label="Sposta la tappa ${i + 1}"><svg class="i" aria-hidden="true"><path d="M5 8h14M5 12h14M5 16h14"/></svg></button></div>`).join('')}</div>` : ''}
    ${fatte.length ? `<h2>Fatte oggi</h2>${fatte.map((t) => riga(t)).join('')}` : ''}`;
}
function mostraGiro() {
  $('#giro').innerHTML = giro();
  const { dentro, nuove } = pezzi(), casa = $('#mappa');
  const punti = [...dentro.map((t, i) => ({ t, n: i + 1 })), ...nuove.map((t) => ({ t }))].filter(({ t }) => t.lat != null)
    .map(({ t, n }) => ({ n, id: t.id, lat: t.lat, lon: t.lon, descrizione: `${t.via} ${t.civico}` }));
  casa.hidden = !punti.length;
  if (!punti.length) return;
  const parte = percorso.partenza?.lat != null && !iniziato() ? percorso.partenza : null;
  disegna(casa, punti, parte, {
    linea: dentro.length > 0 && !nuove.length,
    apri(id) { if (scegliPunto) return; fila = dentro.map((t) => t.id); scheda(tappe.get(id)); },
    tocca(p) { if (scegliPunto) { scegliPunto = false; parti({ nome: 'punto scelto sulla mappa', ...p }); } },
  }).catch(() => { casa.innerHTML = '<div class="carta">La mappa si vede solo con internet. L\'elenco funziona lo stesso.</div>'; });
}
async function parti(p) {
  percorso.partenza = p; await salvaPercorso(); chiudi(); mostra(); scrollTo(0, 0);
  avvisa(pezzi().dentro.length ? 'Partenza cambiata. L\'ordine è rimasto uguale: premi Ricrea per rifarlo da qui.' : 'Partenza scelta. Ora crea il percorso.');
}
function moduloPartenza() {
  const f = $('#foglio'), { dentro, nuove } = pezzi(), l = [...dentro, ...nuove].filter((t) => t.lat != null);
  delete f.dataset.id;
  f.innerHTML = `<h2 style="margin-top:0">Da dove parti?</h2>
    <button class="pieno largo" data-a="partiQui">Da dove sono adesso</button>
    <button class="largo" style="margin-top:8px" data-a="partiMappa" ${l.length ? '' : 'disabled'}>Tocco un punto sulla mappa</button>
    <form><h2>Da un indirizzo</h2>
    <label for="pvia">Via</label><input id="pvia" list="vie" required autocomplete="off">
    <label for="pciv">Numero civico</label><input id="pciv" autocomplete="off">
    <label for="pcom">Comune</label><input id="pcom" list="comuni" required autocomplete="off">
    <button class="largo" style="margin-top:14px">Parti da questo indirizzo</button></form>
    ${l.length ? `<h2>Da una tappa</h2><label for="ptappa">Tappa</label><select id="ptappa">${l.map((t) => `<option value="${t.id}">${t.ordine != null ? `${dentro.indexOf(t) + 1}. ` : ''}${indirizzo(t)}</option>`).join('')}</select>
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
async function riordina(l) {
  l.forEach((t, i) => { t.ordine = i; });
  await usa('tappe', 'readwrite', (s) => { l.forEach((t) => s.put(t)); });
}
async function spostata(l) { percorso.aMano = true; await riordina(l); await salvaPercorso(); }
function moduloSposta(id) {
  const f = $('#foglio'), { dentro } = pezzi(), i = dentro.findIndex((t) => t.id === id);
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
    if (x.type === 'pointerup') await spostata([...$('#tappe').children].map((q) => tappe.get(q.dataset.id)).filter(Boolean));
    mostraGiro();
  };
  m.addEventListener('pointermove', segui); m.addEventListener('pointerup', fine); m.addEventListener('pointercancel', fine);
  requestAnimationFrame(passo);
});
function elencoPosti() {
  const q = $('#cercaposto').value.toLowerCase().trim();
  const l = [...posti].reverse().filter((p) => `${p.nome} ${p.via} ${p.civico} ${p.comune || ''} ${p.dove}`.toLowerCase().includes(q));
  $('#elencoposti').innerHTML = l.map((p) => `<button class="tappa" data-a="apriPosto" data-id="${p.id}"><span>${p.nome ? `<b>${esc(p.nome)}</b>` : ''}
    <small>Scritto sulla busta:</small> ${p.via ? `${esc(p.via)} ${esc(p.civico)}${p.comune ? `, ${esc(p.comune)}` : ''}` : 'non indicato'}<br><small>Trovato a:</small> <span class="pos">${esc(p.dove)}</span><br>
    <small>${new Date(p.quando).toLocaleDateString('it-IT')}${p.lat != null ? (p.precisione && p.precisione !== 'civico' ? ', posizione stimata' : ', posizione salvata') : ', senza posizione'}</small></span></button>`).join('')
    || `<div class="carta">${q ? 'Nessun risultato.' : 'Ancora nessun posto registrato.'}</div>`;
}
function riga(t, n, st) {
  const a = st ? avvisi(t, st) : [], ultimo = a.at(-1), e = ESITI[t.esito], posto = postoDi(t);
  const forse = st && !posto ? postiPer(t, posti).possibili.length : 0;
  const dubbio = { vicino: 'Posizione stimata dal civico vicino', via: 'Posizione stimata: centro della via', nessuna: 'Via non in mappa: messa in fondo' }[t.precisione];
  return `<button class="tappa" data-a="apri" data-id="${t.id}">${n ? `<span class="num">${n}</span>` : ''}<span><b>${indirizzo(t)}</b>${t.nome ? `<span class="chi">${esc(t.nome)}</span>` : st ? '<small>Nome non letto</small><br>' : ''}${t.codice ? `<small>Codice ${esc(t.codice)}</small><br>` : ''}${precedenti(t)}
    ${posto ? `<span class="altrove">Vai a: ${esc(posto.dove)}${posto.nome ? ` (${esc(posto.nome)})` : ''}</span>` : ''}${forse ? '<span class="avviso">Qui qualcuno è stato trovato altrove: tocca per vedere chi</span>' : ''}
    ${t.nota ? `<small>${esc(t.nota)}</small><br>` : ''}${e ? `<span class="${e.positivo ? 'pos' : 'neg'}">${e.nome}</span> <small>${dataOra(t.quando)}${t.gps ? ', GPS ±' + t.gps.acc + ' m' : ', senza GPS'}</small>` : dubbio ? `<small>${dubbio}</small>` : ''}
    ${ultimo ? `<span class="avviso">Già "${ESITI[ultimo.esito].nome}" il ${new Date(ultimo.quando).toLocaleDateString('it-IT')}${ultimo.nota ? ': ' + esc(ultimo.nota) : ''}${a.length > 1 ? ` (${a.length} volte)` : ''}</span>` : ''}</span></button>`;
}
const precedenti = (t) => (t.precedenti || []).map((p) => `<span class="avviso">Già "${ESITI[p.esito].nome}" il ${dataOra(p.quando)}</span>`).join('');
function conti() {
  const st = storico(), blocco = (nome, l) => { const ok = l.filter((t) => ESITI[t.esito].positivo).length; return `<b>${nome}:</b> ${l.length} lavorate, <span class="pos">${ok} consegnate</span>, <span class="neg">${l.length - ok} no</span>`; };
  const g = (t) => new Date(t.quando).toLocaleDateString('sv');
  return blocco('Oggi', st.filter((t) => g(t) === oggi())) + '<br>' + blocco('Questo mese', st.filter((t) => g(t).slice(0, 7) === oggi().slice(0, 7)));
}
function trovate() {
  const q = $('#cerca').value.toLowerCase().trim();
  const l = storico().reverse().filter((t) => `${t.codice || ''} ${t.nome || ''} ${t.via} ${t.civico} ${t.comune || ''} ${t.nota} ${ESITI[t.esito].nome}`.toLowerCase().includes(q));
  $('#trovate').innerHTML = l.slice(0, 50).map((t) => riga(t)).join('') || '<p class="tenue">Nessun risultato.</p>';
}
function conteggi() {
  if (presa || $('#foglio').open || !['percorsi', 'giro'].includes(vista)) return;
  if (vista === 'giro') mostraGiro();
  else { $('#lista').innerHTML = lista(); $('#ultima').innerHTML = ultimaFoto(); }
  $('#sotto').textContent = `${aperte().length} da consegnare`;
}
function mostra() {
  $('#titolo').textContent = VISTE[vista][0];
  $('#sotto').textContent = { posti: `${posti.length} registrati`, altro: '' }[vista] ?? `${aperte().length} da consegnare`;
  $('#vista').innerHTML = VISTE[vista][1]();
  document.querySelectorAll('nav button, header button').forEach((b) => (b.dataset.vai === vista ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  if (vista === 'giro') mostraGiro();
  if (vista === 'percorsi') { $('#lista').innerHTML = lista(); $('#ultima').innerHTML = ultimaFoto(); if (flusso) $('video').srcObject = flusso; }
  if (vista === 'posti') elencoPosti();
  if (vista === 'altro') trovate();
  microfoni($('#vista'));
}
const chiudi = () => $('#foglio').close();
// Buste da scorrere senza tornare all'elenco: 'controlla' oppure gli id nell'ordine mostrato.
let fila = [], cambiata = 0;
function avanti(id) {
  const i = fila.indexOf(id), t = fila === 'controlla' ? daControllare()[0]
    : [...fila.slice(i + 1), ...fila.slice(0, i + 1)].map((x) => tappe.get(x)).find((x) => x && x.stato === 'pronta' && !x.esito);
  if (!t) return chiudi();
  cambiata = Date.now();
  if (fila === 'controlla') modulo(t, true); else scheda(t);
}
$('#foglio').addEventListener('close', () => { ascolto?.abort(); if ($('#foglio img')) URL.revokeObjectURL($('#foglio img').src); mostra(); });

function modulo(t, inFila) {
  const f = $('#foglio'), foto = t.foto || (t.id && t.id === ultima && fotoUltima);
  const doppia = t.separata ? null : trovaDoppione(t, [...tappe.values()]);
  delete f.dataset.id;
  f.innerHTML = `<h2 style="margin-top:0">${t.creato ? 'Modifica i dati' : 'Nuova raccomandata'}</h2>
    ${foto ? '<img class="busta" alt="Foto della busta">' : ''}<form>
    ${t.dubbi?.length ? `<span class="avviso">Confronta con la foto: ${t.dubbi.join(', ')}</span>` : ''}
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
    <div class="riga"><button type="button" data-a="chiudi">Chiudi</button>${t.creato ? `<button type="button" class="no" data-a="elimina" data-id="${t.id}">Elimina</button>` : ''}</div></form>`;
  microfoni(f); collegaTutto({ fnome: 'nome', fvia: 'via', fciv: 'civico', fcom: 'comune' });
  if (foto) f.querySelector('img').src = URL.createObjectURL(foto);
  f.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    if (Date.now() - cambiata < 600) return;
    const via = $('#fvia').value.trim(), civico = $('#fciv').value.trim();
    const codice = $('#fcod').value.trim();
    if (codice !== (t.codice || '')) { t.codici = codice ? [chiaveCodice(codice)] : []; delete t.separata; }
    Object.assign(t, { codice, nome: $('#fnome').value.trim(), via, civico, comune: $('#fcom').value.trim(), nota: $('#fnota').value.trim(), stato: 'pronta' });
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
    if (!uguale) avvisa('Dati salvati.');
    if (!salvata.esito && (inFila ? e.submitter?.value === 'esito' : fila.length)) scheda(salvata); else avanti(t.id);
  };
  if (!f.open) f.showModal(); f.scrollTop = 0;
}
function scheda(t) {
  const f = $('#foglio'), a = avvisi(t, storico()), posto = postoDi(t);
  f.dataset.id = t.id;
  const forse = posto ? [] : postiPer(t, posti).possibili;
  const naviga = `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${t.lat},${t.lon}`;
  f.innerHTML = `<h2 style="margin:0">${indirizzo(t)}</h2>${attesa(t)}${t.nome ? `<span class="chi">${esc(t.nome)}</span>` : ''}
    ${a.map((s) => `<span class="avviso">${ESITI[s.esito].nome}, ${dataOra(s.quando)}${s.nota ? ': ' + esc(s.nota) : ''}</span>`).join('')}
    ${posto ? `<span class="altrove">Vai a: ${esc(posto.dove)}${posto.nome ? ` (${esc(posto.nome)})` : ''}</span>` : ''}
    ${t.esito ? '' : forse.map((p) => `<button class="largo" style="margin-top:8px" data-a="usaPosto" data-id="${t.id}" data-p="${p.id}">È per ${esc(p.nome || 'tutti')}: vai a ${esc(p.dove)}</button>`).join('')}
    <label for="nota">Nota (facoltativa)</label><input id="nota" autocomplete="off" value="${esc(t.nota)}">
    <h2>Esito</h2>${t.esito || !t.via ? '' : `<button class="largo pieno" style="margin:4px 0" data-a="altrove" data-id="${t.id}">Trovato in un posto diverso</button>`}${Object.entries(ESITI).map(([k, e]) => `<button class="largo ${e.positivo ? 'ok' : 'no'}" style="margin:4px 0" data-a="esito" data-e="${k}" data-id="${t.id}">${e.nome}${t.esito === k ? ' (attuale)' : ''}</button>`).join('')}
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
    Object.assign(p, { nome: $('#pnome').value.trim(), via: $('#pvia').value.trim(), civico: $('#pciv').value.trim(), comune: $('#pcom').value.trim(), dove: $('#pdove').value.trim() });
    const gps = qui ? await dove() : null;
    if (gps) Object.assign(p, { lat: gps.lat, lon: gps.lon, precisione: 'civico' });
    else { if (p.dove !== dovera) p.lat = p.lon = null; completa(p); }
    if (nuovo) { p.id = crypto.randomUUID(); p.quando = Date.now(); posti.push(p); } else posti = posti.map((x) => (x.id === p.id ? p : x));
    await salvaPosti();
    for (const x of aperte().filter((y) => y.posto === p.id)) await salva(colloca(x, postiPer(x, [p], p.nome).certo));
    if (t) { Object.assign(t, { esito: 'consegnata', quando: Date.now(), posto: p.id }); if (gps) t.gps = gps; await salva(t); }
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
  altrove(d) { const t = tappe.get(d.id); moduloPosto({ nome: t.nome || $('#nota').value.trim(), via: t.via, civico: t.civico, comune: t.comune, dove: '' }, t); },
  async usaPosto(d) { const t = tappe.get(d.id); await salva(colloca(t, posti.find((p) => p.id === d.p))); chiudi(); avvisa('Destinazione cambiata. Ricrea il percorso per aggiornare l\'ordine.'); },
  async eliminaPosto(d) {
    if (!confirm('Eliminare questo posto?')) return;
    posti = posti.filter((p) => p.id !== d.id); await salvaPosti();
    for (const t of aperte().filter((x) => x.posto === d.id)) await salva(colloca(t));
    chiudi();
  },
  async scatta() {
    const v = $('video');
    if (!v.videoWidth) return avvisa('Un attimo, la fotocamera si sta aprendo.');
    navigator.vibrate?.(40);
    await aggiungi(await ritaglia(v, v.videoWidth, v.videoHeight, true));
  },
  nuova: () => { fila = []; modulo({ nome: '', via: '', civico: '', nota: '' }); },
  controlla() { fila = 'controlla'; avanti(); },
  apri(d, b) { fila = [...(b.closest('#lista, #giro')?.querySelectorAll('[data-a=apri]') || [])].map((x) => x.dataset.id); scheda(tappe.get(d.id)); },
  modifica(d, b) { if (!b.closest('#foglio')) fila = []; modulo(tappe.get(d.id)); },
  async elimina(d) { if (confirm('Eliminare questa raccomandata?')) { await togli(d.id); avanti(d.id); } },
  async ordina(_, b) {
    if (percorso.aMano && !confirm('Hai spostato delle tappe a mano. Ricreare il percorso più corto e perdere il tuo ordine?')) return;
    b.disabled = true;
    let qui = percorso.partenza;
    if (!qui?.nome) {
      b.textContent = 'Cerco la tua posizione…';
      qui = await dove();
      percorso.partenza = qui && { lat: qui.lat, lon: qui.lon };
    }
    const giro = ordina(pronte(), qui);
    await riordina(giro);
    Object.assign(percorso, { creato: Date.now(), aMano: false }); await salvaPercorso();
    mostra();
    avvisa(`Percorso pronto: circa ${(lunghezza(giro.filter((t) => t.lat != null), qui) / 1000).toFixed(1)} km in linea d'aria.${qui ? '' : ' GPS non disponibile: parto dalla prima tappa.'}`);
  },
  async aggiungiAlGiro() {
    const { dentro, nuove } = pezzi();
    await riordina(nuove.reduce((g, t) => inserisci(g, t, iniziato() ? null : percorso.partenza), dentro));
    mostra(); avvisa(nuove.length === 1 ? 'Tappa messa nel punto più comodo del giro.' : `${nuove.length} tappe messe nei punti più comodi del giro.`);
  },
  partenza: moduloPartenza,
  partiQui: () => parti(null),
  partiMappa() { scegliPunto = true; chiudi(); mostra(); scrollTo(0, 0); },
  annullaPunto() { scegliPunto = false; mostra(); },
  partiTappa() { const t = tappe.get($('#ptappa').value); return parti({ nome: `${t.via} ${t.civico}${t.comune ? `, ${t.comune}` : ''}`, lat: t.lat, lon: t.lon }); },
  sposta(d) { if (Date.now() - lasciata > 400) moduloSposta(d.id); },
  async spostaA(d) {
    const { dentro } = pezzi(), i = dentro.findIndex((t) => t.id === d.id);
    if (i >= 0) await spostata(sposta(dentro, i, +d.n));
    chiudi();
  },
  async esito(d) {
    if (Date.now() - cambiata < 600) return; // doppio tocco: non deve finire sulla busta appena apparsa
    const t = tappe.get(d.id), nuovo = !t.esito;
    Object.assign(t, { esito: d.e, nota: $('#nota').value.trim() });
    if (nuovo) t.quando = Date.now();
    await salva(t); navigator.vibrate?.(40);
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
      await salvaZone(); await ricolloca(); elenco(); mostra();
      avvisa(`Fatto: ${Object.keys(d.zone).length} comuni salvati sul telefono.`);
    } catch (e) { console.error(e); b.disabled = false; b.textContent = 'Carica tutta la provincia di Salerno'; avvisa('Caricamento non riuscito: controlla che il computer sia acceso e collegato.'); }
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
    const dati = JSON.stringify({ versione: 1, posti, tappe: [...tappe.values()].map(({ foto, ...t }) => (t.stato === 'lettura' ? { ...t, stato: 'controllare' } : t)) });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([dati], { type: 'application/json' })), download: `raccomandate-${oggi()}.json` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },
  async cancella(d) {
    const [nome, quali] = DA_CANCELLARE[d.q], l = quali();
    if (!l.length || !confirm(`${nome}: cancellare per sempre ${l.length} raccomandate? Non si possono recuperare, a meno che tu abbia salvato una copia.`)) return;
    for (const t of l) await togli(t.id);
    mostra(); avvisa(`Cancellate ${l.length} raccomandate.`);
  },
};
function elenco() {
  const opzioni = (l) => [...new Set(l)].sort().map((v) => `<option value="${esc(v)}">`).join('');
  $('#comuni').innerHTML = opzioni(Object.keys(zone));
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-a],[data-vai]');
  if (!b) return;
  if (b.dataset.vai) { vista = b.dataset.vai; scegliPunto = false; if (vista !== 'percorsi') spegni(); mostra(); scrollTo(0, 0); } else {
    Promise.resolve(AZIONI[b.dataset.a](b.dataset, b)).catch((x) => { console.error(x); avvisa('Qualcosa non ha funzionato. Riprova.'); });
  }
});
// Con tutta la provincia le vie sono migliaia: suggerisce solo quelle che contengono il testo, nel comune scelto.
function suggerisci(campo) {
  const q = campo.value.toLowerCase().trim(), z = zone[$(campo.id === 'fvia' ? '#fcom' : '#pcom').value.trim()], l = new Set();
  if (q.length > 2) for (const x of z ? [z] : Object.values(zone)) { for (const v in x.vie) if (v.toLowerCase().includes(q)) l.add(v); if (l.size > 200) break; }
  $('#vie').innerHTML = [...l].sort().slice(0, 30).map((v) => `<option value="${esc(v)}">`).join('');
}
document.addEventListener('input', (e) => {
  if (e.target.id === 'fvia' || e.target.id === 'pvia') suggerisci(e.target);
  if (e.target.id === 'cerca') trovate(); if (e.target.id === 'cercaposto') elencoPosti(); });
document.addEventListener('change', async (e) => {
  if (e.target.id === 'file') {
    for (const f of e.target.files) { const b = await createImageBitmap(f); await aggiungi(await ritaglia(b, b.width, b.height)); }
    e.target.value = '';
  }
  if (e.target.id === 'copia') {
    try {
      const d = JSON.parse(await e.target.files[0].text());
      const buone = d.tappe.filter((t) => /^[\w-]+$/.test(t.id) && (!t.esito || ESITI[t.esito]));
      for (const t of buone) await salva(t);
      const nuovi = (d.posti || []).filter((p) => /^[\w-]+$/.test(p.id));
      posti = [...posti.filter((p) => !nuovi.some((n) => n.id === p.id)), ...nuovi];
      await salvaPosti();
      mostra(); avvisa(`Ripristinati ${nuovi.length} posti e ${buone.length} raccomandate.`);
    } catch { avvisa('Questo file non è una copia valida.'); }
  }
});
document.addEventListener('visibilitychange', () => { if (document.hidden && flusso) { spegni(); if (vista === 'percorsi') mostra(); } });

elenco(); mostra(); leggi();
navigator.serviceWorker?.register('sw.js');
