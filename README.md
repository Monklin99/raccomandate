# Raccomandate

Per un postino. Due sezioni:
- **Posti diversi:** destinatari trovati in un posto diverso dall'indirizzo scritto sulla busta (nome, indirizzo scritto, dove, GPS).
- **Buste:** fotografa le buste e controlla gli indirizzi.
- **Crea percorso:** mappa con le tappe numerate, partenza a scelta, ordine più corto o spostato a mano, apertura in Google Maps a gruppi di 10. Registra esito, ora e GPS. Se una busta ha un posto diverso registrato, il percorso porta lì.

Il pulsante in alto a destra apre le impostazioni: vie del comune, conteggi e ricerca, copia di sicurezza.

**Avvio sul computer:** da questa cartella `py -m http.server 8123 --bind 127.0.0.1`, poi http://localhost:8123
**Test:** `node --test`
**Online:** https://monklin99.github.io/raccomandate/ (GitHub Pages, ramo `main`). Sul telefono si apre con Chrome e si installa da lì.

- Dalla foto legge codice, nome e cognome, via e civico. Stesso codice = una sola raccomandata: i dati si uniscono; se gli indirizzi sono diversi chiede. Nome e indirizzo restano salvati finché non si cancellano.
- Dettatura: microfono accanto ai campi e "Detta tutto" (nome, via, civico, "trovato in…"). Usa il riconoscimento vocale di Chrome: la voce può essere inviata a Google e serve internet.
- Dati solo sul telefono (IndexedDB). La foto si cancella appena l'indirizzo è confermato.
- Escono dal telefono: il nome del comune (OpenStreetMap) e, premendo "Naviga", le coordinate della tappa (Google Maps).
- Lettura: Tesseract.js 7.0.0 da jsDelivr, poi in copia locale. Il messaggio `ita.special-words` in console è innocuo.
- Percorso: distanze in linea d'aria, senza sensi unici.

**Grafica:** blu #1e40af e #2563eb, fondo #eff6ff, testo #0f172a, avvisi #9a3412 su #ffedd5; carattere di sistema; pulsanti alti almeno 50 px.

## Vie della provincia di Salerno
Impostazioni → **Carica tutta la provincia di Salerno** (una volta sola, con internet). Dati: ANNCSU (Agenzia delle Entrate e Istat) e © OpenStreetMap.

Per aggiornarli: scarica da anncsu.gov.it (Open data) l'indirizzario della Campania, scarica la provincia da Overpass, poi `node strumenti/provincia.mjs <INDIR.csv> <osm.json> 065 dati/salerno.json`.

## Cancellare le raccomandate
Impostazioni → **Cancella raccomandate**: da consegnare, già lavorate, lavorate da più di 12 mesi, oppure tutte. Posti diversi e vie restano.
