/* global console, process */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const appDistDir = path.join(rootDir, 'app_dist');

const ROOT_SOURCE_FILES = [
  'index.html',
  'index.tsx',
  'App.tsx',
  'constants.ts',
  'types.ts',
  'index.css',
  'package.json',
  'vite.config.ts',
  'tsconfig.json',
  'tailwind.config.js',
  'postcss.config.js',
  'manifest.json',
];

const SOURCE_DIRS = ['components', 'services', 'utils', 'hooks', 'i18n', 'locales', 'public'];
const TEXT_EXTS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.css', '.html', '.json', '.svg']);

function collectFiles(absDir, relBase, out) {
  if (!fs.existsSync(absDir)) return;
  let entries = [];
  try {
    entries = fs.readdirSync(absDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const relPath = relBase ? `${relBase}/${entry.name}` : entry.name;
    if (relPath === 'public/assets/aistudio' || relPath.startsWith('public/assets/aistudio/')) {
      continue;
    }
    const fullPath = path.join(absDir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(fullPath, relPath, out);
    } else if (entry.isFile()) {
      out.push(relPath);
    }
  }
}

function computeSourceHash(baseDir) {
  const relFiles = [];
  for (const f of ROOT_SOURCE_FILES) {
    if (fs.existsSync(path.join(baseDir, f))) {
      relFiles.push(f);
    }
  }
  for (const d of SOURCE_DIRS) {
    collectFiles(path.join(baseDir, d), d, relFiles);
  }
  relFiles.sort();

  const hash = crypto.createHash('sha256');
  for (const rel of relFiles) {
    const fullPath = path.join(baseDir, rel);
    hash.update(rel);
    hash.update('\0');
    const ext = path.extname(rel).toLowerCase();
    if (TEXT_EXTS.has(ext)) {
      const content = fs.readFileSync(fullPath, 'utf8').replace(/\r\n/g, '\n');
      hash.update(content, 'utf8');
    } else {
      hash.update(fs.readFileSync(fullPath));
    }
    hash.update('\0');
  }
  return hash.digest('hex');
}

if (!fs.existsSync(distDir)) {
  console.error('[sync-app-dist] Cartella dist/ non trovata. Esegui prima vite build.');
  process.exit(1);
}

const sourceHash = computeSourceHash(rootDir);
fs.writeFileSync(path.join(distDir, 'source-hash.txt'), `${sourceHash}\n`, 'utf8');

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

fs.writeFileSync(path.join(appDistDir, 'source-hash.txt'), `${sourceHash}\n`, 'utf8');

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

console.log(`[sync-app-dist] app_dist/ aggiornata con successo (${jsFile}, ${cssFile}, hash ${sourceHash.slice(0, 8)}).`);
