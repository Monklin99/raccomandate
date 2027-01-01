# Raccoon's mail

<img src="icona.svg" width="128" alt="Procione postino con una busta in mano">

L'app del postino per le raccomandate: fotografa le buste, legge gli indirizzi, crea il percorso e registra ogni esito. Funziona sul telefono e i dati restano lì.

La Home mostra quante buste restano oggi e apre tutto il resto:
- **Posti diversi:** destinatari trovati in un posto diverso dall'indirizzo scritto sulla busta (nome, indirizzo scritto, dove, GPS).
- **Buste:** fotografa le buste e controlla gli indirizzi. Torcia e avviso di poca luce nella fotocamera. Mentre inquadri l'app legge già e scrive cosa vede: riquadro verde = indirizzo riconosciuto.
- **Borsa Oggi / Domani:** in Buste. Le foto vanno nella borsa aperta; "Modifica la borsa" sposta o toglie più buste insieme. Quella di domani diventa di oggi da sola.
- **Paesi:** elenco e percorso divisi per comune; prima di cambiare paese mostra le buste rimaste lì.
- **Stesso palazzo:** stessa via, civico e comune = una fermata con un numero solo; ogni busta ha il suo esito. Senza civico restano separate.
- **Prossima tappa:** "Inizia il giro" mostra una fermata per volta. Salta la rimanda in fondo al paese; "Annulla esito" toglie l'ultimo.
- **Note sull'indirizzo:** ricompaiono su ogni busta per quel posto; entrano nella copia di sicurezza.
- **Doppio nome:** "Via Roma 4 (Palazzo Verdi)", "Corso Nuovo 3 (anche Via Vecchia)". I nomi vecchi delle strade arrivano dalla mappa; palazzo e altri nomi si scrivono una volta da "Note e nome del palazzo", restano sul telefono ed entrano nella copia di sicurezza. Un altro nome aggiunto a mano viene riconosciuto anche leggendo le buste.
- **Busta senza civico:** se in archivio c'è la stessa persona (nome e cognome uguali, stessa via e comune) il civico arriva da lì, con posizione, posto diverso, note e avvisi. Va confermato in "Controlla i dati incerti". Con più civici in archivio non sceglie.
- **Orari:** ora in cui è stato premuto "Consegnata" per quella persona a quell'indirizzo; da 3 giorni diversi in su la fascia di due ore più frequente. Spariscono se si cancellano le lavorate.
- **Crea percorso:** mappa con le tappe numerate, partenza a scelta, ordine più veloce sulle strade vere o spostato a mano, apertura in Google Maps a gruppi di 10. Registra esito, ora e GPS. Se una busta ha un posto diverso registrato, il percorso porta lì.

- **Archivio lavorate:** tutte le buste con un esito, divise per città e poi per via, con conteggi e ricerca. Toccandone una si correggono dati, nota ed esito: ora e GPS restano quelli della consegna.

Il pulsante in alto a destra apre le impostazioni: vie del comune, copia di sicurezza, cancellazione.

**Avvio sul computer:** da questa cartella `py -m http.server 8123 --bind 127.0.0.1`, poi http://localhost:8123
**Test:** `node --test`
**Aggiornamenti:** l'app si apre subito dalla copia sul telefono e scarica la versione nuova dopo ogni apertura: si vede alla seconda. Sul computer, per vedere una modifica subito: Ctrl+Maiusc+R.
**Online:** https://monklin99.github.io/raccomandate/ (GitHub Pages, ramo `main`). Sul telefono si apre con Chrome e si installa da lì.

- Dalla foto legge codice, nome e cognome, via e civico. Stesso codice = una sola raccomandata: i dati si uniscono; se gli indirizzi sono diversi chiede. Nome e indirizzo restano salvati finché non si cancellano.
- Dettatura: microfono accanto ai campi e "Detta tutto" (nome, via, civico, "trovato in…"). Usa il riconoscimento vocale di Chrome: la voce può essere inviata a Google e serve internet.
- Dati solo sul telefono (IndexedDB). La foto si cancella appena l'indirizzo è confermato.
- Escono dal telefono: il nome del comune (OpenStreetMap) e, premendo "Naviga", le coordinate della tappa (Google Maps).
- Lettura: Tesseract.js 7.0.0 da jsDelivr, poi in copia locale. Il messaggio `ita.special-words` in console è innocuo.
- Percorso: tempi sulle strade vere, sensi unici compresi, calcolati sul telefono anche senza rete. Le velocità sono medie per tipo di strada. Fuori: traffico, ZTL, divieti di svolta. Se le strade mancano, o una tappa è a più di 500 m da una strada, l'app scrive che l'ordine è stimato in linea d'aria.

**Grafica:** giallo #ffb520 con testo scuro #1f2933, fondo #f4f6f8, bordi #667085, verde #166534 e rosso #b91c1c per gli esiti, avvisi #9a3412 su #ffedd5; carattere di sistema; pulsanti alti almeno 50 px. Layout ispirato alle app da postino, senza loghi o icone altrui.

## Vie della provincia di Salerno
Impostazioni → **Carica tutta la provincia di Salerno** (una volta sola, con internet). Dati: ANNCSU (Agenzia delle Entrate e Istat) e © OpenStreetMap.

Per aggiornarli: scarica da anncsu.gov.it (Open data) l'indirizzario della Campania, scarica la provincia da Overpass, poi `node strumenti/provincia.mjs <INDIR.csv> <osm.json> 065 dati/salerno.json`.

**Strade** (`dati/strade-salerno.bin`, circa 1 MB): si scaricano insieme alle vie; chi le vie le ha già le riceve da solo alla prima apertura con internet. Per aggiornarle: su overpass-api.de interroga `area["boundary"="administrative"]["admin_level"="6"]["name"="Salerno"]->.a; way["highway"](area.a); out body qt; >; out skel qt;` in formato json, poi `node strumenti/strade.mjs <strade.json> dati/strade-salerno.bin`.

## Cancellare le raccomandate
Impostazioni → **Cancella raccomandate**: da consegnare, già lavorate, lavorate da più di 12 mesi, oppure tutte. Posti diversi e vie restano.
