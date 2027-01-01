// Logica pura, senza schermo: indirizzi, percorso, avvisi. Test: node --test app/raccomandate/

export const ESITI = {
  consegnata: { nome: 'Consegnata', positivo: true },
  portiere: { nome: 'Consegnato al portiere', positivo: true },
  assente: { nome: 'Assente, lasciato avviso', corto: 'Assente' },
  sconosciuto: { nome: 'Sconosciuto', nonTrovato: true },
  trasferito: { nome: 'Trasferito', nonTrovato: true },
  irreperibile: { nome: 'Irreperibile', nonTrovato: true },
  deceduto: { nome: 'Deceduto', nonTrovato: true },
  errato: { nome: 'Indirizzo errato', nonTrovato: true },
  incompleto: { nome: 'Indirizzo incompleto', nonTrovato: true },
  rifiutata: { nome: 'Rifiutata' },
};

const TIPI = {
  VIA: 'VIA', V: 'VIA', VLE: 'VIALE', VIALE: 'VIALE', PZA: 'PIAZZA', PZZA: 'PIAZZA', PIAZZA: 'PIAZZA',
  PLE: 'PIAZZALE', PIAZZALE: 'PIAZZALE', PIAZZETTA: 'PIAZZETTA', CSO: 'CORSO', CORSO: 'CORSO',
  LARGO: 'LARGO', LGO: 'LARGO', VICOLO: 'VICOLO', VLO: 'VICOLO', VICO: 'VICOLO', STRADA: 'STRADA', STR: 'STRADA',
  CONTRADA: 'CONTRADA', CDA: 'CONTRADA', LOCALITA: 'LOCALITA', LOC: 'LOCALITA', FRAZIONE: 'FRAZIONE',
  FRAZ: 'FRAZIONE', BORGO: 'BORGO', SALITA: 'SALITA', TRAVERSA: 'TRAVERSA', LUNGOMARE: 'LUNGOMARE',
};
const VUOTE = new Set(['DI', 'DEL', 'DELLA', 'DEI', 'DEGLI', 'DELLE', 'DELLO', 'DE', 'DA', 'IL', 'LA', 'E', 'A', 'AL']);

export function parole(testo) {
  return String(testo ?? '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(V|P|C|L)\.\s?(LE|ZA|ZZA|SO|GO|LO|DA)\b\.?/g, '$1$2')
    .replace(/[^A-Z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
}

const chiavi = new Map(); // con un anno di buste in archivio lo stesso indirizzo si confronta migliaia di volte
export function chiave(via, civico = '') {
  let l = chiavi.get(via);
  if (!l) chiavi.set(via, l = new Map());
  let k = l.get(civico);
  if (k === undefined) l.set(civico, k = parole(via).map((p) => TIPI[p] || p).join(' ') + '|' + parole(civico).join(''));
  return k;
}

function somiglianza(a, b) {
  if (a === b) return 1;
  let riga = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const nuova = [i];
    for (let j = 1; j <= b.length; j++) {
      nuova[j] = Math.min(riga[j] + 1, nuova[j - 1] + 1, riga[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    riga = nuova;
  }
  return 1 - riga[b.length] / Math.max(a.length, b.length);
}

// Una via si riconosce soprattutto dall'ultima parola: "Via G. Garibaldi" = "Via Giuseppe Garibaldi".
const gruppo = (x) => (/^(CONTRADA|LOCALITA|FRAZIONE)$/.test(TIPI[x]) ? 'LOCALITA' : TIPI[x]); // sulle buste si scambiano
const vieLette = new Map();
function confronta(riga, via) {
  if (!vieLette.has(via)) vieLette.set(via, parole(via));
  const p = vieLette.get(via);
  const tipo = gruppo(p[0]);
  const nome = (tipo ? p.slice(1) : p).filter((x) => !VUOTE.has(x));
  const ultima = nome.pop();
  if (!ultima) return null;
  let base = 0, pos = -1;
  riga.forEach((x, i) => {
    if (Math.abs(x.length - ultima.length) > Math.max(x.length, ultima.length) / 4) return;
    const s = somiglianza(x, ultima); if (s > base) { base = s; pos = i; } });
  if (base < 0.75) return null;
  const prima = riga.slice(0, pos);
  const altre = nome.map((n) => Math.max(0, ...prima.map((x) => (x.length === 1 && x === n[0] ? 0.7 : somiglianza(x, n)))));
  const media = altre.length ? altre.reduce((a, b) => a + b, 0) / altre.length : 1;
  const stessoTipo = tipo && prima.some((x) => gruppo(x) === tipo);
  // Parole in più tra "via" e il nome: è probabile che esista una via più precisa.
  const inizio = tipo ? prima.findIndex((x) => TIPI[x]) : -1;
  const inPiu = inizio < 0 ? 0 : prima.slice(inizio + 1).filter((x) => x.length > 1 && !VUOTE.has(x) && !nome.some((n) => somiglianza(x, n) >= 0.7)).length;
  return { punti: (inPiu ? -0.06 : 0) + 0.6 * base + 0.25 * media + (stessoTipo ? 0.15 : 0), pos, tipo: !tipo || !!stessoTipo };
}

function civicoDopo(riga, pos) {
  for (let i = pos + 1; i < riga.length; i++) {
    if (i > pos + 1 && /^(PALAZZO|PAL|PALAZZINA|INT|INTERNO|PIANO)$/.test(riga[i - 1])) continue; // "Palazzo 3 n. 12": il civico è 12
    const bis = riga.slice(i, i + 2).join('').match(/^\d{1,4}(BIS|TER)/); // 12 bis è un altro portone
    if (bis) return bis[0];
    if (riga[i] === 'SNC' || riga.slice(i, i + 3).join('') === 'SNC') return 'SNC';
    // Tra cifre la lettura confonde O, I, L, S, B con 0, 1, 1, 5, 8. In fondo può essere una lettera vera: 12B.
    const x = /\d/.test(riga[i]) ? riga[i].replace(/[OILSB](?=[\dOILSB])|(?<=\d)[OIL]$/g, (c) => ({ O: 0, I: 1, L: 1, S: 5, B: 8 })[c]) : /^[IL]$/.test(riga[i]) && i === riga.length - 1 ? '1' : riga[i];
    const m = x.match(/^(\d{1,4})([A-Z]?)$/);
    if (m) return m[1] + (m[2] || (/^[A-Z]$/.test(riga[i + 1] || '') && !(/^[NP]$/.test(riga[i + 1]) && /^\d{1,3}$/.test(riga[i + 2] || '')) ? riga[i + 1] : '')); // "12 p. 2" è il piano
  }
  return '';
}

const TITOLI = /^(SIG|SIGRA|SIGG|SIGNOR|SIGNORA|SIGNORI|GENT|GENTMO|GENTMA|GENTILE|EGR|EGREGIO|SPETT|SPETTLE|DOTT|DOTTSSA|DR|AVV|ING|GEOM|RAG|PROF|MO|MA|RA|LE|SSA|ALLA|AL|DESTINATARIO)$/;
const NON_NOMI = /RACCOMANDAT|POSTE|ITALIAN|AFFRANC|MITTENT|RICEVUTA|RITORNO|ATTI GIUDIZIARI|COMUNE DI|AGENZIA|INTEGRA|WWW|INDIRIZZO ASSENTE/;
const maiuscole = (p) => p.toLowerCase().replace(/(^|['’-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());

// Il nome sta nelle righe subito sopra la via.
export function nomeSopra(righe, i) {
  for (let k = i - 1; k >= Math.max(0, i - 3); k--) {
    // Una cifra dentro una parola è una lettera letta male: R0SSI, MAR1A.
    const r = righe[k].replace(/^[^\p{L}\d]*[\p{L}\d/]{1,4}\.\s*(?=\p{Lu}{2})/u, '') // "Sig." letto "3g." o "5/9."
      .replace(/^(?=\P{L}*(?:\p{L}\P{L}+)?\d)(?:[^\p{L}\d]|\p{L}(?!\p{L})|\d{1,2}(?!\d))+\s(?=\p{Lu}{2})/u, '') // oppure "S$ 3." o "- 2"
      .replace(/(^|\s)[\\|]?\/(?=\p{Lu}{3})/u, '$1V') // la V iniziale letta come sbarra
      .replace(/(^|\s)(\p{L}) (\p{L}{3,})/gu, (t, s, x, y) => (NOMI.has(parole(x + y)[0]) ? s + x + y : t)) // "A NTONIETTA"
      .replace(/\p{L}*\d\p{L}*/gu, (p) => (/\p{L}{2}/u.test(p) && /^\D*\d\D*$/.test(p) ? p.replace(/[01458]/, (c) => ({ 0: 'O', 1: 'I', 4: 'A', 5: 'S', 8: 'B' })[c]) : p));
    if (/\d/.test(r) || NON_NOMI.test(parole(r).join(' ')) || /\bC\/O\b|PRESSO/i.test(r)) continue;
    const nome = r.split(/[^\p{L}'’-]+/u).filter((x) => x.length > 1 && /\p{L}{2}/u.test(x) && !TITOLI.test(parole(x).join('')));
    // Nome stampato in maiuscolo: le parole minuscole accanto sono scritte della colonna vicina.
    if (nome.filter((x) => /^\p{Lu}{3}/u.test(x)).length > 1) nome.splice(0, Infinity, ...nome.filter((x) => /^\p{Lu}|^(d[aei]|del|della|in)$/u.test(x)));
    while (nome.length > 2 && parole(nome[0]).join('').length < 3 && !/^(DE|DI|LO|LA|LE|LI|DA|D|EL)$/i.test(nome[0])) nome.shift(); // resto di "Sig." letto male
    if (nome.length >= 2 && nome.length <= 6) return nome.map(maiuscole).join(' ');
  }
  return '';
}

// Il codice della raccomandata sta sopra il nome: almeno 6 cifre, anche divise da spazi o trattini.
function codiceSopra(tutte, i) {
  const righe = tutte.map((r) => r.replace(/^.*\bPACCO\s+\d+\s*[-–]\s*\d+/i, '')); // "PACCO 1 - 67" è il mazzo, non il codice
  // Codice dell'azienda: 5 cifre da sole, subito sopra il nome. A destra può esserci il numero dell'atto, più lungo.
  for (let k = i - 1; k >= Math.max(0, i - 5); k--) {
    if (/\p{L}{3}/u.test(righe[k])) continue;
    const m = righe[k].match(/(?<![\dA-Z.,\/-])\d{5}(?![\dA-Z.,\/-])/i);
    if (m) return m[0];
  }
  // Alcune buste ne hanno 4, sempre da sole nella riga: con altri numeri accanto è una data o un pezzo di un codice lungo.
  for (let k = i - 1; k >= Math.max(0, i - 5); k--) {
    const m = !/\p{L}{3}/u.test(righe[k]) && righe[k].match(/^[^\d]*(?<![A-Z.,\/-])(\d{4})(?![A-Z.,\/-])[^\d]*$/i);
    if (m) return m[1];
  }
  for (let k = i - 1; k >= Math.max(0, i - 7); k--) {
    const r = righe[k].toUpperCase().replace(/\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/g, ' ');
    for (const m of r.matchAll(/(?:\b[A-Z]{1,4}[ -]?)?\d[\dOIL]*(?:[ .\/-]{1,3}[\dOIL]*\d[\dOIL]*)*(?:[ -]?[A-Z]{1,2}\b)?/g)) {
      const c = m[0].replace(/[^A-Z0-9]/g, '').replace(/^(?:RACC|NR|N|COD)(?=\d)/, '');
      if ((c.match(/\d/g) || []).length >= 6) return c;
    }
  }
  return '';
}
export const corto = (c) => /^\d{4,5}$/.test(c); // il codice dell'azienda
const codiceMigliore = (a, b) => [a, b].find((c) => /^\d{5}$/.test(c)) || [a, b].find(corto) || a || b;
// Per il confronto: lettere e cifre che la lettura confonde contano uguali.
export const chiaveCodice = (c) => (c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');

// Stesso codice = stessa raccomandata. conflitto: gli indirizzi sono diversi: decide la persona.
export function trovaDoppione(t, tutte) {
  const stessi = tutte.filter((x) => x.id !== t.id && x.codici?.some((c) => t.codici?.includes(c))).map((x) => confrontaBuste(t, x));
  return stessi.find((x) => !x.conflitto) || stessi[0] || null; // tenute separate con lo stesso codice: vale quella con lo stesso indirizzo
}
function confrontaBuste(t, vecchia) {
  const altri = vecchia.nome && t.nome && !stessoNome(vecchia.nome, t.nome); // stessa casa, persone diverse: forse il codice è letto male
  const conflitto = altri || !!(vecchia.via && t.via && !stessoLuogo(vecchia, t)); // anche se l'indirizzo è incerto: unire da soli due buste diverse ne farebbe sparire una
  return { vecchia, conflitto };
}

// --- Copia di sicurezza --- Un file rovinato non deve bloccare l'app: i campi mancanti diventano vuoti, quelli sbagliati si tolgono.
const testi = (x, campi) => Object.fromEntries(campi.map((k) => [k, ['string', 'number'].includes(typeof x[k]) ? String(x[k]) : '']));
const punto = (p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lon);
const idBuono = (x) => typeof x?.id === 'string' && /^[\w-]+$/.test(x.id);
const esitoBuono = (x) => Object.hasOwn(ESITI, x?.esito) && Number.isFinite(x.quando);
const gpsBuono = (g) => (punto(g) && Number.isFinite(g.acc) ? { lat: g.lat, lon: g.lon, acc: g.acc } : undefined);
const ultimoEsito = (t) => Math.max(0, t.quando || 0, t.modificata || 0, ...(t.precedenti || []).map((p) => p.quando || 0));
function pulisci(t) {
  if (!punto(t)) Object.assign(t, { lat: null, lon: null });
  if (t.gps && !(t.gps = gpsBuono(t.gps))) delete t.gps;
  for (const k of ['ordine', 'modificata']) if (k in t && !Number.isFinite(t[k])) delete t[k];
  if ('per' in t && !/^\d{4}-\d\d-\d\d$/.test(t.per)) delete t.per;
  for (const [k, buono] of [['precedenti', esitoBuono], ['codici', (c) => typeof c === 'string'], ['dubbi', (c) => typeof c === 'string']]) if (k in t) t[k] = Array.isArray(t[k]) ? t[k].filter(buono) : [];
  return t;
}
// All'apertura: una busta rovinata in memoria va tra quelle da controllare, invece di bloccare tutte le schermate. null: non si può usare.
export function ripara(x) {
  if (typeof x?.id !== 'string') return null;
  const t = pulisci({ ...x, ...testi(x, ['codice', 'nome', 'via', 'civico', 'comune', 'nota']) });
  if (!Number.isFinite(t.creato)) t.creato = Date.now();
  if (t.esito && Object.hasOwn(ESITI, t.esito)) { if (!Number.isFinite(t.quando)) t.quando = t.creato; }
  else if (t.esito) { delete t.esito; delete t.quando; t.stato = 'controllare'; }
  if (!['pronta', 'controllare', 'lettura'].includes(t.stato) || (t.stato === 'lettura' && !(t.foto?.size > 0))) t.stato = 'controllare';
  return t;
}
// La busta da salvare, oppure null se non è valida o se sul telefono ce n'è una lavorata più di recente.
export function bustaDaCopia(x, sulTelefono) {
  if (!idBuono(x) || (x.esito && !esitoBuono(x))) return null;
  const t = pulisci({ ...x, ...testi(x, ['codice', 'nome', 'via', 'civico', 'comune', 'nota']), stato: x.stato === 'pronta' && x.via ? 'pronta' : 'controllare', creato: Number.isFinite(x.creato) ? x.creato : Date.now() });
  delete t.foto;
  return sulTelefono && (sulTelefono.stato === 'lettura' || ultimoEsito(sulTelefono) > ultimoEsito(t)) ? null : t;
}
// Posti, note e nomi: quello sul telefono resta se è stato cambiato dopo la copia.
export const piuRecente = (mio, copia) => (mio?.modificata || 0) > (copia.modificata || 0);
export function postoDaCopia(x) {
  if (!idBuono(x)) return null;
  const p = { ...x, ...testi(x, ['nome', 'via', 'civico', 'comune', 'dove']), quando: Number.isFinite(x.quando) ? x.quando : Date.now() };
  return punto(p) ? p : Object.assign(p, { lat: null, lon: null });
}

// Porta nella vecchia ciò che la nuova ha in più. Un esito di un giorno passato va tra i precedenti e la tappa si riapre.
export function fondi(vecchia, nuova, inizioOggi) {
  if (vecchia.stato !== 'pronta' && nuova.stato === 'pronta') {
    Object.assign(vecchia, { via: nuova.via, civico: nuova.civico, comune: nuova.comune, stato: 'pronta' });
    delete vecchia.foto;
  }
  for (const k of ['codice', 'nome', 'via', 'civico', 'comune', 'nota']) vecchia[k] ||= nuova[k] || '';
  vecchia.codici = [...new Set([...(vecchia.codici || []), ...(nuova.codici || [])])];
  if (vecchia.esito && (nuova.esito || vecchia.quando < inizioOggi)) {
    (vecchia.precedenti ??= []).push({ esito: vecchia.esito, quando: vecchia.quando, gps: vecchia.gps });
    for (const k of ['esito', 'quando', 'gps', 'ordine']) delete vecchia[k];
  }
  if (nuova.esito) for (const k of ['esito', 'quando', 'gps', 'posto']) if (nuova[k]) vecchia[k] = nuova[k];
  return vecchia;
}

// Una lettera letta male non conta, ma Mario e Maria sono due persone: due nomi veri e diversi non sono lo stesso.
const stessaParola = (x, n) => x === n || (somiglianza(x, n) >= 0.8 && !(NOMI.has(x) && NOMI.has(n)));
export function stessoNome(a, b) {
  const [corto, lungo] = [parole(a), parole(b)].sort((x, y) => x.length - y.length);
  return corto.length > 0 && corto.every((n) => lungo.some((x) => stessaParola(x, n)));
}

// Nomi più comuni: servono solo a scegliere tra due letture diverse, mai a cambiare un nome letto.
const NOMI = new Set(('MARIO MARIA ANNA GIUSEPPE GIUSEPPINA ANTONIO ANTONIETTA ANTONELLA ROSA ROSARIA ROSANNA LUIGI LUIGIA LUISA CARMELA CARMELO CARMINE VINCENZO VINCENZA ANGELA ANGELO GERARDO GERARDINA FILOMENA RAFFAELE RAFFAELLA GIOVANNI GIOVANNA MICHELE MICHELA TERESA DOMENICO DOMENICA LUCIA LUCIANO ASSUNTA FRANCESCO FRANCESCA SALVATORE PASQUALE PASQUALINA GENNARO CIRO ELENA ELISA CATERINA CONCETTA IMMACOLATA PATRIZIA PAOLO PAOLA PIETRO MARCO MATTEO LUCA ANDREA ALESSANDRO ALESSANDRA STEFANO STEFANIA ROBERTO ROBERTA SERGIO CLAUDIO CLAUDIA DANIELE DANIELA SIMONE SARA LAURA CHIARA FEDERICA FEDERICO VALENTINA MARTINA GIULIA GIORGIO FABIO MASSIMO MAURIZIO BRUNO BRUNA NICOLA RITA ADELE IDA ALDO ALFONSO ALFREDO ARMANDO ATTILIO AMALIA AMELIA CARLO CARLA COSIMO DONATO DONATA EMILIA EMILIO ENRICO ENZO ERNESTO EUGENIO FAUSTO FELICE FERDINANDO FIORELLA FRANCO FRANCA GABRIELE GAETANO GAETANA GERMANO GIACOMO GIANLUCA GIANLUIGI GIUSTINA GRAZIA GUIDO IOLANDA IRENE ISABELLA IVANA LEONARDO LIDIA LILIANA LOREDANA LORENZO LUCREZIA MARCELLO MARGHERITA MARILENA MARTA MONICA NADIA NAZARIO NUNZIA NUNZIO OFELIA OLGA PALMA RENATO ROCCO SABATO SABRINA SANDRO SEBASTIANO SILVANA SILVIA SILVIO SONIA TIZIANA UMBERTO VALERIA VALERIO VERONICA VITO VITTORIA VITTORIO').split(' '));
const votoNome = (n) => { const p = parole(n); if (/WWW|INTEGRA/.test(p.join(' '))) return -9; return p.length < 2 ? p.length - 2 : p.some((x) => NOMI.has(x)) - p.filter((x) => x.length < 3 && !/^(DE|DI|LO|LA|LE|DA|D)$/.test(x)).length; };
const nomeMigliore = (a, b) => (votoNome(b) - votoNome(a) || (stessoNome(a, b) ? parole(b).join('').length - parole(a).join('').length : 0)) > 0 ? b : a; // a parità, quello con più lettere: la prima a volte si perde
// Due letture della stessa foto: ognuna completa l'altra. Se non sono d'accordo sull'indirizzo, decide la persona.
export function unisciLetture(a, b) {
  if (!b.via || (a.via && a.sicuro && !b.sicuro)) return { ...a, codice: codiceMigliore(a.codice, b.codice), nome: nomeMigliore(a.nome, b.nome) };
  if (!a.via || (b.sicuro && !a.sicuro)) return unisciLetture(b, { ...a, via: '' });
  const nome = nomeMigliore(a.nome, b.nome), stessa = a.via === b.via && a.comune === b.comune;
  return { ...a, codice: codiceMigliore(a.codice, b.codice), nome, civico: a.civico || (stessa ? b.civico : ''), sicuro: stessa && a.civico === b.civico && a.sicuro };
}

// zone = { "Centola": { vie: {...}, frazioni: ["Palinuro"] } }. Dice quale comune, o sua frazione, è nominato nelle parole.
const nomiZona = new Map();
const paroleDi = (n) => { if (!nomiZona.has(n)) nomiZona.set(n, parole(n)); return nomiZona.get(n); };
function trovaLuogo(p, luogo) { // punteggio del luogo nelle parole: a parità vince il nome più lungo, poi quello che viene prima
  const n = paroleDi(luogo);
  let meglio = 0;
  for (let i = 0; i + n.length <= p.length; i++) {
    let v = 1;
    for (let k = 0; k < n.length && v >= 0.8; k++) v = Math.abs(p[i + k].length - n[k].length) > 2 ? 0 : Math.min(v, somiglianza(p[i + k], n[k]));
    if (v >= 0.8 && (v === 1 || n.join('').length > 4)) meglio = Math.max(meglio, v + n.length / 100 - i / 10000);
  }
  return meglio;
}
export function comuneIn(p, zone) {
  let meglio = '', punti = 0;
  for (const c of Object.keys(zone)) { const v = trovaLuogo(p, c); if (v > punti) { punti = v; meglio = c; } }
  if (meglio) return meglio;
  for (const [c, z] of Object.entries(zone)) {
    for (const f of z.frazioni || []) {
      const v = trovaLuogo(p, f);
      if (v < 0.86) continue; // le frazioni sono migliaia: "di fronte" non è "Fonte"
      if (v > punti) { punti = v; meglio = c; } else if (v && v === punti && meglio !== c) meglio = ''; // stessa frazione in due comuni
    }
  }
  return meglio;
}
export const stessoLuogo = (a, b) => chiave(a.via, a.civico) === chiave(b.via, b.civico)
  && (!a.comune || !b.comune || chiave(a.comune) === chiave(b.comune)); // comune non indicato: vale per tutti

// Lavorate per città e poi per via, in ordine alfabetico: [[città, [[via, buste]]]]. "V. Roma" e "Via Roma" sono la stessa via.
const alfabeto = new Intl.Collator('it', { sensitivity: 'base' }).compare, numeri = new Intl.Collator('it', { numeric: true }).compare; // creati una volta: con migliaia di buste localeCompare è lento
export function perCittaVia(l) {
  const gruppi = (x, campo, vuoto) => {
    const g = new Map();
    for (const t of x) { const k = chiave(t[campo] || ''); if (!g.has(k)) g.set(k, []); g.get(k).push(t); }
    return [...g.values()].map((y) => [y[0][campo] || vuoto, y]).sort((a, b) => alfabeto(a[0], b[0]));
  };
  return gruppi(l, 'comune', 'Città non letta').map(([c, x]) => [c, gruppi(x, 'via', 'Via non letta')
    .map(([v, y]) => [v, y.sort((a, b) => numeri(a.civico || '', b.civico || '') || b.quando - a.quando)])]);
}

// Dal testo letto sulla busta a nome, via, civico e comune. sicuro=false: va controllato a mano.
export function trovaIndirizzo(testo, zone) {
  const grezze = testo.split('\n').filter((r) => parole(r).length);
  // "Scala B" è una scala, non il comune di Scala.
  const righe = grezze.map((r) => parole(r.replace(/\bscala\s+(?:[a-z]|\d{1,2})\b/i, ' ').replace(/(\d)\s+["“”'‘’]+\s*\p{L}\s*$/u, '$1'))); // 94 "e: una macchia, non il civico 94E
  // Prima solo nei comuni nominati: più veloce e meno errori. Se non basta, in tutti.
  const nominati = Object.fromEntries(righe.map((r) => comuneIn(r, zone)).filter(Boolean).map((c) => [c, zone[c]]));
  const stretta = cerca(grezze, righe, nominati, zone);
  return stretta?.sicuro || (stretta && stretta.letto) ? pulito(stretta) : pulito(cerca(grezze, righe, zone, zone)
    || { codice: codiceSopra(grezze, grezze.length), nome: '', via: '', civico: '', comune: '', vecchia: '', sicuro: false });
}
const pulito = ({ letto, ...r }) => r;
function cerca(grezze, righe, dove, zone) {
  const trovate = new Map(), seguito = [];
  righe.forEach((riga, i) => {
    // Senza "via" e senza numeri è più facile che sia il nome: "Foggia Mario" non è "Via E. A. Mario".
    const forseNome = !riga.some((x) => TIPI[x] || /\d/.test(x)) ? 0.3 : 0;
    for (const [comune, z] of Object.entries(dove)) {
      for (const nome in z.vie) {
        const c = confronta(riga, nome);
        if (!c) continue;
        const letto = ((seguito[i] ??= {})[c.pos] ??= comuneIn([...riga.slice(c.pos + 1), '|', ...(righe[i + 1] || []), '|', ...(righe[i + 2] || [])], zone));
        const via = z.vie[nome].ora || nome, k = comune + '|' + via;
        const punti = c.punti + (letto === comune ? 0.1 : 0) - forseNome;
        if (!(trovate.get(k)?.punti >= punti)) trovate.set(k, { via, vecchia: via === nome ? '' : nome, comune, letto, tipo: c.tipo, civico: civicoDopo(riga, c.pos), punti, i });
      }
    }
  });
  const [prima, seconda] = [...trovate.values()].sort((a, b) => b.punti - a.punti);
  if (!prima) return null;
  const unica = [...trovate.values()].filter((x) => x.via === prima.via).length === 1;
  const comune = prima.letto === prima.comune || (!prima.letto && unica) ? prima.comune : prima.letto;
  const sicuro = prima.punti >= 0.85 && prima.tipo && prima.letto === prima.comune && !!prima.civico && !(seconda && prima.punti - seconda.punti < 0.05);
  return { codice: codiceSopra(grezze, prima.i), nome: nomeSopra(grezze, prima.i), via: prima.via, civico: prima.civico, comune, vecchia: prima.vecchia, sicuro, letto: prima.letto === prima.comune };
}

// zona.vie = { "Via Roma": { c: [lat, lon], n: { "12": [lat, lon] } } }
export function costruisciZona(elementi) {
  const vie = {};
  const prendi = (nome) => (vie[nome] ??= { p: [], n: {} });
  const nomi = new Map();
  const punto = (e) => (e.center ? [e.center.lat, e.center.lon] : [e.lat, e.lon]);
  for (const e of elementi) {
    if (!e.tags?.highway || !e.tags.name) continue;
    prendi(e.tags.name).p.push(punto(e));
    nomi.set(chiave(e.tags.name), e.tags.name);
  }
  for (const e of elementi) {
    const via = e.tags?.['addr:street'], num = e.tags?.['addr:housenumber'];
    if (!via || !num) continue;
    const nome = nomi.get(chiave(via)) || via;
    nomi.set(chiave(via), nome);
    prendi(nome).n[parole(num).join('')] = punto(e);
  }
  // Contrade e località: spesso l'indirizzo è solo quello.
  for (const e of elementi) {
    if (e.tags?.place && e.tags.name && e.lat != null) {
      const nome = TIPI[parole(e.tags.name)[0]] ? e.tags.name : `Località ${e.tags.name}`;
      if (!nomi.has(chiave(nome))) { nomi.set(chiave(nome), nome); prendi(nome).p.push(punto(e)); }
    }
  }
  for (const v of Object.values(vie)) {
    const punti = v.p.length ? v.p : Object.values(v.n);
    v.c = [0, 1].map((k) => punti.reduce((s, x) => s + x[k], 0) / punti.length);
    delete v.p;
  }
  return vie;
}

export const frazioniDa = (elementi) => [...new Set(elementi.filter((e) => /^(town|village|hamlet|suburb)$/.test(e.tags?.place) && e.tags.name).map((e) => e.tags.name))];

// I civici possono essere un testo compatto "12:dlat:dlon 14B:…", in centomillesimi di grado dal centro della via.
const aperti = new WeakMap(), indici = new WeakMap();
export function civici(v) {
  if (typeof v.n !== 'string') return v.n || {};
  if (!aperti.has(v)) aperti.set(v, Object.fromEntries(v.n.split(' ').filter(Boolean).map((x) => { const [n, a, b] = x.split(':'); return [n, [v.c[0] + a / 1e5, v.c[1] + b / 1e5]]; })));
  return aperti.get(v);
}
export const compatta = (v) => ({ c: v.c.map((x) => +x.toFixed(5)), n: Object.entries(v.n).map(([n, p]) => `${n}:${Math.round((p[0] - +v.c[0].toFixed(5)) * 1e5)}:${Math.round((p[1] - +v.c[1].toFixed(5)) * 1e5)}`).join(' ') });
export const quanti = (v) => (typeof v.n === 'string' ? (v.n ? v.n.split(' ').length : 0) : Object.keys(v.n || {}).length);
function viaDi(z, via) { // la via con quel nome, anche scritto in altro modo o vecchio
  if (!indici.has(z.vie)) indici.set(z.vie, new Map(Object.keys(z.vie).map((v) => [chiave(v), v])));
  const nome = z.vie[via] ? via : indici.get(z.vie).get(chiave(via));
  return nome && (z.vie[nome].ora ? z.vie[z.vie[nome].ora] : z.vie[nome]);
}

// Altri nomi della stessa strada: quelli della mappa ("ora" = nome di oggi) più quelli aggiunti a mano, nomi = [{ via, comune, nome }].
const gemelle = new WeakMap();
export const nomeComune = (comune, zone) => (zone[comune] ? comune : Object.keys(zone).find((c) => comune && chiave(c) === chiave(comune)) || comune); // scritto a mano "agropoli" è Agropoli
const zonaDi = (comune, zone) => zone[nomeComune(comune, zone)];
export function altriNomi(t, zone, nomi = []) {
  if (!t.via) return [];
  const z = zonaDi(t.comune, zone), qui = chiave(t.via), l = new Map();
  if (z) {
    if (!gemelle.has(z.vie)) {
      const m = new Map();
      for (const v in z.vie) if (z.vie[v].ora) { const k = chiave(z.vie[v].ora), g = m.get(k) || [z.vie[v].ora]; g.push(v); for (const x of g) m.set(chiave(x), g); }
      gemelle.set(z.vie, m);
    }
    const p = parole(t.via), dentro = (x, y) => x.every((w) => y.includes(w));
    // "Via Gramsci" per "Via Antonio Gramsci" è lo stesso nome più corto: non serve mostrarlo.
    for (const v of gemelle.get(z.vie).get(qui) || []) if (z.vie[v]?.mio || !(dentro(parole(v), p) || dentro(p, parole(v)))) l.set(chiave(v), v);
  }
  for (const n of nomi) {
    if (chiave(n.comune) !== chiave(t.comune || '')) continue;
    if (chiave(n.via) === qui) l.set(chiave(n.nome), n.nome); else if (chiave(n.nome) === qui) l.set(chiave(n.via), n.via);
  }
  l.delete(qui);
  return [...l.values()];
}
// I nomi aggiunti a mano entrano tra le vie, così la lettura delle buste li riconosce. Un nome che è già di un'altra via resta solo da mostrare.
export function conNomi(zone, nomi) {
  for (const z of Object.values(zone)) if (Object.values(z.vie).some((v) => v.mio)) z.vie = Object.fromEntries(Object.entries(z.vie).filter(([, v]) => !v.mio));
  for (const n of nomi) {
    const z = zonaDi(n.comune, zone), vera = z && Object.keys(z.vie).find((v) => chiave(v) === chiave(n.via));
    if (vera && !Object.keys(z.vie).some((v) => chiave(v) === chiave(n.nome))) z.vie = { ...z.vie, [n.nome]: { ora: z.vie[vera].ora || vera, mio: true } };
  }
}

export function posizione(via, civico, zone = {}, storico = [], comune = '') {
  const visto = civico && storico.findLast((s) => s.gps && !s.posto && s.gps.acc <= 40 && !['errato', 'incompleto'].includes(s.esito) && stessoLuogo(s, { via, civico, comune }));
  if (visto) return { lat: visto.gps.lat, lon: visto.gps.lon, precisione: 'civico' };
  // Stessa via in più comuni e comune ignoto: meglio non indovinare.
  const con = (comune ? [zonaDi(comune, zone)].filter(Boolean) : Object.values(zone)).map((z) => viaDi(z, via)).filter(Boolean);
  if (con.length !== 1) return { lat: null, lon: null, precisione: 'nessuna' };
  const v = con[0], n1 = civici(v);
  const da = (p, precisione) => ({ lat: p[0], lon: p[1], precisione });
  const num = parole(civico || '').join('');
  if (num && n1[num]) return da(n1[num], 'civico');
  const n = parseInt(num, 10);
  const vicino = Object.keys(n1).map((x) => [x, Math.abs(parseInt(x, 10) - n)])
    .filter(([x, d]) => d <= 20 && parseInt(x, 10) % 2 === n % 2).sort((a, b) => a[1] - b[1])[0];
  if (vicino) return da(n1[vicino[0]], 'vicino');
  return v.c ? da(v.c, 'via') : { lat: null, lon: null, precisione: 'nessuna' };
}

export function metri(a, b) {
  const r = Math.PI / 180;
  const x = (b.lon - a.lon) * r * Math.cos(((a.lat + b.lat) / 2) * r), y = (b.lat - a.lat) * r;
  return Math.hypot(x, y) * 6371000;
}

// costo(a, b): quanto costa andare da a a b. Senza strade sono i metri in linea d'aria; con strade.js i secondi, diversi tra andata e ritorno.
export function lunghezza(tappe, partenza, costo = metri) {
  let prima = partenza, tot = 0;
  for (const t of tappe) { if (prima) tot += costo(prima, t); prima = t; }
  return tot;
}

export function ordina(tappe, partenza, costo = metri) {
  const resto = tappe.filter((t) => t.lat != null), senza = tappe.filter((t) => t.lat == null);
  let giro = [];
  let qui = partenza || resto[0];
  while (resto.length) {
    let m = 0;
    resto.forEach((t, i) => { if (costo(qui, t) < costo(qui, resto[m])) m = i; });
    qui = resto.splice(m, 1)[0];
    giro.push(qui);
  }
  const d = (a, b) => (a && b ? costo(a, b) : 0), n = giro.length;
  for (let meglio = true, volte = 0; meglio && volte < 50; volte++) {
    meglio = false;
    // Gira al contrario un pezzo. Con i sensi unici cambia anche il costo dentro il pezzo: av e ind sono le somme all'andata e al ritorno.
    const av = [0], ind = [0];
    const somme = () => { for (let k = 1; k < n; k++) { av[k] = av[k - 1] + d(giro[k - 1], giro[k]); ind[k] = ind[k - 1] + d(giro[k], giro[k - 1]); } };
    somme();
    for (let i = 0; i < n - 1; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = i ? giro[i - 1] : partenza, z = giro[j + 1];
        if (d(a, giro[j]) + d(giro[i], z) + ind[j] - ind[i] < d(a, giro[i]) + d(giro[j], z) + av[j] - av[i] - 0.01) {
          giro.splice(i, j - i + 1, ...giro.slice(i, j + 1).reverse());
          somme(); meglio = true;
        }
      }
    }
    // Sposta una, due o tre tappe di fila in un altro punto, senza girarle.
    for (let q = 1; q <= 3; q++) {
      for (let i = 0; i + q <= n; i++) {
        const pezzo = giro.slice(i, i + q), altre = [...giro.slice(0, i), ...giro.slice(i + q)], a = i ? giro[i - 1] : partenza;
        const tolto = d(a, pezzo[0]) + d(pezzo[q - 1], giro[i + q]) - d(a, giro[i + q]);
        let dove = -1, meno = tolto - 0.01;
        for (let k = 0; k <= altre.length; k++) {
          const p = k ? altre[k - 1] : partenza, costa = d(p, pezzo[0]) + d(pezzo[q - 1], altre[k]) - d(p, altre[k]);
          if (costa < meno) { meno = costa; dove = k; }
        }
        if (dove >= 0) { giro = [...altre.slice(0, dove), ...pezzo, ...altre.slice(dove)]; meglio = true; }
      }
    }
  }
  return [...giro, ...senza];
}

export function sposta(lista, da, a) {
  const l = [...lista];
  l.splice(Math.max(0, Math.min(l.length - 1, a)), 0, ...l.splice(da, 1));
  return l;
}
// Mette una tappa nuova dove allunga meno il giro, senza toccare l'ordine delle altre.
export function inserisci(giro, t, partenza, costo = metri) {
  const d = (a, b) => (a?.lat != null && b?.lat != null ? costo(a, b) : 0);
  let dove = giro.length, meno = Infinity;
  if (t.lat != null) {
    for (let i = 0; i <= giro.length; i++) {
      const a = i ? giro[i - 1] : partenza, z = giro[i], inPiu = d(a, t) + d(t, z) - d(a, z);
      if (a?.lat == null && z?.lat == null) continue;
      if (inPiu < meno) { meno = inPiu; dove = i; }
    }
  }
  return [...giro.slice(0, dove), t, ...giro.slice(dove)];
}
// --- Paesi --- paese(t) dice in che paese si va per quella tappa.
export function perPaese(tappe, paese) { // un gruppo per paese, nell'ordine in cui compaiono
  const m = new Map();
  for (const t of tappe) { const p = paese(t); if (!m.has(p)) m.set(p, []); m.get(p).push(t); }
  return [...m].map(([nome, l]) => ({ nome, tappe: l }));
}
export function blocchi(giro, paese) { // tappe di fila nello stesso paese: se si torna indietro il paese compare due volte
  const l = [];
  giro.forEach((t, i) => { const nome = paese(t); if (l.at(-1)?.nome !== nome) l.push({ nome, da: i, tappe: [] }); l.at(-1).tappe.push(t); });
  return l;
}
// Finisce un paese prima di passare al più vicino tra quelli rimasti.
export function ordinaPaesi(tappe, partenza, paese, costo = metri) {
  const resto = perPaese(tappe, paese), giro = [];
  let qui = partenza;
  const lontano = (g) => Math.min(...g.tappe.filter((t) => t.lat != null).map((t) => (qui ? costo(qui, t) : 0))); // senza posizioni: Infinity, va in fondo
  while (resto.length) {
    let m = 0;
    resto.forEach((g, i) => { if (lontano(g) < lontano(resto[m])) m = i; });
    const l = ordina(resto.splice(m, 1)[0].tappe, qui, costo);
    giro.push(...l);
    qui = l.findLast((t) => t.lat != null) || qui;
  }
  if (costo !== metri) { // ogni tanto l'ordine in linea d'aria capita meglio anche su strada: si tiene il più veloce
    const aria = ordinaPaesi(tappe, partenza, paese), quanto = (g) => lunghezza(g.filter((t) => t.lat != null), partenza, costo);
    if (quanto(aria) < quanto(giro)) return aria;
  }
  return giro;
}
// Una tappa nuova entra tra quelle del suo paese; un paese nuovo va in fondo.
export function inserisciPaese(giro, t, partenza, paese, costo = metri) {
  const b = blocchi(giro, paese).findLast((x) => x.nome === paese(t));
  if (!b) return [...giro, t];
  const fine = b.da + b.tappe.length;
  return [...giro.slice(0, b.da), ...inserisci(b.tappe, t, giro[b.da - 1] || partenza, costo), ...giro.slice(fine)];
}
// --- Fermate --- Stesso posto da raggiungere: stessa via, civico e comune. Senza civico non si sa se è lo stesso portone.
export function luogo(t) {
  if (t.posto) return t.posto;
  const n = parole(t.civico || '').join('');
  return !t.via || !n || /^SNC?$/.test(n) ? t.id : `${chiave(t.via, t.civico)}|${chiave(t.comune)}`;
}
// Una fermata è la sua prima busta più l'elenco di tutte. Sta dove compare la prima.
export function fermate(tappe) {
  const m = new Map();
  for (const t of tappe) { const k = luogo(t); if (!m.has(k)) m.set(k, []); m.get(k).push(t); }
  return [...m.values()].map((l) => { const { lat, lon } = l.find((t) => t.lat != null) || l[0]; return { ...l[0], lat, lon, tappe: l }; });
}
// Rimanda la prima fermata in fondo al suo paese. Se lì sono già state saltate tutte, si passa al paese dopo e quelle vanno in fondo al giro.
export function salta(giro, saltate, paese) {
  const qui = blocchi(giro, paese)[0].tappe, via = new Set(saltate).add(luogo(giro[0])), n = qui.length;
  if (qui.every((f) => via.has(luogo(f)))) return { giro: [...giro.slice(n), ...qui], saltate: [], finito: true };
  return { giro: [...qui.slice(1), qui[0], ...giro.slice(n)], saltate: [...via], finito: false };
}
// Google Maps accetta poche fermate per volta. Buste di fila allo stesso punto sono una fermata sola.
export function gruppi(tappe, fermate = 10) {
  const l = [];
  let ultimo = '';
  tappe.forEach((t, i) => {
    if (t.lat == null) return;
    const qui = `${t.lat.toFixed(6)},${t.lon.toFixed(6)}`;
    if (!l.length || (qui !== ultimo && l.at(-1).punti.length >= fermate)) l.push({ da: i + 1, punti: [] });
    if (qui !== l.at(-1).punti.at(-1)) l.at(-1).punti.push(qui);
    l.at(-1).a = i + 1; ultimo = qui;
  });
  return l;
}
// Senza partenza Google Maps parte da dove si trova il telefono.
export const linkMaps = (punti, partenza) => 'https://www.google.com/maps/dir/?' + new URLSearchParams({
  api: 1, travelmode: 'driving', ...(partenza ? { origin: `${partenza.lat},${partenza.lon}` } : {}), destination: punti.at(-1),
  ...(punti.length > 1 ? { waypoints: punti.slice(0, -1).join('|') } : {}),
});

// A che ora quella persona è stata trovata qui, portiere escluso (senza nome: chiunque a questo indirizzo). Il più recente per primo.
// solito: le due ore con più consegne, solo da 3 in su e se sono più della metà.
export function orari(tappa, storico) {
  const volte = storico.filter((s) => s.id !== tappa.id && s.esito === 'consegnata' && stessoLuogo(s, tappa) && (s.posto || '') === (tappa.posto || '')
    && !(s.nome && tappa.nome && !stessoNome(s.nome, tappa.nome))).map((s) => s.quando).sort((a, b) => b - a)
    .filter((q, i, l) => !i || new Date(q).toDateString() !== new Date(l[i - 1]).toDateString()); // più buste nella stessa visita: una volta
  const ore = volte.map((q) => new Date(q).getHours());
  let solito = null;
  for (const da of [...new Set(ore)].sort((a, b) => a - b)) {
    const n = ore.filter((o) => o === da || o === da + 1).length;
    if (n > (solito?.n || 0)) solito = { da, a: da + 2, n };
  }
  return { volte, solito: volte.length >= 3 && solito.n * 2 > volte.length ? solito : null };
}
// L'elenco chiede gli avvisi per ogni busta sullo stesso archivio: si raggruppa per indirizzo una volta sola.
const perIndirizzo = new WeakMap();
function allIndirizzo(tappa, storico) {
  let m = perIndirizzo.get(storico);
  if (!m) {
    perIndirizzo.set(storico, m = new Map());
    for (const s of storico) { const k = chiave(s.via, s.civico); if (m.has(k)) m.get(k).push(s); else m.set(k, [s]); }
  }
  return m.get(chiave(tappa.via, tappa.civico)) || [];
}
export const avvisi = (tappa, storico) => allIndirizzo(tappa, storico).filter((s) => s.id !== tappa.id && ESITI[s.esito]?.nonTrovato
  && stessoLuogo(s, tappa)
  && !(s.nome && tappa.nome && !stessoNome(s.nome, tappa.nome)));

// Posti diversi registrati per l'indirizzo scritto sulla busta. certo = il nome coincide, oppure il posto vale per tutti.
export function postiPer(tappa, posti, testo = '') {
  const possibili = posti.filter((p) => p.via && stessoLuogo(p, tappa)
    && !(p.nome && tappa.nome && !stessoNome(p.nome, tappa.nome)));
  const lette = parole(testo);
  const combacia = (p) => parole(p.nome || '').every((n) => lette.some((x) => stessaParola(x, n)));
  const conNome = possibili.filter((p) => parole(p.nome || '').length && combacia(p));
  return { possibili, certo: conNome.at(-1) || possibili.filter((p) => !parole(p.nome || '').length).at(-1) };
}

// Busta senza civico: cosa si sa già della stessa persona nella stessa via. archivio = buste e posti diversi, dal più vecchio.
// Nome e cognome devono essere uguali lettera per lettera: qui si compila un indirizzo, e Mario non è Maria.
export const senzaCivico = (t) => /^(SNC?)?$/.test(parole(t.civico || '').join(''));
export function dallArchivio(t, archivio) {
  const nome = parole(t.nome || '');
  if (nome.length < 2 || !t.via || !senzaCivico(t)) return {};
  const uguali = archivio.filter((x) => {
    const n = parole(x.nome || ''), [corto, lungo] = n.length < nome.length ? [n, nome] : [nome, n];
    return x.id !== t.id && x.via && !['errato', 'incompleto'].includes(x.esito) && corto.length > 1 && corto.every((p) => lungo.includes(p)) && stessoLuogo({ ...x, civico: '' }, { ...t, civico: '' });
  });
  const con = uguali.filter((x) => !senzaCivico(x)), diversi = (l) => new Set(l).size;
  if (con.length) {
    const comuni = con.map((x) => x.comune).filter(Boolean);
    if (diversi(con.map((x) => chiave('', x.civico))) > 1 || diversi(comuni.map((c) => chiave(c))) > 1) return { piu: [...new Set(con.map((x) => x.civico))] };
    return { civico: con.at(-1).civico, comune: t.comune || comuni[0] || '' };
  }
  const x = uguali.findLast((y) => y.gps && !y.posto && y.gps.acc <= 40); // nessun civico neanche in archivio: vale il punto della consegna
  return x ? { gps: { lat: x.gps.lat, lon: x.gps.lon } } : {};
}

// Frase dettata: "Rossi Mario via Roma 12 trovato in via Verdi 8" -> nome, via, civico, dove.
export function daVoce(frase, zone) {
  const [prima, ...dopo] = frase.trim().split(/[\s,]+(?:l['’]ho\s+)?(?:trovat[oa]|consegnat[oa]|adesso sta|ora sta|sta|abita)\s+(?=(?:a|al|allo|alla|all['’]|in|nel|nella|da|dal|dalla|presso|di fronte|difronte|vicino)(?:\s|['’]|\p{L}))/iu);
  const dove = dopo.join(' ').replace(/^(?:a|in)\s+(?=\p{L})/iu, '').trim();
  const p = prima.split(/\s+/);
  const i = p.findIndex((x) => TIPI[parole(x).join('')] && x.length > 1);
  if (i < 0) return { nome: prima.replace(/[\s,]+$/, ''), via: '', civico: '', comune: '', dove };
  const nome = p.slice(0, i).join(' ').replace(/[\s,]+$/, ''), resto = p.slice(i).join(' ').replace(/\bnumero\s+(?=\d)/i, '').replace(/(\d)\s+(?:barra|slash)\s+(?=[a-z\d]\b)/i, '$1/').replace(/(\d)\s+ad?\s+(?=\p{L}{2})/iu, '$1 '); // "12 a Agropoli" non è 12A
  const t = trovaIndirizzo(resto, zone);
  if (t.via) return { nome, via: t.via, civico: t.civico, comune: t.comune, dove };
  const m = resto.match(/^(.*?\D)[\s,]+(\d{1,4}(?:\s*\/?\s*[a-z])?)$/i); // via non in mappa: resta com'è stata detta
  return { nome, via: (m ? m[1] : resto).replace(/[\s,]+$/, ''), civico: m ? m[2] : '', comune: '', dove };
}
