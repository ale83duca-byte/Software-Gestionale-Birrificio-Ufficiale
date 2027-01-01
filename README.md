<div align="center">

# 🐼 Brew Panda — ERP & Gestionale per Birrifici Artigianali

**v2.0.7 ERP · Local-First · Offline-Ready · PWA**

[![Italiano](https://img.shields.io/badge/Lingua-Italiano-green)](#)
[![English](https://img.shields.io/badge/Language-English-blue)](./README.en.md)
[![Version](https://img.shields.io/badge/Version-2.0.7-amber)](./package.json)
[![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Offline](https://img.shields.io/badge/Storage-IndexedDB%20Offline-0f766e)](#privacy-e-architettura-local-first)
[![PWA](https://img.shields.io/badge/Deploy-PC%2FUSB%20%26%20Netlify%20PWA-00C7B7?logo=netlify&logoColor=white)](#deploy-su-netlify-personale-tablet-e-smartphone-offline)

*Dal carico delle materie prime fino al DDT, alle accise ADM e alla fatturazione riepilogativa.*  
*Progettato per birrifici artigianali che lavorano sia a marchio proprio sia conto terzi (BeerFirm).*

[English README](./README.en.md) · [Guida Chiavetta USB](./GUIDA_CHIAVETTA_USB.md)

</div>

---

## Indice

- [Panoramica](#-panoramica)
- [Privacy e Architettura Local-First](#-privacy-e-architettura-local-first)
- [Funzionalità Principali](#-funzionalità-principali)
- [Modalità 1 — Utilizzo Offline su PC Windows e Chiavetta USB](#-modalità-1--utilizzo-offline-su-pc-windows-e-chiavetta-usb)
- [Modalità 2 — Deploy su Netlify Personale (Tablet e Smartphone Offline)](#-modalità-2--deploy-su-netlify-personale-tablet-e-smartphone-offline)
- [Come Scambiare i Dati tra PC e Tablet / Smartphone](#-come-scambiare-i-dati-tra-pc-e-tablet--smartphone)
- [Punto di Partenza Pulito (Primo Avvio)](#-punto-di-partenza-pulito-primo-avvio)
- [Stack Tecnologico e Sviluppo](#-stack-tecnologico-e-sviluppo)
- [Struttura del Progetto](#-struttura-del-progetto)
- [Copyright e Licenza](#-copyright-e-licenza)

---

## Panoramica

**Brew Panda** è una web app gestionale (eseguibile anche come applicazione desktop portatile o PWA installabile) pensata per coprire l'intero ciclo operativo quotidiano di un birrificio artigianale:

- **Nessun database cloud obbligatorio:** i dati aziendali restano esclusivamente sul tuo PC, sulla tua chiavetta USB o nella memoria locale del tuo tablet/smartphone.
- **Zero dati precompilati reali:** il repository parte da una base completamente vuota e neutra, pronta per essere configurata con l'anagrafica del proprio birrificio.
- **Doppio utilizzo:** applicazione desktop Windows offline (`launcher.cjs` + script `.bat`) e **Progressive Web App (PWA)** pubblicabile in 5 minuti su un account **Netlify personale** per lavorare in sala cotta o magazzino da iPad, Android e iPhone anche senza connessione Wi-Fi.
- **Interfaccia bilingue:** Italiano / Inglese (selettore integrato nella UI).

---

## Privacy e Architettura Local-First

- Ogni annualità è archiviata localmente nel browser tramite **IndexedDB** (`BrewPandaDB`).
- **Nessuna telemetria, nessun server centrale, nessun invio di dati a terzi.**
- Quando si utilizza la modalità desktop locale (`launcher.cjs`), il server ascolta **solo su `127.0.0.1:3000`** ed esegue backup JSON automatici giornalieri in `data/backups/` (rotazione 30 giorni, copia rapida `brewpanda_latest.json`).
- L'endpoint locale `POST /api/auto-backup` accetta esclusivamente richieste `same-origin` locali (limite 50 MB).
- Il file `.gitignore` blocca automaticamente `data/`, `nodejs/` e tutti i backup `*.json` per evitare pubblicazioni accidentali su GitHub.

> **Nota importante sulla sincronizzazione:** non esiste un database cloud condiviso tra PC e dispositivi mobili. Ogni dispositivo conserva la propria copia locale in IndexedDB; il trasferimento dati tra PC e tablet/smartphone avviene in modo privato tramite esportazione e importazione del file `.json`.

---

## Funzionalità Principali

### Produzione, Sala Cotta e Cantina
- **Foglio Cotta Digitale:** gestione ricette, lotti, parametri di ammostamento/bollitura/fermentazione, gas di cotta e di confezionamento, scarico automatico materie prime e materiali di imballaggio.
- **Gestione Cantina e Fermentazione:** stato dei fermentatori e grafici interattivi dell'andamento fermentazione (`Recharts`).
- **Calendario e Pianificazione:** programmazione cotte future con controllo disponibilità magazzino, scadenze e piani ricorrenti di manutenzione/sanificazione.
- **Doppio Polo Logistico Post-Confezionamento:** distinzione tra *Cella Birrificio* (rifermentazione / sosta tecnica con data prevista di disponibilità) e *Magazzino Centrale* (pronto alla vendita).

### Magazzino, Tracciabilità HACCP e Utenze
- **Magazzino Materie Prime:** carico/scarico ingredienti e materiali (malti, luppoli, lieviti, additivi, sanificanti, bottiglie, fusti, cartoni, tappi, etichette) con tracciamento lotto fornitore e scadenze.
- **Magazzino Birra Confezionata e Inventario:** giacenze separate per polo logistico, gestione cartoni + bottiglie sfuse, controlli mensili e chiusura al 31 dicembre, avvisi scadenza e lotti contestati/bloccati.
- **Tracciabilità HACCP:** ricostruzione del legame tra materie prime, lotti di produzione, confezionamenti e consegne clienti.
- **Parco Fusti Inox:** tracking completo per formato (20L / 24L / 30L) tra fusti pieni in cella, vuoti lavati, vuoti sporchi, fusti presso clienti, cauzioni e rientri.
- **Cisterna Gas e Bombole Tecniche:** monitoraggio livello serbatoio GPL/Metano (litri, m³ equivalenti, manometro e autonomia stimata in cotte) e gestione bombole cantina (CO₂, Azoto, Argon).

### Commerciale, Costi e Fiscale (Italia)
- **Anagrafica Birrificio, Clienti e Birre:** gestione sia della produzione interna sia di clienti **BeerFirm / conto terzi**.
- **Listini Prezzi e Offerte Personalizzate:** listino generale per formato e condizioni dedicate per cliente.
- **Ordini e DDT:** gestione ordini birra confezionata (ordinamento lotti **FEFO** — *First-Expired, First-Out*), ordini/cessioni BeerFirm, numerazione progressiva DDT (vendita, trasferimento, scarto) e stampa **DDT A4**.
- **Preventivi e Analisi Costi:** preventivatore cotta e calcolo costi di produzione per lotto/litro/formato.
- **Accise ADM e Fatturazione Riepilogativa:** calcolo scaglioni accise Italia (TUA D.Lgs. 504/1995 art. 35), prospetti per comunicazione distruzione merce/recupero accisa, fatture riepilogative da DDT e validazione/esportazione tracciato **XML FatturaPA** (con sanitizzazione celle su export Excel).
- **Analisi Trend e Previsione Produzione:** grafici pluriennali produzione/vendite con filtro interno vs BeerFirm e modulo di stima fabbisogno.
- **Reporting:** esportazione in **Excel (`.xlsx`)**, stampa **Report di Chiusura Annuale PDF** e backup completo multi-anno **JSON**.

### Continuità Annuale e Strumenti di Sistema
- **Passaggio Nuovo Anno:** apertura nuova annualità con riporto giacenze e archiviazione storica.
- **Taratura Guidata Moduli:** procedura guidata post-importazione per allineare cisterna gas, parco fusti e bombole CO₂/N₂/Argon anche ad anno già avviato.
- **Programma Base (Reset di Fabbrica):** ripristino pulito e irreversibile dell'archivio locale.
- **Guida Netlify + Generatore QR Code:** schermata integrata per configurare il proprio sito Netlify e generare/scaricare il QR Code da scansionare col tablet.

---

## Modalità 1 — Utilizzo Offline su PC Windows e Chiavetta USB

Brew Panda include un launcher nativo Node.js (`launcher.cjs`, senza dipendenze npm extra) che avvia un server locale su `http://127.0.0.1:3000` e apre l'app in una **finestra desktop dedicata** (Chrome, Edge o Brave) con profilo isolato dentro la cartella del programma.

### Avvio Rapido
1. Scarica il repository (ZIP da GitHub oppure `git clone`) ed estrailo in una cartella del PC o di una chiavetta USB (es. `BrewPanda\`).
2. Fai doppio clic su **`1_AVVIA_BREW_PANDA.bat`**.
   - Se la cartella `app_dist/` o `dist/` corrisponde ai sorgenti (`source-hash.txt`), **si avvia subito offline**.
   - Se mancano `node_modules/` o la build aggiornata, al **primo avvio** installa le dipendenze e compila automaticamente (richiede connessione Internet solo la prima volta; poi funziona offline).
3. *(Opzionale)* Fai doppio clic su **`2_CREA_COLLEGAMENTO_DESKTOP.bat`** per creare l'icona sul Desktop.
4. Per chiudere in sicurezza (soprattutto prima di rimuovere la chiavetta USB), chiudi la finestra dell'app e lancia **`3_ARRESTA_BREW_PANDA.bat`**.

### Requisito Node.js (e modalità USB 100% autonoma)
- È necessario **Node.js** installato sul PC (`https://nodejs.org`, LTS consigliato), **oppure** una copia portatile estratta in `BrewPanda\nodejs\node.exe`.
- Su Windows puoi scaricare automaticamente Node.js portatile eseguendo:
  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts\scarica_node_portatile.ps1
  ```
- Per tutti i dettagli consulta [GUIDA_CHIAVETTA_USB.md](./GUIDA_CHIAVETTA_USB.md).

> **Dove vengono salvati i dati su PC/USB:**  
> `data\profile\` (database locale IndexedDB del profilo browser isolato)  
> `data\backups\` (backup automatici giornalieri JSON, ultimi 30 giorni + `brewpanda_latest.json`)

> **Nota porta 3000:** assicurati che la porta locale `3000` non sia già occupata da un altro servizio prima di avviare `1_AVVIA_BREW_PANDA.bat`.

---

## Modalità 2 — Deploy su Netlify Personale (Tablet e Smartphone Offline)

Puoi pubblicare gratuitamente la tua copia privata dell'applicazione su **Netlify** per usarla come **app installabile (PWA)** su iPad, tablet Android o smartphone, lavorando anche senza Wi-Fi in magazzino o cantina.

### Passo 1 — Crea un repository GitHub **privato**
1. Crea un nuovo repository **Private** sul tuo account GitHub personale.
2. Carica i file del progetto.
   - Il file `.gitignore` esclude già `data/`, `nodejs/` e i file di backup `*.json`.
   - Su GitHub e Netlify va **solo il codice dell'app**, mai i tuoi dati reali.

### Passo 2 — Collega il repository a Netlify
1. Accedi a [netlify.com](https://www.netlify.com/) con il tuo account GitHub.
2. Clicca **Add new site → Import an existing project** e seleziona il tuo repository privato.
3. Le impostazioni sono già configurate in `netlify.toml` e `public/_redirects`:
   - **Build command:** `npm run build`
   - **Publish directory:** `dist`
4. Avvia il deploy. In pochi istanti otterrai un indirizzo tipo `https://tuo-sito.netlify.app` (puoi rinominarlo da *Site configuration → Change site name* o collegare un dominio personale).

### Passo 3 — Genera il QR Code e installa su Tablet / Smartphone
1. Apri Brew Panda e vai nel menu laterale su **App Tablet & Netlify (QR)**.
2. Inserisci il nome del tuo sito Netlify (o dominio personalizzato) per generare il **Codice QR** (scaricabile anche in PNG da stampare in birrificio).
3. Scansiona il QR Code con il tablet o lo smartphone:
   - **Android / Chrome:** menu → *Installa app* (oppure usa il pulsante integrato *Installa*).
   - **iPad / iPhone (Safari):** icona *Condividi* → *Aggiungi alla schermata Home*.
4. Una volta aperta la prima volta con connessione, il **Service Worker (Workbox)** memorizza i file dell'app sul dispositivo: da quel momento Brew Panda si apre e funziona **anche completamente offline**.

---

## Come Scambiare i Dati tra PC e Tablet / Smartphone

Dato che Brew Panda **non utilizza un server cloud centrale**, i dati restano sempre privati sul singolo dispositivo e si trasferiscono in pochi secondi con un file backup `.json`:

1. **Sul dispositivo con i dati aggiornati** (es. PC o Tablet):
   - Clicca **Esporta Tutti i Dati** nel menu laterale.
   - Scarica il file `.json` (su smartphone/tablet puoi condividerlo subito tramite foglio di condivisione nativo via Email, WhatsApp o cloud privato come Drive).
2. **Sull'altro dispositivo**:
   - Apri Brew Panda e clicca **Importa Dati**.
   - Seleziona il file `.json` ricevuto per aggiornare l'archivio locale.

> **Attenzione:** l'importazione sostituisce i dati locali degli anni contenuti nel file. Esporta sempre prima dal dispositivo che contiene le modifiche più recenti.

---

## Punto di Partenza Pulito (Primo Avvio)

Questa versione pubblica è priva di dati reali di birrifici, persone, aziende, partite IVA, codici accisa o lotti.

Al primo avvio segui questo ordine:
1. Vai in **Anagrafica Birrificio, Clienti & Birre** → espandi **Dati Aziendali Birrificio Centrale**.
2. Inserisci Ragione Sociale, nome/linea interna (che distingue le tue birre dai clienti BeerFirm), P.IVA, Codice Fiscale, Codice Accisa ADM, indirizzo, PEC/SDI e scaglione accisa.
3. Aggiungi eventuali clienti / BeerFirm e le rispettive ricette/birre.
4. *(Opzionale)* Usa **Taratura Moduli** per impostare la capacità della cisterna gas, la dotazione di fusti inox e le bombole CO₂/N₂/Argon.
5. Carica le giacenze iniziali di materie prime e birra confezionata.

---

## Stack Tecnologico e Sviluppo

| Livello | Tecnologie |
| :--- | :--- |
| **Frontend** | React 18, TypeScript 5, Vite 5 |
| **UI & Styling** | Tailwind CSS 3 |
| **Storage Offline** | IndexedDB tramite [`idb`](https://github.com/jakearchibald/idb) |
| **PWA & Caching** | `vite-plugin-pwa` (Workbox) |
| **Grafici** | `recharts` |
| **Export & QR** | SheetJS (`xlsx`), `qrcode`, stampa A4 PDF/DDT nativa |
| **Desktop Launcher** | Node.js puro (`launcher.cjs`, zero dipendenze esterne) |

### Comandi npm

```bash
# Installazione dipendenze
npm install

# Avvio server di sviluppo (http://localhost:3000)
npm run dev

# Type-check TypeScript + ESLint
npm run lint

# Test unitari sui motori di calcolo critici (accise, IVA, FatturaPA, sanitizzazione Excel)
npm test

# Build di produzione (genera dist/ e sincronizza app_dist/ con source-hash.txt)
npm run build

# Anteprima locale della build di produzione
npm run preview
```

---

## Struttura del Progetto

```text
├── App.tsx                        # Routing viste principali e gestione stato globale
├── components/                    # Moduli UI (sala cotta, cantina, magazzini, fusti, gas, ADM, Netlify QR, ecc.)
├── services/                      # Persistenza IndexedDB, dataService e motore calendario
├── utils/                         # Calcoli brassicoli/accise, giacenze, fusti, DDT A4, FatturaPA XML, Excel, PDF
├── hooks/                         # Stato online/offline, installazione PWA, notifiche toast
├── i18n/                          # Localizzazione Italiano / Inglese
├── scripts/
│   ├── sync-app-dist.mjs          # Copia dist/ -> app_dist/ e scrive source-hash.txt
│   ├── test-engines.mjs           # Unit test motori di calcolo
│   └── scarica_node_portatile.ps1 # Download Node.js portatile per chiavetta USB Windows
├── launcher.cjs                   # Server HTTP locale 127.0.0.1:3000 + finestra desktop + auto-backup JSON
├── 1_AVVIA_BREW_PANDA.bat         # Avvio desktop offline Windows
├── 2_CREA_COLLEGAMENTO_DESKTOP.bat# Creazione collegamento con icona
├── 3_ARRESTA_BREW_PANDA.bat       # Arresto server locale sulla porta 3000
├── netlify.toml                   # Configurazione build, redirect SPA e header cache PWA per Netlify
└── public/                        # Icone PWA, logo SVG e _redirects
```

---

## Copyright e Licenza

© 2026 Alessio Duca. **Licenza Source-Available (No Resale & Brand Protection).**

- **Consentito:** scaricare, installare, eseguire (offline su PC/USB o sul proprio Netlify privato) e modificare il software per **uso personale o interno** al proprio birrificio, gratuitamente.
- **Vietato:** rivendere, sublicenziare, commercializzare o offrire a pagamento il software (o sue derivate/servizi SaaS) a terzi, e utilizzare il nome **Brew Panda / BrewPanda** o il relativo logo per distribuire o promuovere versioni modificate senza autorizzazione scritta del titolare.

Consulta il file [LICENSE](./LICENSE) per il testo completo della licenza.
