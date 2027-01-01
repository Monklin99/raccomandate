import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from './logica.js';
import { altriNomi, conNomi, dallArchivio, unisciLetture, compatta, civici, comuneIn, frazioniDa, trovaIndirizzo, costruisciZona, posizione, ordina, lunghezza, avvisi, chiave, postiPer, chiaveCodice, trovaDoppione, fondi, daVoce, sposta, inserisci, gruppi, linkMaps, perPaese, blocchi, ordinaPaesi, inserisciPaese, luogo, fermate, salta, orari } from './logica.js';

const VIE = ['Via Roma', 'Piazza Roma', 'Via Giuseppe Garibaldi', 'Viale della Libertà', 'Via XX Settembre', 'Via 4 Novembre', 'Via Giuseppe Mazzini'];
const Z = (vie, frazioni = []) => ({ vie: Object.fromEntries(vie.map((v) => [v, { c: [1, 1], n: {} }])), frazioni });
const ZONE = { Vinci: Z(VIE) };
const t = (s) => { const { nome, codice, comune, vecchia, ...r } = trovaIndirizzo(s, ZONE); return r; };
const nome = (s) => trovaIndirizzo(s, ZONE).nome;

test('legge indirizzi puliti, abbreviati e con errori di lettura', () => {
  assert.deepEqual(t('ROSSI MARIO\nVIA ROMA 12\n50059 VINCI FI'), { via: 'Via Roma', civico: '12', sicuro: true });
  assert.deepEqual(t('Via G. Garibaldi, 7/B\n50059 Vinci'), { via: 'Via Giuseppe Garibaldi', civico: '7B', sicuro: true });
  assert.deepEqual(t('V.LE DELLA LIBERTA\' 3\n50059 VINCI'), { via: 'Viale della Libertà', civico: '3', sicuro: true });
  assert.equal(t('VIA GARlBALDl 7\n50059 VINCI').via, 'Via Giuseppe Garibaldi');
  assert.deepEqual(t('VIA 4 NOVEMBRE 9\n50059 VINCI'), { via: 'Via 4 Novembre', civico: '9', sicuro: true });
  assert.equal(t('VIA XX SETTEMBRE 21\n50059 VINCI').civico, '21');
});
test('nel dubbio chiede controllo', () => {
  assert.equal(t('VIA ROMA\n50059 VINCI').sicuro, false);
  assert.equal(t('xx yy zz').via, '');
  assert.equal(t('VIA ROMA 1\n00100 ALTROVE\nVIA GIUSEPPE MAZZINI 5\n50059 VINCI').via, 'Via Giuseppe Mazzini');
});
test('posizione: civico, vicino, via, GPS già visto', () => {
  const z = costruisciZona([
    { lat: 1, lon: 1, tags: { 'addr:street': 'via roma', 'addr:housenumber': '12' } },
    { center: { lat: 2, lon: 2 }, tags: { highway: 'residential', name: 'Via Roma' } }]);
  assert.deepEqual(Object.keys(z), ['Via Roma']);
  assert.equal(posizione('Via Roma', '12', { Vinci: { vie: z } }).precisione, 'civico');
  assert.equal(posizione('Via Roma', '14', { Vinci: { vie: z } }).precisione, 'vicino');
  assert.equal(posizione('Via Roma', '13', { Vinci: { vie: z } }).precisione, 'via');
  assert.equal(posizione('Via Boh', '1', { Vinci: { vie: z } }).precisione, 'nessuna');
  assert.equal(posizione('Via Roma', '13', { Vinci: { vie: z } }, [{ via: 'VIA ROMA', civico: '13', gps: { lat: 5, lon: 5, acc: 10 } }]).lat, 5);
});
test('percorso di 100 tappe: tutte presenti, più corto e veloce', () => {
  let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const tappe = Array.from({ length: 100 }, (_, id) => ({ id, lat: 43.7 + r() / 50, lon: 10.9 + r() / 50 }));
  tappe.push({ id: 100, lat: null });
  const p = { lat: 43.7, lon: 10.9 }, inizio = Date.now(), g = ordina(tappe, p);
  assert.ok(Date.now() - inizio < 1500);
  assert.equal(new Set(g.map((x) => x.id)).size, 101);
  assert.equal(g.at(-1).id, 100);
  assert.ok(lunghezza(g.slice(0, 100), p) < lunghezza(tappe.slice(0, 100), p) / 3);
});
test('avvisa solo per i non trovati allo stesso indirizzo', () => {
  const st = [{ id: 1, via: 'Via Roma', civico: '12', esito: 'trasferito' }, { id: 2, via: 'Via Roma', civico: '12', esito: 'assente' }, { id: 3, via: 'Via Roma', civico: '1', esito: 'errato' }];
  assert.deepEqual(avvisi({ id: 9, via: 'VIA ROMA', civico: '12' }, st).map((x) => x.id), [1]);
  assert.equal(chiave('V.le Roma', '3/a'), 'VIALE ROMA|3A');
});
test('portiere, deceduto e indirizzo incompleto', () => {
  const qui = { via: 'Via Roma', civico: '12', comune: 'A', nome: 'Rossi Mario' }, io = { ...qui, id: 9 };
  const con = (esito) => [{ ...qui, id: 1, esito, quando: 1, gps: { lat: 40, lon: 15, acc: 5 } }];
  assert.deepEqual(['portiere', 'deceduto', 'incompleto'].map((e) => avvisi(io, con(e)).length), [0, 1, 1]);
  assert.equal(orari(io, con('portiere')).volte.length, 0); // c'era il portiere, non la persona
  assert.equal(posizione('Via Roma', '12', {}, con('portiere'), 'A').lat, 40);
  assert.notEqual(posizione('Via Roma', '12', {}, con('incompleto'), 'A')?.lat, 40);
});
test('posti diversi: per nome, per tutti, o solo suggerito', () => {
  const p = [{ id: 'a', via: 'Via Roma', civico: '12', nome: 'Bianchi' }, { id: 'b', via: 'Via Roma', civico: '3', nome: '' }];
  assert.equal(postiPer({ via: 'VIA ROMA', civico: '12' }, p, 'BIANCHl LUCA\nVIA ROMA 12').certo.id, 'a');
  const altro = postiPer({ via: 'Via Roma', civico: '12' }, p, 'VERDI ANNA');
  assert.equal(altro.certo, undefined); assert.equal(altro.possibili.length, 1);
  assert.equal(postiPer({ via: 'Via Roma', civico: '12', nome: 'Verdi Anna' }, p).possibili.length, 0);
  assert.equal(postiPer({ via: 'Via Roma', civico: '3' }, p, 'chiunque').certo.id, 'b');
  assert.equal(postiPer({ via: 'Via Roma', civico: '4' }, p).possibili.length, 0);
  assert.equal(postiPer({ via: '', civico: '' }, [{ id: 'c', via: '', civico: '', nome: '' }]).possibili.length, 0);
});
test('una consegna fatta altrove non sposta la posizione dell\'indirizzo', () => {
  assert.equal(posizione('Via Roma', '1', {}, [{ via: 'Via Roma', civico: '1', posto: 'a', gps: { lat: 5, lon: 5, acc: 5 } }]).precisione, 'nessuna');
});
test('legge nome e cognome sopra la via', () => {
  assert.equal(nome('ROSSI MARIO\nVIA ROMA 12\n50059 VINCI'), 'Rossi Mario');
  assert.equal(nome("Gent.ma Sig.ra Anna D'Angelo\nVia Roma 12\n50059 Vinci"), "Anna D'Angelo");
  assert.equal(nome('Raccomandata A/R\nEgr. Dott. Luca De Santis\nc/o Studio Verdi\nVia Roma 12\n50059 Vinci'), 'Luca De Santis');
  assert.equal(nome('Spett.le Officina Meccanica Alfa\nVia Roma 12\n50059 Vinci'), 'Officina Meccanica Alfa');
  assert.equal(nome('RACCOMANDATA 123456\nVIA ROMA 12\n50059 VINCI'), '');
  assert.equal(nome('Studio Beta\nVIA GIUSEPPE MAZZINI 1\n00100 ALTROVE\nNERI PAOLA\nVIA ROMA 12\n50059 VINCI'), 'Neri Paola');
});
test('avvisi: un altro destinatario allo stesso indirizzo non fa scattare', () => {
  const st = [{ id: 1, via: 'Via Roma', civico: '12', nome: 'Rossi Mario', esito: 'trasferito' }];
  const n = (x) => avvisi({ id: 9, via: 'Via Roma', civico: '12', nome: x }, st).length;
  assert.deepEqual([n('Mario Rossl'), n('Verdi Anna'), n('')], [1, 0, 1]);
});
test('legge il codice sopra il nome', () => {
  const cod = (s) => trovaIndirizzo(s, ZONE).codice;
  assert.equal(cod('15012345678-9\nROSSI MARIO\nVIA ROMA 12\n50059 VINCI'), '150123456789');
  assert.equal(cod('RACC. N. 1501 2345 6789\nROSSI MARIO\nVIA ROMA 12\n50059 VINCI'), '150123456789');
  assert.equal(cod('RR 123456789 IT\nROSSI MARIO\nVIA ROMA 12\n50059 VINCI'), 'RR123456789IT');
  assert.equal(cod('Data 29/12/2026\nROSSI MARIO\nVIA ROMA 12\n50059 VINCI'), '');
  assert.equal(cod('ROSSI MARIO\nVIA ROMA 12\n50059 VINCI\nTEL 0571 123456'), '');
  assert.equal(chiaveCodice('15O1-23l4'), '15012314');
});
test('stesso codice: una sola raccomandata, senza perdere dati', () => {
  const a = { id: 1, codici: ['150'], stato: 'pronta', via: 'Via Roma', civico: '12', nome: '' };
  const b = { id: 2, codici: ['150'], stato: 'pronta', via: 'VIA ROMA', civico: '12', nome: 'Rossi Mario' };
  assert.equal(trovaDoppione(b, [a, b]).conflitto, false);
  assert.equal(trovaDoppione({ ...b, civico: '3' }, [a]).conflitto, true);
  assert.equal(trovaDoppione({ ...b, codici: ['151'] }, [a]), null);
  assert.equal(trovaDoppione({ ...b, codici: [] }, [{ ...a, codici: [] }]), null);
  assert.equal(fondi(a, b, 100).nome, 'Rossi Mario');
  const ieri = fondi({ ...a, esito: 'assente', quando: 50 }, b, 100);
  assert.equal(ieri.esito, undefined); assert.equal(ieri.precedenti[0].esito, 'assente');
  assert.equal(fondi({ ...a, esito: 'consegnata', quando: 150 }, b, 100).esito, 'consegnata');
  assert.equal(fondi({ ...a }, { ...b, esito: 'rifiutata', quando: 160 }, 100).esito, 'rifiutata');
});
test('dettatura: divide nome, indirizzo scritto e posto reale', () => {
  const v = (s) => { const { comune, ...r } = daVoce(s, ZONE); return r; };
  assert.deepEqual(v('Rossi Mario via Roma 12 trovato in via Verdi 8'), { nome: 'Rossi Mario', via: 'Via Roma', civico: '12', dove: 'via Verdi 8' });
  assert.deepEqual(v('Bianchi Anna, via Garibaldi numero 7 sta al bar in piazza'), { nome: 'Bianchi Anna', via: 'Via Giuseppe Garibaldi', civico: '7', dove: 'al bar in piazza' });
  assert.deepEqual(v('Costa Luca contrada Pozzo 40'), { nome: 'Costa Luca', via: 'contrada Pozzo', civico: '40', dove: '' });
  assert.deepEqual(v('Neri Paola'), { nome: 'Neri Paola', via: '', civico: '', dove: '' });
});
const TANTI = { Agropoli: Z(['Via Roma', 'Via Pio X']), Centola: Z(['Via Roma', 'Via Orazio'], ['Palinuro', 'San Severino']), 'Castelnuovo Cilento': Z(['Via Roma']) };
test('più comuni: sceglie quello scritto sulla busta, anche dalla frazione', () => {
  const l = (s) => { const r = trovaIndirizzo(s, TANTI); return [r.via, r.civico, r.comune, r.sicuro]; };
  assert.deepEqual(l('ROSSI MARIO\nVIA ROMA 12\n84043 AGROPOLI SA'), ['Via Roma', '12', 'Agropoli', true]);
  assert.deepEqual(l('ROSSI MARIO\nVIA ROMA 12\n84051 PALINURO SA'), ['Via Roma', '12', 'Centola', true]);
  assert.deepEqual(l('ROSSI MARIO\nVIA ROMA 12\n84040 CASTELNUOVO ClLENTO'), ['Via Roma', '12', 'Castelnuovo Cilento', true]);
  assert.deepEqual(l('ROSSI MARIO\nVIA ROMA 12\n00100 ALTROVE'), ['Via Roma', '12', '', false]);
  assert.deepEqual(l('ROSSI MARIO\nVIA ORAZIO 23'), ['Via Orazio', '23', 'Centola', false]);
  assert.equal(daVoce('Rossi Mario via Roma 12 Palinuro trovato al bar', TANTI).comune, 'Centola');
});
test('più comuni: posizione, posti e doppioni non si confondono', () => {
  assert.equal(posizione('Via Roma', '1', TANTI).precisione, 'nessuna');
  assert.equal(posizione('Via Roma', '1', TANTI, [], 'Centola').precisione, 'via');
  assert.equal(posizione('Via Orazio', '1', TANTI).precisione, 'via');
  const p = [{ id: 'a', via: 'Via Roma', civico: '1', comune: 'Agropoli', nome: '' }];
  assert.equal(postiPer({ via: 'Via Roma', civico: '1', comune: 'Centola' }, p).possibili.length, 0);
  assert.equal(postiPer({ via: 'Via Roma', civico: '1', comune: 'Agropoli' }, p).possibili.length, 1);
  assert.equal(postiPer({ via: 'Via Roma', civico: '1' }, p).possibili.length, 1);
  assert.equal(comuneIn(['VICINO', 'BAR', 'PALINURO'], TANTI), 'Centola');
  const e = [{ lat: 1, lon: 1, tags: { place: 'hamlet', name: 'Sperlonga' } }];
  assert.deepEqual(frazioniDa(e), ['Sperlonga']); assert.ok(costruisciZona(e)['Località Sperlonga']);
});
test('veloce anche con 20 comuni grandi', () => {
  const g = Object.fromEntries(Array.from({ length: 20 }, (_, c) => ['Comune' + c, Z(Array.from({ length: 500 }, (_, i) => `Via Nome${c} Cognome${i}x`))]));
  const a = Date.now(); trovaIndirizzo('15012345678\nROSSI MARIO\nVIA NOME3 COGNOME44X 12\n84040 COMUNE3', g); assert.ok(Date.now() - a < 400);
});
test('comune e frazioni omonime, nomi vecchi, civici compatti', () => {
  const z = { Agropoli: Z(['Via Roma'], ['San Marco']), Castellabate: Z(['Via Roma'], ['San Marco']), Salerno: Z(['Via Roma']) };
  assert.equal(comuneIn(['SAN', 'MARCO', 'DI', 'CASTELLABATE'], z), 'Castellabate');
  assert.equal(comuneIn(['SAN', 'MARCO'], z), '');
  assert.equal(comuneIn(['84043', 'AGROPOLI', 'SALERNO'], z), 'Agropoli');
  const v = compatta({ c: [40.35, 14.98], n: { 12: [40.3512, 14.9833] } });
  assert.ok(Math.abs(civici(v)[12][0] - 40.3512) < 1e-6);
  const zz = { Agropoli: { vie: { 'Via Nuova Italia': v, 'Via Littorio': { ora: 'Via Nuova Italia' } } } };
  const r = trovaIndirizzo('ROSSI MARIO\nVIA LITTORIO 12\n84043 AGROPOLI', zz);
  assert.deepEqual([r.via, r.vecchia, r.sicuro], ['Via Nuova Italia', 'Via Littorio', true]);
  assert.equal(posizione('Via Littorio', '12', zz, [], 'Agropoli').precisione, 'civico');
  assert.equal(trovaIndirizzo('ROSSI MARIO\nPIAZZA ROMA 12\n84043 AGROPOLI', z).sicuro, false);
});
test('le parole comuni non diventano frazioni', () => {
  const z = { Roccadaspide: Z(['Via Roma'], ['Fonte']), Centola: Z(['Via Roma'], ['Palinuro']) };
  assert.equal(comuneIn(['DI', 'FRONTE', 'AL', '24'], z), '');
  assert.equal(comuneIn(['PALINUR0'], z), 'Centola');
});
test('il nome del destinatario non viene preso per una via', () => {
  const r = trovaIndirizzo('FOGGIA MARIO\nVIA IANDOLO 22\n84100 SALERNO', { Salerno: Z(['Via E. A. Mario', 'Via Eliseo Iandolo']) });
  assert.deepEqual([r.nome, r.via, r.civico], ['Foggia Mario', 'Via Eliseo Iandolo', '22']);
});
test('lettere e cifre confuse, vichi, due letture', () => {
  const z = { Salerno: Z(['Via San Pietro', 'Vico Primo di Via San Pietro', 'Via Roma']) };
  const l = (s) => { const r = trovaIndirizzo(s + '\n84100 SALERNO', z); return [r.nome, r.via, r.civico]; };
  assert.deepEqual(l('R0SSI MAR1A\nVIA ROMA 1O'), ['Rossi Maria', 'Via Roma', '10']);
  assert.deepEqual(l('ROSSI MARIO\nVIA ROMA N. I'), ['Rossi Mario', 'Via Roma', '1']);
  assert.deepEqual(l('Ig Lo Schiavo Anna\nVIA ROMA 3'), ['Lo Schiavo Anna', 'Via Roma', '3']);
  assert.deepEqual(l('De Luca Rosa Maria\nVIA ROMA 3'), ['De Luca Rosa Maria', 'Via Roma', '3']);
  assert.deepEqual(l('ROSSI MARIO\nVIA ROMA 12B'), ['Rossi Mario', 'Via Roma', '12B']);
  assert.deepEqual(l('ROSSI MARIO\nVICO PRIMO DI VIA SAN PIETRO 12'), ['Rossi Mario', 'Vico Primo di Via San Pietro', '12']);
  assert.deepEqual(l('ROSSI MARIO\nVIA SAN PIETRO 12'), ['Rossi Mario', 'Via San Pietro', '12']);
  const a = { nome: 'Rossi Mar', via: 'Via Roma', civico: '50', comune: 'Salerno', codice: '', sicuro: true };
  const u = unisciLetture(a, { ...a, nome: 'Rossi Maria', civico: '58' });
  assert.deepEqual([u.nome, u.sicuro], ['Rossi Maria', false]);
  assert.equal(unisciLetture({ nome: '', via: '', codice: '9' }, a).via, 'Via Roma');
  assert.equal(unisciLetture(a, { ...a, civico: '58', sicuro: false }).sicuro, true);
});
test('buste vere: codice di 5 cifre, SNC, scala', () => {
  const z = { Agropoli: Z(['Via Lungo Fiume', 'Via Dante Alighieri', 'Contrada La Collina']) };
  const l = (s) => { const r = trovaIndirizzo(s + '\n84043 AGROPOLI SA', z); return [r.codice, r.nome, r.via, r.civico, r.sicuro]; };
  assert.deepEqual(l('11102 0123456789012345\nROSSI LUCA\nVIA LUNGO FIUME SNC'), ['11102', 'Rossi Luca', 'Via Lungo Fiume', 'SNC', true]);
  assert.deepEqual(l('11104\nROSSI BRUNO\nVIA DANTE ALIGHIERI 123 SC A'), ['11104', 'Rossi Bruno', 'Via Dante Alighieri', '123', true]);
  assert.deepEqual(l('www.esempio.it\n11108\nROSSI ANGELA\nCONTRADA LA COLLINA 3 B'), ['11108', 'Rossi Angela', 'Contrada La Collina', '3B', true]);
  assert.equal(l('/ERDI GABRIELE\nCONTRADA LA COLLINA 3 B')[1], 'Verdi Gabriele');
  for (const x of ['S$ 3. ', '- 2 ', '2 ', '33. ']) assert.equal(l(x + 'DE ROSSI LORENZO\nCONTRADA LA COLLINA 3 B')[1], 'De Rossi Lorenzo');
  assert.equal(l('D AMATO ROSA\nCONTRADA LA COLLINA 3 B')[1], 'Amato Rosa');
  assert.equal(l('5/9. BIANCHI A NTONIETTA\nCONTRADA LA COLLINA 3 B')[1], 'Bianchi Antonietta');
  assert.equal(posizione('Via Lungo Fiume', 'SNC', z, [], 'Agropoli').precisione, 'via');
  const x = { id: 'a', codici: ['11119'], nome: 'Verdi Antonio', stato: 'pronta', via: 'Via Roma', civico: '1' };
  assert.equal(trovaDoppione({ ...x, id: 'b', nome: 'Verdi Gabriele' }, [x]).conflitto, true);
  assert.equal(trovaDoppione({ ...x, id: 'b' }, [x]).conflitto, false);
});
test('altro nome della via: vince su una via che gli somiglia', () => {
  const z = { Agropoli: Z(['Corso Armando Diaz', 'Via Generale Armando Diaz']) };
  z.Agropoli.vie['Via Armando Diaz'] = { ora: 'Corso Armando Diaz' };
  const r = trovaIndirizzo('ROSSI LUCA\nVIA ARMANDO DIAZ 8\n84043 AGROPOLI SA', z);
  assert.deepEqual([r.via, r.sicuro], ['Corso Armando Diaz', true]);
});
test('percorso: spostare, inserire, gruppi per Google Maps', () => {
  assert.deepEqual(sposta(['a', 'b', 'c', 'd'], 0, 2), ['b', 'c', 'a', 'd']);
  assert.deepEqual(sposta(['a', 'b', 'c'], 2, -5), ['c', 'a', 'b']);
  assert.deepEqual(sposta(['a', 'b', 'c'], 0, 99), ['b', 'c', 'a']);
  const p = (n, lat = 40 + n / 100) => ({ id: n, lat, lon: 15 });
  assert.deepEqual(inserisci([p(1), p(3), p(4)], p(2), p(0)).map((t) => t.id), [1, 2, 3, 4]);
  assert.deepEqual(inserisci([p(1), p(2)], { id: 9, lat: null }, p(0)).map((t) => t.id), [1, 2, 9]);
  const cento = Array.from({ length: 100 }, (_, i) => p(i));
  const g = gruppi(cento);
  assert.deepEqual([g.length, g[0].da, g[0].a, g[9].da, g[9].a], [10, 1, 10, 91, 100]);
  assert.equal(new Set(g.flatMap((x) => x.punti)).size, 100);
  // stesso palazzo: una fermata; senza posizione: saltata
  assert.deepEqual(gruppi([p(1), p(1), { lat: null }, p(2), p(3)], 2).map((x) => [x.da, x.a, x.punti.length]), [[1, 4, 2], [5, 5, 1]]);
  const u = new URL(linkMaps(g[0].punti, { lat: 40, lon: 15 }));
  assert.equal(u.searchParams.get('waypoints').split('|').length, 9);
  assert.equal(u.searchParams.get('destination'), '40.090000,15.000000');
  assert.equal(new URL(linkMaps(['1,2'])).searchParams.has('origin'), false);
  assert.ok(u.href.length < 2048);
});
test('percorso paese per paese', () => {
  const p = (id, comune, lat) => ({ id, comune, lat, lon: 15 }), paese = (t) => t.comune, ids = (l) => l.map((t) => t.id).join('');
  // b (Capaccio) sta in mezzo a due buste di Agropoli: il giro più corto andrebbe avanti e indietro.
  const a = p('a', 'Agropoli', 40.01), b = p('b', 'Capaccio', 40.02), c = p('c', 'Agropoli', 40.03), d = p('d', 'Capaccio', 40.04), z = p('z', 'Trentinara', null);
  const giro = ordinaPaesi([z, d, c, b, a], { lat: 40, lon: 15 }, paese);
  assert.deepEqual(blocchi(giro, paese).map((x) => [x.nome, x.da, x.tappe.length]), [['Agropoli', 0, 2], ['Capaccio', 2, 2], ['Trentinara', 4, 1]]);
  assert.equal(ids(giro).slice(0, 2), 'ac');
  assert.equal(ordinaPaesi([z, d, c, b, a], null, paese).length, 5);
  assert.deepEqual(ordinaPaesi([], null, paese), []);
  assert.equal(ids(inserisciPaese([a, c, b, d], p('x', 'Agropoli', 40.02), null, paese)), 'axcbd');
  assert.equal(ids(inserisciPaese([a, c, b], p('x', 'Vallo', 40.0), null, paese)), 'acbx');
  assert.deepEqual(blocchi([a, b, c], paese).map((x) => x.nome), ['Agropoli', 'Capaccio', 'Agropoli']);
  assert.deepEqual(perPaese([a, b, c], paese).map((x) => [x.nome, ids(x.tappe)]), [['Agropoli', 'ac'], ['Capaccio', 'b']]);
});

test('stesso palazzo, una fermata', () => {
  const b = (id, via, civico, altro) => ({ id, via, civico, comune: 'Agropoli', lat: 40, lon: 15, ...altro });
  const l = [b('a', 'Via Roma', '12', { lat: null, lon: null }), b('x', 'Via Roma', '14'), b('b', 'V. Roma', '12'), b('c', 'VIA ROMA', ' 12 ')];
  const f = fermate(l);
  assert.deepEqual(f.map((x) => x.tappe.map((t) => t.id).join('')), ['abc', 'x']);
  assert.equal(f[0].lat, 40); // la posizione viene dalla prima busta che ce l'ha
  assert.equal(gruppi(f).at(-1).a, 2);
  const diverse = (p, q) => assert.notEqual(luogo(p), luogo(q));
  diverse(b('a', 'Via Roma', '12'), b('b', 'Via Roma', '12', { comune: 'Capaccio' }));
  diverse(b('a', 'Via Roma', '12'), b('b', 'Via Roma', '12/A'));
  diverse(b('a', 'Contrada Moio', ''), b('b', 'Contrada Moio', '')); // senza numero: case diverse
  diverse(b('a', 'Contrada Moio', 'snc'), b('b', 'Contrada Moio', 'SNC'));
  diverse(b('a', 'Via Roma', '12'), b('b', 'Via Roma', '12', { posto: 'p1' })); // una va portata altrove
  assert.equal(luogo(b('a', 'Via Roma', '12', { posto: 'p1' })), luogo(b('b', 'Via Verdi', '3', { posto: 'p1' })));
});

test('salta: prima in fondo al paese, poi al paese dopo', () => {
  const f = (id, comune) => ({ id, via: 'Via ' + id, civico: '1', comune }), paese = (t) => t.comune, ids = (r) => r.giro.map((t) => t.id).join('');
  let r = salta([f('a', 'A'), f('b', 'A'), f('c', 'B')], [], paese);
  assert.deepEqual([ids(r), r.finito], ['bac', false]);
  r = salta(r.giro, r.saltate, paese);
  assert.deepEqual([ids(r), r.finito, r.saltate], ['cba', true, []]);
  r = salta([f('a', 'A')], [], paese); // l'ultima rimasta non sparisce
  assert.deepEqual([ids(r), r.finito], ['a', true]);
});

test('orari: solo consegne alla stessa persona, fascia da 3 in su', () => {
  const alle = (h, altro) => ({ id: `o${h}${Math.random()}`, via: 'Via Roma', civico: '1', comune: 'A', nome: 'Rossi Mario', esito: 'consegnata', quando: new Date(2026, 10, 1 + h % 5, h, 20).getTime(), ...altro });
  const io = alle(9, { id: 'io' }), due = [alle(12), alle(13)];
  assert.deepEqual([orari(io, due).volte.length, orari(io, due).solito], [2, null]);
  assert.deepEqual(orari(io, [...due, alle(9)]).solito, { da: 12, a: 14, n: 2 });
  assert.equal(orari(io, [alle(8), alle(11), alle(17)]).solito, null); // sparsi: non si inventa una fascia
  assert.equal(orari(io, [alle(12), alle(12), alle(12)]).volte.length, 1); // tre buste, una visita
  assert.equal(orari(io, [alle(8, { esito: 'assente' }), alle(8, { nome: 'Bianchi Anna' }), alle(8, { civico: '2' }), alle(8, { posto: 'p' }), io]).volte.length, 0);
});

test('stessa persona senza civico: i dati arrivano dall\'archivio', () => {
  const b = (id, nome, civico, altro) => ({ id, nome, via: 'Via Roma', civico, comune: 'Agropoli', ...altro }), io = b('io', 'Rossi Mario', '');
  const gps = { lat: 40, lon: 15, acc: 5 };
  assert.deepEqual(dallArchivio(io, [b('a', 'MARIO ROSSI', '12')]), { civico: '12', comune: 'Agropoli' });
  assert.equal(dallArchivio({ ...io, civico: 'SNC' }, [b('a', 'Rossi Mario', '12')]).civico, '12');
  assert.equal(dallArchivio({ ...io, comune: '' }, [b('a', 'Rossi Mario', '12')]).comune, 'Agropoli');
  assert.equal(dallArchivio(io, [b('a', 'Rossi Mario', '12'), b('b', 'Rossi Mario', '12', { comune: '' })]).civico, '12');
  assert.deepEqual(dallArchivio(io, [b('a', 'Rossi Mario', '12'), b('b', 'Rossi Mario', '30')]), { piu: ['12', '30'] }); // non si indovina
  assert.deepEqual(dallArchivio(io, [b('a', 'Rossi Mario', '', { gps })]), { gps: { lat: 40, lon: 15 } });
  for (const x of [b('a', 'Rossi Maria', '12'), b('a', 'Rossi', '12'), b('a', 'Rossi Mario', '12', { comune: 'Capaccio' }), b('a', 'Rossi Mario', '12', { via: 'Via Verdi' }), b('a', 'Rossi Mario', '12', { esito: 'errato' }), b('io', 'Rossi Mario', '12')]) assert.deepEqual(dallArchivio(io, [x]), {});
  assert.deepEqual(dallArchivio({ ...io, civico: '3' }, [b('a', 'Rossi Mario', '12')]), {}); // il civico scritto non si tocca
  assert.deepEqual(dallArchivio({ ...io, nome: '' }, [b('a', '', '12')]), {});
});
test('altri nomi della strada: dalla mappa e aggiunti a mano', () => {
  const z = { Vinci: { vie: { 'Corso Roma': { c: [1, 1], n: {} }, 'Via Vecchia Roma': { ora: 'Corso Roma' }, 'Corso Nuovo Roma': { ora: 'Corso Roma' }, 'Via Verdi': { c: [2, 2], n: {} }, 'Via Bianchi': { c: [3, 3], n: {} } }, frazioni: [] } };
  const n = [{ via: 'Via Verdi', comune: 'Vinci', nome: 'Via dei Mulini' }, { via: 'Via Bianchi', comune: 'Vinci', nome: 'Via Verdi' }];
  assert.deepEqual(altriNomi({ via: 'corso roma', comune: 'VINCI' }, z), ['Via Vecchia Roma']);
  assert.deepEqual(altriNomi({ via: 'Via Vecchia Roma', comune: 'Vinci' }, z), ['Corso Roma', 'Corso Nuovo Roma']);
  assert.deepEqual(altriNomi({ via: 'Via Verdi', comune: 'Vinci' }, z, n.slice(0, 1)), ['Via dei Mulini']);
  assert.deepEqual(altriNomi({ via: 'Via Verdi', comune: 'Altrove' }, z, n), []);
  assert.deepEqual(altriNomi({ via: '', comune: 'Vinci' }, z, n), []);
  conNomi(z, n); conNomi(z, n);
  assert.equal(trovaIndirizzo('VIA DEI MULINI 4\n50059 VINCI', z).via, 'Via Verdi');
  assert.equal(z.Vinci.vie['Via Verdi'].ora, undefined); // nome già di una via vera: non la copre
  conNomi(z, []);
  assert.equal(z.Vinci.vie['Via dei Mulini'], undefined);
  assert.equal(Object.keys(z.Vinci.vie).length, 5);
});

test('copia di sicurezza: non cancella esiti più recenti e regge un file rovinato', () => {
  const base = { id: 'a', via: 'Via Roma', civico: '1', stato: 'pronta', creato: 1 };
  assert.equal(L.bustaDaCopia(base, { ...base, esito: 'consegnata', quando: 5 }), null);
  assert.equal(L.bustaDaCopia({ ...base, esito: 'assente', quando: 3 }, { ...base, precedenti: [{ esito: 'assente', quando: 5 }] }), null);
  assert.equal(L.bustaDaCopia(base, { ...base, stato: 'lettura' }), null, 'in lettura ha ancora la foto');
  assert.equal(L.bustaDaCopia({ ...base, esito: 'consegnata', quando: 9 }, base).esito, 'consegnata');
  for (const x of [null, {}, 7, { ...base, id: 3 }, { ...base, esito: 'boh', quando: 1 }, { ...base, esito: 'toString', quando: 1 }, { ...base, esito: 'assente' }]) assert.equal(L.bustaDaCopia(x), null);
  const t = L.bustaDaCopia({ id: 'b', stato: 'pronta', lat: 'x', gps: { lat: 1 }, codici: 'no', precedenti: [{ esito: 'boh' }] });
  assert.deepEqual([t.via, t.stato, t.lat, t.gps, t.codici, t.precedenti], ['', 'controllare', null, undefined, [], []]);
  assert.equal(L.luogo(t), 'b');
  assert.equal(L.postoDaCopia({ id: 'p' }).dove, '');
  assert.equal(L.postoDaCopia({}), null);
});
test('un anno di lavoro in archivio: elenco ancora veloce', () => {
  const b = (i) => ({ id: String(i), nome: 'Rossi Mario', via: `Via Prova ${i % 300}`, civico: String(i % 60), comune: 'Agropoli' });
  const st = Array.from({ length: 25000 }, (_, i) => ({ ...b(i), esito: 'sconosciuto', quando: i })), t = performance.now();
  for (let i = 0; i < 100; i++) assert.ok(L.avvisi({ ...b(i), id: 'x' }, st).length > 0);
  assert.ok(performance.now() - t < 1500);
});

test('lavorate per città e via: stessa via scritta in due modi, civici in ordine, città mancante', () => {
  const t = (id, comune, via, civico, quando = 1) => ({ id, comune, via, civico, quando });
  const g = L.perCittaVia([t('a', 'Bellizzi', 'Via Roma', '20'), t('b', 'Agropoli', 'Via Roma', '20'), t('c', 'Agropoli', 'V. Roma', '3/5'), t('d', 'AGROPOLI', 'Corso Italia', '1'), t('e', '', undefined, undefined), t('f', 'Agropoli', 'Via Roma', '20', 2)]);
  assert.deepEqual(g.map(([c, v]) => [c, v.map(([n, x]) => [n, x.map((y) => y.id).join('')])]),
    [['Agropoli', [['Corso Italia', 'd'], ['Via Roma', 'cfb']]], ['Bellizzi', [['Via Roma', 'a']]], ['Città non letta', [['Via non letta', 'e']]]]);
});

test('busta rovinata in memoria: si ripara, quella buona resta uguale', () => {
  const buona = { id: 'a', stato: 'pronta', creato: 5, codice: '1', nome: 'Anna', via: 'Via Roma', civico: '1', comune: 'Agropoli', nota: '', lat: 1, lon: 2, esito: 'assente', quando: 9, gps: { lat: 1, lon: 2, acc: 3 }, codici: ['1'], per: '2026-12-31', ordine: 4 };
  assert.deepEqual(L.ripara(buona), buona);
  assert.equal(L.ripara(null), null); assert.equal(L.ripara({ via: 'x' }), null);
  const r = L.ripara({ id: 'b', esito: 'boh', quando: 3, via: null, precedenti: 'no', codici: null, stato: 'pronta' });
  assert.deepEqual([r.esito, r.quando, r.via, r.precedenti, r.codici, r.stato, r.nota], [undefined, undefined, '', [], [], 'controllare', '']);
  assert.equal(L.ripara({ id: 'c', esito: 'assente', creato: 7, stato: 'pronta' }).quando, 7);
  assert.equal(L.ripara({ id: 'd', stato: 'lettura' }).stato, 'controllare');
  assert.equal(L.ripara({ id: 'e', stato: 'lettura', foto: { size: 9 } }).stato, 'lettura');
});

test('stesso codice e indirizzi diversi, anche incerti: non si uniscono da sole', () => {
  const a = { id: 'a', stato: 'pronta', codici: ['71003'], nome: 'Rossi Mario', via: 'Via Roma', civico: '4', comune: 'Agropoli' };
  assert.equal(L.trovaDoppione({ ...a, id: 'b', stato: 'controllare', civico: '9' }, [a]).conflitto, true);
  assert.equal(L.trovaDoppione({ ...a, id: 'b', stato: 'controllare' }, [a]).conflitto, false);
  assert.equal(L.trovaDoppione({ ...a, id: 'b', stato: 'controllare', via: '', civico: '' }, [a]).conflitto, false);
});

test('foto di lavoro: codice di 4 cifre, numero del mazzo, macchie accanto a civico e nome', () => {
  const t = (righe) => trovaIndirizzo(righe + '\nVIA ROMA 12\n50059 VINCI', ZONE);
  assert.equal(t('| i 4082\nROSSI MARIO').codice, '4082');
  assert.equal(t('TASSA E DIRITTI PAGATI PACCO 1 - 67 2957\nROSSI MARIO').codice, '2957');
  assert.equal(t('1 2026\nROSSI MARIO').codice, ''); // una data, non un codice
  assert.equal(t('1501 2345 6789\nROSSI MARIO').codice, '150123456789');
  assert.equal(trovaIndirizzo('ROSSI MARIO\nVIA ROMA 12 “e\n50059 VINCI', ZONE).civico, '12');
  assert.equal(trovaIndirizzo('ROSSI MARIO\nVIA ROMA 12 B\n50059 VINCI', ZONE).civico, '12B');
  assert.equal(t('ROSSI MARIO tema sett n').nome, 'Rossi Mario');
  assert.equal(t('INDIRIZZO ASSENTE').nome, '');
  assert.equal(unisciLetture({ codice: '7030', via: '' }, { codice: '70305', via: '' }).codice, '70305');
});

test('civico: bis, palazzo, piano e scala non confondono il portone', () => {
  const t = (via) => trovaIndirizzo(`ROSSI MARIO\n${via}\n50059 VINCI`, { ...ZONE, Scala: { vie: {}, frazioni: [] } });
  for (const [via, civico] of [['VIA ROMA 12 BIS', '12BIS'], ['VIA ROMA 12/TER', '12TER'], ['VIA ROMA 12BIS', '12BIS'], ['VIA ROMA PALAZZO 3 N. 12', '12'], ['VIA ROMA 12 P. 2', '12'], ['VIA ROMA 12 B', '12B'], ['VIA ROMA 12 SCALA B INT. 4', '12']]) assert.deepEqual([t(via).civico, t(via).comune], [civico, 'Vinci'], via);
  const d = (f) => daVoce(f, ZONE).civico;
  assert.deepEqual([d('Rossi Mario via Roma 12 a Vinci'), d('Rossi Mario via Roma 12 barra A Vinci')], ['12', '12A']);
});

test('comune scritto in minuscolo: stessa posizione', () => {
  const z = { Agropoli: { vie: { 'Via Roma': { c: [40, 15], n: { 3: [41, 16] } } } } };
  assert.equal(posizione('via roma', '3', z, [], 'agropoli').lat, 41);
  assert.deepEqual([L.nomeComune('AGROPOLI', z), L.nomeComune('Altrove', z), L.nomeComune('', z)], ['Agropoli', 'Altrove', '']);
});

test('copia vecchia: non copre quello che è stato cambiato dopo', () => {
  const b = { id: 'a', via: 'Via Roma', civico: '1', stato: 'pronta', creato: 1 };
  assert.equal(L.bustaDaCopia({ ...b, modificata: 5 }, { ...b, civico: '9', modificata: 8 }), null);
  assert.equal(L.bustaDaCopia({ ...b, esito: 'consegnata', quando: 5 }, { ...b, modificata: 8 }), null, 'esito annullato dopo la copia');
  assert.equal(L.bustaDaCopia({ ...b, modificata: 9 }, { ...b, modificata: 8 }).id, 'a');
  assert.ok(L.piuRecente({ modificata: 2 }, {})); assert.ok(!L.piuRecente(undefined, {})); assert.ok(!L.piuRecente({}, {}));
  const r = L.bustaDaCopia({ ...b, per: 'zzz', ordine: 'ciao', modificata: 'x' });
  assert.deepEqual([r.per, r.ordine, r.modificata], [undefined, undefined, undefined]);
});

test('stesso codice su due buste separate: si unisce a quella con lo stesso indirizzo', () => {
  const b = (id, civico) => ({ id, codici: ['71003'], nome: 'Rossi Mario', via: 'Via Roma', civico, comune: 'Agropoli' });
  const r = L.trovaDoppione(b('n', '9'), [b('a', '4'), b('b', '9')]);
  assert.deepEqual([r.vecchia.id, r.conflitto], ['b', false]);
  assert.equal(L.trovaDoppione(b('n', '7'), [b('a', '4'), b('b', '9')]).conflitto, true);
});

test('Mario e Maria nella stessa casa sono due persone', () => {
  const p = { id: 'p', nome: 'Rossi Mario', via: 'Via Roma', civico: '4', comune: 'Agropoli', dove: 'Bar' }, t = (nome) => postiPer({ ...p, id: 't', nome }, [p], nome).certo;
  assert.equal(t('Rossi Maria'), undefined);
  assert.equal(t('Rossi Mario'), p); assert.equal(t('Rossi Marjo'), p); assert.equal(t('Rosso Mario'), p);
});
