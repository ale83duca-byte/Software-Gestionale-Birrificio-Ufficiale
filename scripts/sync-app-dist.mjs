/* global console, process */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const appDistDir = path.join(rootDir, 'app_dist');

if (!fs.existsSync(distDir)) {
  console.error('[sync-app-dist] Cartella dist/ non trovata. Esegui prima vite build.');
  process.exit(1);
}

// Ricrea app_dist/ da zero per evitare residui di bundle vecchi
if (fs.existsSync(appDistDir)) {
  fs.rmSync(appDistDir, { recursive: true, force: true });
}

fs.cpSync(distDir, appDistDir, {
  recursive: true,
  filter: (src) => {
    const rel = path.relative(distDir, src).replace(/\\/g, '/');
    // Esclude eventuali screenshot/allegati temporanei dal bundle desktop offline
    if (rel === 'assets/aistudio' || rel.startsWith('assets/aistudio/')) {
      return false;
    }
    return true;
  },
});

// Verifica presenza index.html e bundle JS/CSS in app_dist/assets
const assetsDir = path.join(appDistDir, 'assets');
const hasIndex = fs.existsSync(path.join(appDistDir, 'index.html'));
const assetFiles = fs.existsSync(assetsDir) ? fs.readdirSync(assetsDir) : [];
const jsFile = assetFiles.find((f) => f.startsWith('brewpanda-main-') && f.endsWith('.js'));
const cssFile = assetFiles.find((f) => f.startsWith('brewpanda-main-') && f.endsWith('.css'));

if (!hasIndex || !jsFile || !cssFile) {
  console.error('[sync-app-dist] Attenzione: bundle incompleto in app_dist/', { hasIndex, jsFile, cssFile });
  process.exit(1);
}

console.log(`[sync-app-dist] app_dist/ aggiornata con successo (${jsFile}, ${cssFile}).`);
