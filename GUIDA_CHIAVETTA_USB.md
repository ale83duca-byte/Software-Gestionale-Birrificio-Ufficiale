# 🐼 Brew Panda — Guida Rapida per PC Offline & Chiavetta USB

Questa guida spiega come installare ed eseguire **Brew Panda v2.0.7 ERP** in locale su **Windows** (PC o chiavetta USB) come una **vera applicazione desktop offline**, senza dipendere da Internet o servizi cloud esterni.

---

## ⚡ 1. Preparazione e Avvio

1. Scarica il pacchetto (o clona il repository) ed estrai tutto in una cartella sul PC oppure su una chiavetta USB (es. `BrewPanda\`).
2. Assicurati che nella cartella siano presenti:
   - `app_dist/` *(applicazione precompilata pronta all'avvio offline)* — oppure i sorgenti completi con `package.json` (in tal caso al primo avvio verrà compilata automaticamente)
   - `launcher.cjs` *(server HTTP locale + gestione finestra desktop + auto-backup)*
   - `1_AVVIA_BREW_PANDA.bat`, `2_CREA_COLLEGAMENTO_DESKTOP.bat`, `3_ARRESTA_BREW_PANDA.bat`
   - `brew_panda.ico`
3. Fai doppio clic su:
   ```text
   1_AVVIA_BREW_PANDA.bat
   ```

### Cosa succede automaticamente
- Il launcher verifica che la build locale (`dist/` o `app_dist/`) corrisponda esattamente ai sorgenti tramite hash SHA-256 (`source-hash.txt`).
  - Se la build è aggiornata, l'app si avvia istantaneamente offline.
  - Se mancano `node_modules/` o la build non è presente/aggiornata, al **primo avvio** installa le dipendenze e compila automaticamente (serve connessione Internet solo quella prima volta; dal secondo avvio torna 100% offline).
- Rileva automaticamente **Google Chrome**, **Microsoft Edge** o **Brave**.
- Apre Brew Panda su `http://127.0.0.1:3000` in una **finestra desktop dedicata** (senza barra indirizzi né schede), con un profilo browser isolato dentro la cartella del programma.

> **Nota sulla porta 3000:** assicurati che nessun altro programma locale stia già occupando la porta `3000` prima di avviare Brew Panda.

---

## 💾 2. Dove vengono salvati i dati (Portabilità & Sicurezza)

Tutti i dati del birrificio (materie prime, ricette, cotte, cantina, magazzino birre, parco fusti, gas, clienti, DDT, fatture e impostazioni) restano **solo in locale**:

- **Profilo browser isolato (IndexedDB):**
  ```text
  data\profile\
  ```
- **Backup automatici giornalieri in chiaro (JSON):**
  ```text
  data\backups\
  ```
  Il server locale salva automaticamente `brewpanda_backup_YYYY-MM-DD.json` (conservando gli ultimi 30 giorni) e la copia più recente `brewpanda_latest.json`.

> **Privacy GitHub:** la cartella `data/` e tutti i file `*.json` di backup sono esclusi dal file `.gitignore` per impedire il caricamento accidentale di dati aziendali su GitHub.

---

## 🛑 3. Chiusura Sicura (Prima di scollegare la USB)

1. Chiudi la finestra di Brew Panda cliccando sulla `X`.
2. Chiudi la finestra terminale del launcher (oppure premi `CTRL+C`).
3. Per verificare che il server locale sulla porta `3000` sia spento, esegui:
   ```text
   3_ARRESTA_BREW_PANDA.bat
   ```
4. Usa **"Rimozione sicura dell'hardware"** di Windows prima di estrarre la chiavetta USB.

---

## 💻 4. Requisito Node.js (Modalità 100% Portatile)

Per avviare Brew Panda su un PC Windows **senza Node.js installato**, puoi includere Node.js portatile direttamente nella cartella/chiavetta:

### Metodo automatico (PowerShell)
Esegui lo script incluso nel progetto:
```text
scripts\scarica_node_portatile.ps1
```

### Metodo manuale
1. Scarica Node.js LTS per Windows x64 in formato `.zip` dal sito ufficiale [nodejs.org](https://nodejs.org/).
2. Estrai il contenuto dentro una cartella chiamata `nodejs\` nella root del programma, così che esista:
   ```text
   BrewPanda\nodejs\node.exe
   ```
3. Da quel momento `1_AVVIA_BREW_PANDA.bat` userà automaticamente la copia portatile senza richiedere privilegi di amministratore.

---

## 🖥️ 5. Collegamento sul Desktop

Per creare un'icona con il logo ufficiale sul Desktop di Windows, fai doppio clic su:
```text
2_CREA_COLLEGAMENTO_DESKTOP.bat
```

---

## 🔄 6. Backup Manuale e Scambio Dati con Tablet / Smartphone

- **Backup diretto:** copia la cartella `data\` su un disco esterno o archivio privato.
- **Dall'app:** usa **"Esporta Tutti i Dati"** nel menu laterale per generare un file `.json` completo di tutti gli anni.
- **Con Tablet/Smartphone (PWA su Netlify):** non essendoci un server cloud centrale, lo scambio dati tra PC e dispositivi mobili avviene in totale privacy esportando il file `.json` e importandolo sull'altro dispositivo con **"Importa Dati"**.
