<div align="center">

# 🐼 Brew Panda — Craft Brewery ERP & Management App

**v2.0.7 ERP · Local-First · Offline-Ready · PWA**

[![Italiano](https://img.shields.io/badge/Lingua-Italiano-green)](./README.md)
[![English](https://img.shields.io/badge/Language-English-blue)](#)
[![Version](https://img.shields.io/badge/Version-2.0.7-amber)](./package.json)
[![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Offline](https://img.shields.io/badge/Storage-IndexedDB%20Offline-0f766e)](#privacy--local-first-architecture)
[![PWA](https://img.shields.io/badge/Deploy-PC%2FUSB%20%26%20Netlify%20PWA-00C7B7?logo=netlify&logoColor=white)](#option-2--deploy-on-your-personal-netlify-offline-tablet--mobile)

*From raw material intake to delivery notes (DDT), Italian excise duty tracking (ADM), and summary invoicing.*  
*Designed for craft breweries producing both in-house beers and contract brewing (BeerFirm).*

[Versione Italiana](./README.md) · [USB Guide (IT)](./GUIDA_CHIAVETTA_USB.md)

</div>

---

## Table of Contents

- [Overview](#-overview)
- [Privacy & Local-First Architecture](#-privacy--local-first-architecture)
- [Key Features](#-key-features)
- [Option 1 — Offline Usage on Windows PC & USB Drive](#-option-1--offline-usage-on-windows-pc--usb-drive)
- [Option 2 — Deploy on Your Personal Netlify (Offline Tablet & Mobile)](#-option-2--deploy-on-your-personal-netlify-offline-tablet--mobile)
- [How to Transfer Data Between PC and Tablet / Phone](#-how-to-transfer-data-between-pc-and-tablet--phone)
- [Clean Starting Point (First Setup)](#-clean-starting-point-first-setup)
- [Tech Stack & Development](#-tech-stack--development)
- [Project Structure](#-project-structure)
- [Copyright & License](#-copyright--license)

---

## Overview

**Brew Panda** is a brewery management web application (also runnable as a portable Windows desktop app or installable PWA) built to cover the full daily workflow of a craft brewery:

- **No mandatory cloud database:** all business data stays strictly on your PC, USB drive, or mobile device browser storage.
- **Zero pre-filled real data:** the repository starts from a completely clean, neutral baseline with no real brewery names, people, companies, VAT numbers, or production lots.
- **Dual deployment model:** offline Windows desktop app (`launcher.cjs` + `.bat` scripts) and **Progressive Web App (PWA)** deployable to your personal **Netlify** account for offline use on iPad, Android tablets, and smartphones.
- **Bilingual UI:** Italian / English language switcher built in.

---

## Privacy & Local-First Architecture

- Each fiscal year is stored locally inside the browser via **IndexedDB** (`BrewPandaDB`).
- **No telemetry, no central server, no third-party data sharing.**
- In local desktop mode (`launcher.cjs`), the HTTP server binds **only to `127.0.0.1:3000`** and writes automatic daily JSON backups to `data/backups/` (30-day rotation plus `brewpanda_latest.json`).
- The local `POST /api/auto-backup` endpoint accepts same-origin local requests only (50 MB payload cap).
- `.gitignore` automatically ignores `data/`, `nodejs/`, and exported `*.json` backups so business data is never accidentally pushed to GitHub.

> **Important note on sync:** there is no central cloud database syncing PC and mobile devices automatically. Each device stores its own local IndexedDB copy; transferring data between PC and tablet/phone is done privately via `.json` backup export/import.

---

## Key Features

### Brewhouse, Cellar & Production
- **Digital Brew Sheet:** recipes, batch tracking, mash/boil/fermentation data, brewing & packaging gas readings, and automatic deduction of raw ingredients and packaging supplies.
- **Cellar Management & Fermentation Charts:** tank status tracking with interactive fermentation curves (`Recharts`).
- **Calendar & Production Planning:** scheduled brews with stock availability checks, expiration reminders, and recurring maintenance/CIP plans.
- **Dual Post-Packaging Storage Locations:** separate *Brewery Cellar* (bottle/keg conditioning with estimated ready date) and *Central Sales Warehouse*.

### Inventory, HACCP Traceability & Utilities
- **Raw Materials Warehouse:** inbound/outbound tracking for malts, hops, yeast, additives, sanitizers, bottles, kegs, cartons, caps, and labels with supplier lot and expiration dates.
- **Packaged Beer Warehouse & Inventory:** stock split by location, full cartons plus loose bottles support, monthly checks, December 31 closing count, expiration alerts, and blocked/contested lot flags.
- **HACCP Traceability:** links raw material supplier lots to production batches, packaging runs, and customer deliveries.
- **Stainless Steel Keg Fleet:** per-format tracking (20L / 24L / 30L) for full kegs in cellar, clean empties, dirty empties, kegs at customer venues, deposits, and returns.
- **Gas Tank & Technical Gas Cylinders:** LPG/methane tank gauge (liters, equivalent m³, estimated remaining brews) and cellar cylinders (CO₂, Nitrogen, Argon).

### Commercial, Costing & Italian Fiscal Compliance
- **Brewery, Clients & Beers Database:** supports both in-house brand production and contract brewing (**BeerFirm**) clients.
- **Price Lists & Custom Offers:** general price list by format and customer-specific pricing.
- **Orders & Delivery Notes (DDT):** packaged beer orders with **FEFO** (*First-Expired, First-Out*) lot ordering, BeerFirm release orders, sequential DDT numbering (sales, internal transfer, waste), and printable **A4 DDT** documents.
- **Brew Quotes & Cost Analysis:** batch quotation builder and per-batch / per-liter / per-format cost breakdown.
- **Italian Excise Duties (ADM) & Summary Invoicing:** bracketed excise calculations (Italian TUA Legislative Decree 504/1995 art. 35), excise recovery / destruction notice documents, consolidated invoicing from DDTs, and **FatturaPA XML** validation/export (with Excel formula-injection sanitization).
- **Production & Sales Trends:** multi-year analytics split by internal vs BeerFirm production, plus production forecasting.
- **Exports & Reports:** **Excel (`.xlsx`)** exports, printable **Year-End PDF Report**, and full multi-year **JSON** backups.

### Year Rollover & System Utilities
- **New Year Rollover:** opens a new fiscal year while carrying forward stock and preserving historical archives.
- **Guided Module Calibration Wizard:** post-import setup to align gas tank level, steel keg fleet, and CO₂/N₂/Argon cylinders mid-year.
- **Factory Reset:** clean, irreversible wipe of local data.
- **Built-in Netlify Guide & QR Generator:** configure your personal Netlify site URL and generate/download a PNG QR code for tablet/phone onboarding.

---

## Option 1 — Offline Usage on Windows PC & USB Drive

Brew Panda ships with a standalone Node.js launcher (`launcher.cjs`, zero extra npm runtime dependencies) that serves the app on `http://127.0.0.1:3000` and launches it in a **dedicated desktop window** (Chrome, Edge, or Brave) with an isolated browser profile stored inside the app folder.

### Quick Start
1. Download the repository (GitHub ZIP or `git clone`) and extract it to a folder on your PC or USB flash drive (e.g. `BrewPanda\`).
2. Double-click **`1_AVVIA_BREW_PANDA.bat`**.
   - If `app_dist/` or `dist/` matches the source hash (`source-hash.txt`), it **starts immediately offline**.
   - If `node_modules/` or an up-to-date build is missing, the **first run** installs dependencies and builds automatically (Internet is needed only once; subsequent launches run offline).
3. *(Optional)* Double-click **`2_CREA_COLLEGAMENTO_DESKTOP.bat`** to create a Windows Desktop shortcut with the app icon.
4. Before unplugging a USB drive, close the app window and run **`3_ARRESTA_BREW_PANDA.bat`** to make sure the local server on port `3000` has stopped.

### Node.js Requirement (Portable USB Option)
- Requires **Node.js** installed on the machine ([nodejs.org](https://nodejs.org/), LTS recommended), **or** a portable Windows x64 copy extracted to `BrewPanda\nodejs\node.exe`.
- On Windows, you can fetch portable Node.js automatically via:
  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts\scarica_node_portatile.ps1
  ```
- Additional details are available in [GUIDA_CHIAVETTA_USB.md](./GUIDA_CHIAVETTA_USB.md) (Italian).

> **Where your data lives on PC/USB:**  
> `data\profile\` (isolated browser profile containing IndexedDB)  
> `data\backups\` (automatic daily JSON backups, 30-day retention + `brewpanda_latest.json`)

> **Port 3000 note:** make sure no other local application is already listening on port `3000` before starting `1_AVVIA_BREW_PANDA.bat`.

---

## Option 2 — Deploy on Your Personal Netlify (Offline Tablet & Mobile)

You can host your own private copy on **Netlify** free tier and install it as a **Progressive Web App (PWA)** on iPad, Android tablets, or smartphones so it keeps working offline in the brewhouse or warehouse.

### Step 1 — Create a **Private** GitHub Repository
1. Create a new **Private** repository in your GitHub account.
2. Upload the project files.
   - `.gitignore` already excludes `data/`, `nodejs/`, and `*.json` backup files.
   - Only the application code is pushed to GitHub/Netlify — never your brewery data.

### Step 2 — Connect the Repository to Netlify
1. Sign in to [netlify.com](https://www.netlify.com/) with your GitHub account.
2. Click **Add new site → Import an existing project** and select your private repository.
3. Build settings are already defined in `netlify.toml` and `public/_redirects`:
   - **Build command:** `npm run build`
   - **Publish directory:** `dist`
4. Deploy the site. You will receive a URL like `https://your-site.netlify.app` (customizable under *Site configuration → Change site name*, or attach a custom domain).

### Step 3 — Generate the QR Code & Install on Mobile Devices
1. Open Brew Panda and select **App Tablet & Netlify (QR)** in the sidebar.
2. Enter your Netlify site name (or custom domain) to generate the **QR Code** (downloadable as PNG for printing).
3. Scan the QR code with your tablet or phone:
   - **Android / Chrome:** menu → *Install app* (or tap the in-app install button).
   - **iPad / iPhone (Safari):** *Share* icon → *Add to Home Screen*.
4. After the first online load, the **Service Worker (Workbox)** caches the app shell locally so Brew Panda opens and runs **fully offline**.

---

## How to Transfer Data Between PC and Tablet / Phone

Because Brew Panda has **no central cloud database**, data stays private on each device and is moved manually via a single `.json` backup file:

1. **On the device with the latest data** (e.g., PC or Tablet):
   - Click **Export All Data** in the sidebar.
   - Save the `.json` file (on mobile devices, you can share it directly through the native share sheet via Email, WhatsApp, or private cloud storage).
2. **On the target device**:
   - Open Brew Panda and click **Import Data**.
   - Select the `.json` file to restore/update the local archive.

> **Important:** importing replaces local data for the years included in the backup file. Always export from the device holding your newest entries first.

---

## Clean Starting Point (First Setup)

This public package contains **no real brewery, person, company, VAT number, excise code, or lot data**.

Recommended first-time setup:
1. Open **Client & Beer Database** → expand the **Central Brewery Profile** panel.
2. Enter your company name, internal brand label (to separate in-house beers from BeerFirm contract clients), VAT number, fiscal code, ADM excise code, address, PEC/SDI, and excise bracket.
3. Add your clients / BeerFirm partners and beers/recipes.
4. *(Optional)* Run **Module Calibration** to set gas tank capacity, stainless steel keg fleet counts, and CO₂/N₂/Argon cylinders.
5. Enter opening stocks for raw materials and packaged beer.

---

## Tech Stack & Development

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React 18, TypeScript 5, Vite 5 |
| **Styling** | Tailwind CSS 3 |
| **Offline Storage** | IndexedDB via [`idb`](https://github.com/jakearchibald/idb) |
| **PWA & Caching** | `vite-plugin-pwa` (Workbox) |
| **Charts** | `recharts` |
| **Export & QR** | SheetJS (`xlsx`), `qrcode`, native printable A4 PDF/DDT |
| **Desktop Launcher** | Pure Node.js (`launcher.cjs`, zero external dependencies) |

### npm Scripts

```bash
# Install dependencies
npm install

# Start dev server (http://localhost:3000)
npm run dev

# TypeScript type-check + ESLint
npm run lint

# Run unit tests for critical engines (excise, VAT, FatturaPA, Excel sanitization)
npm test

# Production build (builds dist/ and syncs app_dist/ with source-hash.txt)
npm run build

# Local preview of production build
npm run preview
```

---

## Project Structure

```text
├── App.tsx                        # Main view routing and global state orchestration
├── components/                    # UI modules (brewhouse, cellar, warehouses, kegs, gas, ADM, Netlify QR, etc.)
├── services/                      # IndexedDB layer, dataService, and calendar engine
├── utils/                         # Brewing/excise math, stock engines, kegs, DDT A4, FatturaPA XML, Excel, PDF
├── hooks/                         # Online status, PWA install prompt, toast notifications
├── i18n/                          # Italian / English localization
├── scripts/
│   ├── sync-app-dist.mjs          # Copies dist/ -> app_dist/ and writes source-hash.txt
│   ├── test-engines.mjs           # Unit tests for critical calculation engines
│   └── scarica_node_portatile.ps1 # Portable Node.js downloader for Windows USB drives
├── launcher.cjs                   # Local HTTP server 127.0.0.1:3000 + desktop window + JSON auto-backup
├── 1_AVVIA_BREW_PANDA.bat         # Windows offline desktop launcher
├── 2_CREA_COLLEGAMENTO_DESKTOP.bat# Windows desktop shortcut creator
├── 3_ARRESTA_BREW_PANDA.bat       # Stops the local server on port 3000
├── netlify.toml                   # Netlify build, SPA redirects, and PWA cache headers
└── public/                        # PWA icons, SVG logo, and _redirects
```

---

## Copyright & License

© 2026 Alessio Duca. **Source-Available License (No Resale & Brand Protection).**

- **Allowed:** download, install, run (offline on PC/USB or on your own private Netlify account), and modify the software for **personal use or internal brewery operations**, free of charge.
- **Prohibited:** reselling, sublicensing, commercializing, or offering the software (or derivative/SaaS versions) for a fee to third parties, and using the **Brew Panda / BrewPanda** name or logo to promote or distribute modified versions without prior written permission from the copyright holder.

See the [LICENSE](./LICENSE) file for full license terms.
