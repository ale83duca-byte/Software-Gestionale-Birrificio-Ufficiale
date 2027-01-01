// launcher.cjs - Launcher Nativo e Server Desktop per Brew Panda v2.0.7 ERP
// Funziona con Node.js puro, senza dipendenze npm aggiuntive

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execSync } = require('child_process');

const APP_VERSION = '2.0.7-ERP';
const PORT = 3000;
const ROOT_DIR = __dirname;
const APP_DIST_DIR = path.join(ROOT_DIR, 'app_dist');
let DIST_DIR = path.join(ROOT_DIR, 'dist');
const DATA_PROFILE_DIR = path.join(ROOT_DIR, 'data', 'profile');
const DATA_BACKUPS_DIR = path.join(ROOT_DIR, 'data', 'backups');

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

function collectSourceFiles(absDir, relBase, out) {
  if (!fs.existsSync(absDir)) return;
  let entries = [];
  try {
    entries = fs.readdirSync(absDir, { withFileTypes: true });
  } catch (e) {
    return;
  }
  for (const entry of entries) {
    const relPath = relBase ? `${relBase}/${entry.name}` : entry.name;
    if (relPath === 'public/assets/aistudio' || relPath.startsWith('public/assets/aistudio/')) {
      continue;
    }
    const fullPath = path.join(absDir, entry.name);
    if (entry.isDirectory()) {
      collectSourceFiles(fullPath, relPath, out);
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
    collectSourceFiles(path.join(baseDir, d), d, relFiles);
  }
  relFiles.sort();

  const hash = crypto.createHash('sha256');
  for (const rel of relFiles) {
    const fullPath = path.join(baseDir, rel);
    try {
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
    } catch (e) {}
  }
  return hash.digest('hex');
}

const CURRENT_SOURCE_HASH = computeSourceHash(ROOT_DIR);

function readStoredSourceHash(dirPath) {
  const hashFile = path.join(dirPath, 'source-hash.txt');
  if (!fs.existsSync(hashFile)) return null;
  try {
    return fs.readFileSync(hashFile, 'utf8').trim() || null;
  } catch (e) {
    return null;
  }
}

// Restituisce il nome file esatto del bundle (.js o .css) referenziato dentro index.html
function getReferencedBundleInDir(dirPath, ext) {
  const htmlPath = path.join(dirPath, 'index.html');
  if (!fs.existsSync(htmlPath)) return null;
  try {
    const html = fs.readFileSync(htmlPath, 'utf8');
    const regex = /(?:src|href)=["'](?:\.\/|\/)?(assets\/[^"'?#]+)["']/g;
    let m;
    while ((m = regex.exec(html)) !== null) {
      if (m[1].toLowerCase().endsWith(ext)) {
        const full = path.join(dirPath, m[1]);
        if (fs.existsSync(full)) return full;
      }
    }
  } catch (e) {}
  return findActualBundleInDir(dirPath, ext);
}

// Trova il file bundle principale (.js o .css) realmente presente in una cartella assets/
function findActualBundleInDir(dirPath, ext) {
  const assetsDir = path.join(dirPath, 'assets');
  if (!fs.existsSync(assetsDir)) return null;
  try {
    const files = fs.readdirSync(assetsDir).filter(f => f.toLowerCase().endsWith(ext));
    if (files.length === 0) return null;
    // Preferisci i bundle brewpanda-* ordinati dal più recente per mtime
    const bpFiles = files
      .filter(f => f.startsWith('brewpanda-'))
      .map(f => {
        const full = path.join(assetsDir, f);
        let mtime = 0;
        try { mtime = fs.statSync(full).mtimeMs; } catch (e) {}
        return { full, mtime };
      })
      .sort((a, b) => b.mtime - a.mtime);
    if (bpFiles.length > 0) {
      return bpFiles[0].full;
    }
    return path.join(assetsDir, files[0]);
  } catch (e) {
    return null;
  }
}

// Verifica se una directory contiene un build utilizzabile (index.html + almeno un bundle .js e .css in assets/)
function hasUsableBuild(dirPath) {
  const htmlPath = path.join(dirPath, 'index.html');
  if (!fs.existsSync(htmlPath)) return false;
  try {
    const html = fs.readFileSync(htmlPath, 'utf8');
    if (html.includes('cdn.tailwindcss.com') || html.includes('esm.sh')) {
      return false;
    }
    const jsBundle = getReferencedBundleInDir(dirPath, '.js');
    const cssBundle = getReferencedBundleInDir(dirPath, '.css');
    return Boolean(jsBundle && cssBundle);
  } catch (e) {
    return false;
  }
}

// Verifica se tutti gli asset esatti referenziati da index.html esistono
function hasExactReferencedAssets(dirPath) {
  const htmlPath = path.join(dirPath, 'index.html');
  if (!fs.existsSync(htmlPath)) return false;
  try {
    const html = fs.readFileSync(htmlPath, 'utf8');
    if (html.includes('cdn.tailwindcss.com') || html.includes('esm.sh')) {
      return false;
    }
    const assetMatches = [...html.matchAll(/(?:src|href)=["'](?:\.\/|\/)?(assets\/[^"'?#]+)["']/g)];
    if (assetMatches.length === 0) return false;
    for (const m of assetMatches) {
      if (!fs.existsSync(path.join(dirPath, m[1]))) {
        return false;
      }
    }
    return true;
  } catch (e) {
    return false;
  }
}

function isBuildFresh(dirPath) {
  if (!hasUsableBuild(dirPath) || !hasExactReferencedAssets(dirPath)) {
    return false;
  }
  const storedHash = readStoredSourceHash(dirPath);
  return Boolean(storedHash && storedHash === CURRENT_SOURCE_HASH);
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.eot': 'application/vnd.ms-fontobject',
  '.wasm': 'application/wasm'
};

console.log('====================================================================');
console.log(`       🐼 BREW PANDA v${APP_VERSION} - GESTIONALE BIRRIFICIO        `);
console.log('                 Avvio Applicazione Desktop Offline                 ');
console.log('====================================================================\n');

// 0a. Su Windows chiude eventuali vecchie istanze Node rimaste attive sulla porta 3000 esatta
function stopStaleServerOnPortWindows() {
  if (process.platform !== 'win32') return;
  try {
    const out = execSync('netstat -aon', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const lines = out.split(/\r?\n/);
    const portRegex = new RegExp(`:${PORT}\\b`);
    const pids = new Set();
    for (const line of lines) {
      if (portRegex.test(line) && line.includes('LISTENING')) {
        const parts = line.trim().split(/\s+/);
        const pid = parseInt(parts[parts.length - 1], 10);
        if (pid && pid > 0 && pid !== process.pid) {
          pids.add(pid);
        }
      }
    }
    for (const pid of pids) {
      try {
        console.log(`[INFO] Chiusura precedente server rimasto in background (PID ${pid})...`);
        execSync(`taskkill /F /PID ${pid}`, { stdio: 'ignore' });
      } catch (e) {}
    }
  } catch (e) {}
}

// 0b. Rimuove SOLO le vecchie cache HTTP / Service Worker del profilo browser locale
//     NON TOCCA MAI IndexedDB ne' Local Storage (tutti i dati del birrificio restano intatti al 100%)
function cleanStaleBrowserServiceWorkerCache() {
  if (!fs.existsSync(DATA_PROFILE_DIR)) return;
  const cacheSubdirs = [
    path.join(DATA_PROFILE_DIR, 'Default', 'Service Worker'),
    path.join(DATA_PROFILE_DIR, 'Default', 'Cache'),
    path.join(DATA_PROFILE_DIR, 'Default', 'Code Cache'),
    path.join(DATA_PROFILE_DIR, 'Service Worker'),
  ];
  for (const dir of cacheSubdirs) {
    if (fs.existsSync(dir)) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch (e) {
        // Ignora se il browser e' gia' aperto
      }
    }
  }
}

function getBuildEnv() {
  const env = { ...process.env };
  const portableNodeDir = path.join(ROOT_DIR, 'nodejs');
  if (fs.existsSync(portableNodeDir)) {
    const sep = process.platform === 'win32' ? ';' : ':';
    const pathKey = Object.keys(env).find(k => k.toLowerCase() === 'path') || 'PATH';
    env[pathKey] = `${portableNodeDir}${sep}${env[pathKey] || ''}`;
  }
  return env;
}

function getNpmCommand() {
  if (process.platform === 'win32') {
    const portableNpm = path.join(ROOT_DIR, 'nodejs', 'npm.cmd');
    return fs.existsSync(portableNpm) ? `"${portableNpm}"` : 'npm.cmd';
  }
  return 'npm';
}

function buildFromSource() {
  const isDriveRoot = /^[a-zA-Z]:[\\/]?$/.test(ROOT_DIR);
  if (isDriveRoot || !fs.existsSync(path.join(ROOT_DIR, 'package.json'))) {
    return false;
  }

  const env = getBuildEnv();
  const viteBin = path.join(ROOT_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
  const syncScript = path.join(ROOT_DIR, 'scripts', 'sync-app-dist.mjs');

  // 1. Se node_modules/vite manca (tipico dopo download dello ZIP da AI Studio o GitHub), installa una volta
  if (!fs.existsSync(viteBin)) {
    console.log('[INFO] Prima esecuzione dopo il download/aggiornamento: installazione dipendenze in corso...');
    console.log('       (Serve connessione Internet solo questa prima volta; poi funzionera\' 100% offline.)\n');
    try {
      const npmCmd = getNpmCommand();
      execSync(`${npmCmd} install --no-audit --no-fund`, { cwd: ROOT_DIR, stdio: 'inherit', env });
    } catch (e) {
      console.warn('\n[AVVISO] Impossibile installare le dipendenze (verifica connessione Internet o installazione npm).');
      return false;
    }
  }

  // 2. Compila dist/ dai sorgenti aggiornati
  if (fs.existsSync(viteBin)) {
    try {
      console.log('\n[INFO] Compilazione della versione aggiornata in corso...');
      execSync(`"${process.execPath}" "${viteBin}" build`, { cwd: ROOT_DIR, stdio: 'inherit', env });
    } catch (e) {
      console.warn('\n[AVVISO] Compilazione diretta con Vite non riuscita.');
      return false;
    }
  } else {
    try {
      const npmCmd = getNpmCommand();
      console.log('\n[INFO] Compilazione tramite npm run build...');
      execSync(`${npmCmd} run build`, { cwd: ROOT_DIR, stdio: 'inherit', env });
    } catch (e) {
      console.warn('\n[AVVISO] Compilazione tramite npm run build non riuscita.');
      return false;
    }
  }

  // 3. Sincronizza dist/ -> app_dist/ e scrive source-hash.txt (cosi' i prossimi avvii saranno istantanei e offline!)
  if (fs.existsSync(syncScript)) {
    try {
      execSync(`"${process.execPath}" "${syncScript}"`, { cwd: ROOT_DIR, stdio: 'inherit', env });
    } catch (e) {
      console.warn('[AVVISO] Sincronizzazione app_dist/ non riuscita, uso dist/.');
    }
  }

  try {
    if (fs.existsSync(path.join(ROOT_DIR, 'dist'))) {
      fs.writeFileSync(path.join(ROOT_DIR, 'dist', 'source-hash.txt'), `${CURRENT_SOURCE_HASH}\n`, 'utf8');
    }
    if (fs.existsSync(APP_DIST_DIR)) {
      fs.writeFileSync(path.join(APP_DIST_DIR, 'source-hash.txt'), `${CURRENT_SOURCE_HASH}\n`, 'utf8');
    }
  } catch (e) {}

  return hasUsableBuild(path.join(ROOT_DIR, 'dist')) || hasUsableBuild(APP_DIST_DIR);
}

// 1. Verifica che il build locale corrisponda ESATTAMENTE ai file sorgente attuali (via source-hash.txt)
function ensureBuild() {
  const defaultDistDir = path.join(ROOT_DIR, 'dist');

  if (isBuildFresh(defaultDistDir)) {
    DIST_DIR = defaultDistDir;
    const activeJs = getReferencedBundleInDir(DIST_DIR, '.js');
    console.log(`[OK] Applicazione aggiornata in dist/ — Bundle: ${activeJs ? path.basename(activeJs) : 'n/d'} (hash ${CURRENT_SOURCE_HASH.slice(0, 8)}, avvio istantaneo)`);
    return true;
  }

  if (isBuildFresh(APP_DIST_DIR)) {
    DIST_DIR = APP_DIST_DIR;
    const activeJs = getReferencedBundleInDir(DIST_DIR, '.js');
    console.log(`[OK] Applicazione aggiornata in app_dist/ — Bundle: ${activeJs ? path.basename(activeJs) : 'n/d'} (hash ${CURRENT_SOURCE_HASH.slice(0, 8)}, avvio istantaneo)`);
    return true;
  }

  const hasAnyOldBuild = hasUsableBuild(defaultDistDir) || hasUsableBuild(APP_DIST_DIR);
  if (hasAnyOldBuild) {
    console.log('[INFO] Rilevati aggiornamenti nei file sorgente rispetto al build precedente!');
    console.log('[INFO] Ricompilazione automatica in corso per mostrare tutte le ultime modifiche...');
  } else {
    console.log('[INFO] Build compilata non presente nel pacchetto ZIP: avvio compilazione automatica dai sorgenti...');
  }

  const built = buildFromSource();
  if (built) {
    if (isBuildFresh(defaultDistDir) || hasUsableBuild(defaultDistDir)) {
      DIST_DIR = defaultDistDir;
    } else if (hasUsableBuild(APP_DIST_DIR)) {
      DIST_DIR = APP_DIST_DIR;
    }
    const activeJs = getReferencedBundleInDir(DIST_DIR, '.js');
    console.log(`\n[OK] Aggiornamento completato! Bundle attivo: ${activeJs ? path.basename(activeJs) : 'n/d'} (hash ${CURRENT_SOURCE_HASH.slice(0, 8)})\n`);
    return true;
  }

  // Fallback se offline e senza node_modules
  if (hasUsableBuild(defaultDistDir)) {
    DIST_DIR = defaultDistDir;
    const activeJs = getReferencedBundleInDir(DIST_DIR, '.js');
    console.warn(`[ATTENZIONE] Compilazione non riuscita: avvio build precedente in dist/ (${activeJs ? path.basename(activeJs) : 'n/d'}).`);
    console.warn('             Collegati a Internet e rilancia 1_AVVIA_BREW_PANDA.bat per completare l\'aggiornamento.');
    return true;
  }
  if (hasUsableBuild(APP_DIST_DIR)) {
    DIST_DIR = APP_DIST_DIR;
    const activeJs = getReferencedBundleInDir(DIST_DIR, '.js');
    console.warn(`[ATTENZIONE] Compilazione non riuscita: avvio build precedente in app_dist/ (${activeJs ? path.basename(activeJs) : 'n/d'}).`);
    console.warn('             Collegati a Internet e rilancia 1_AVVIA_BREW_PANDA.bat per completare l\'aggiornamento.');
    return true;
  }

  console.warn('[ATTENZIONE] Impossibile avviare la compilazione locale. Verra\' mostrata la pagina diagnostica.');
  return false;
}

// 2. Server HTTP statico con supporto SPA, fallback intelligente asset e Auto-Backup JSON locale
function saveLocalJsonBackup(rawJson) {
  if (!fs.existsSync(DATA_BACKUPS_DIR)) {
    fs.mkdirSync(DATA_BACKUPS_DIR, { recursive: true });
  }
  const parsed = JSON.parse(rawJson);
  const pretty = JSON.stringify(parsed, null, 2);
  const todayStr = new Date().toISOString().slice(0, 10);
  const dailyFile = path.join(DATA_BACKUPS_DIR, `brewpanda_backup_${todayStr}.json`);
  const latestFile = path.join(DATA_BACKUPS_DIR, 'brewpanda_latest.json');

  const tmpFile = `${dailyFile}.tmp`;
  fs.writeFileSync(tmpFile, pretty, 'utf8');
  fs.renameSync(tmpFile, dailyFile);
  fs.copyFileSync(dailyFile, latestFile);

  const backupFiles = fs.readdirSync(DATA_BACKUPS_DIR)
    .filter(name => /^brewpanda_backup_\d{4}-\d{2}-\d{2}\.json$/.test(name))
    .sort();
  if (backupFiles.length > 30) {
    const toRemove = backupFiles.slice(0, backupFiles.length - 30);
    toRemove.forEach(file => {
      try { fs.unlinkSync(path.join(DATA_BACKUPS_DIR, file)); } catch (e) {}
    });
  }
}

function isSubPath(parentDir, candidatePath) {
  const rel = path.relative(parentDir, candidatePath);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function getDiagnosticHtml() {
  return `<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8" />
  <title>Brew Panda — Diagnostica Avvio</title>
  <style>
    body { background: #1e293b; color: #f8fafc; font-family: system-ui, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; }
    .box { max-width: 640px; background: #0f172a; border: 2px solid #f59e0b; border-radius: 16px; padding: 28px; box-shadow: 0 20px 40px rgba(0,0,0,0.5); }
    h1 { color: #fbbf24; margin-top: 0; font-size: 22px; }
    p, li { color: #cbd5e1; line-height: 1.6; font-size: 14px; }
    code { background: #1e293b; color: #38bdf8; padding: 2px 6px; border-radius: 4px; }
  </style>
</head>
<body>
  <div class="box">
    <h1>🐼 Brew Panda v${APP_VERSION} — Primo Avvio da Completare</h1>
    <p>Il server locale è partito correttamente, ma la compilazione aggiornata dei file sorgente non è ancora stata completata.</p>
    <ul>
      <li>Assicurati che il PC sia <strong>connesso a Internet per questo primo avvio</strong>, poi chiudi e rilancia <code>1_AVVIA_BREW_PANDA.bat</code>: installerà automaticamente le dipendenze e compilerà l'app aggiornata.</li>
      <li>Dal secondo avvio in poi (anche su chiavetta USB) funzionerà <strong>100% offline e all'istante</strong>.</li>
      <li>I tuoi dati salvati in <code>data/profile/</code> e <code>data/backups/</code> restano sempre intatti al 100%.</li>
    </ul>
  </div>
</body>
</html>`;
}

function startServer() {
  stopStaleServerOnPortWindows();

  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || '/').split('?')[0];

      if (req.method === 'GET' && cleanUrl === '/api/version') {
        const activeJs = getReferencedBundleInDir(DIST_DIR, '.js');
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({
          ok: true,
          version: APP_VERSION,
          sourceHash: CURRENT_SOURCE_HASH.slice(0, 8),
          bundle: activeJs ? path.basename(activeJs) : null,
          activeDir: path.basename(DIST_DIR),
          dir: ROOT_DIR
        }));
        return;
      }

      if (req.method === 'POST' && cleanUrl === '/api/auto-backup') {
        const allowedHosts = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
        const allowedOrigins = new Set([`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`]);
        const hostHeader = String(req.headers.host || '').toLowerCase();
        const originHeader = req.headers.origin ? String(req.headers.origin).toLowerCase() : '';
        const secFetchSite = req.headers['sec-fetch-site'] ? String(req.headers['sec-fetch-site']).toLowerCase() : '';
        const requestedWith = String(req.headers['x-requested-with'] || '');

        if (!allowedHosts.has(hostHeader)) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'Host non autorizzato' }));
          return;
        }
        if (originHeader && !allowedOrigins.has(originHeader)) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'Origine non autorizzata' }));
          return;
        }
        if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'Richiesta cross-site bloccata' }));
          return;
        }
        if (!originHeader && requestedWith !== 'BrewPanda') {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'Intestazione di origine richiesta' }));
          return;
        }

        const MAX_BACKUP_BYTES = 50 * 1024 * 1024;
        const chunks = [];
        let totalBytes = 0;
        let aborted = false;
        req.on('data', chunk => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          totalBytes += buf.length;
          if (totalBytes > MAX_BACKUP_BYTES) {
            aborted = true;
            chunks.length = 0;
            res.writeHead(413, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'Payload troppo grande (limite 50 MB)' }));
            req.destroy();
            return;
          }
          chunks.push(buf);
        });
        req.on('end', () => {
          if (aborted) return;
          try {
            const rawBody = Buffer.concat(chunks).toString('utf8');
            saveLocalJsonBackup(rawBody);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true }));
          } catch (err) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: err.message }));
          }
        });
        return;
      }

      let reqPath = '/';
      try {
        reqPath = decodeURIComponent(cleanUrl);
      } catch (e) {
        reqPath = '/';
      }
      if (reqPath === '/') reqPath = '/index.html';

      const safeRelPath = path.normalize(reqPath).replace(/^([/\\])+/, '').replace(/^(\.\.([/\\]|$))+/, '');

      const activeDir = hasUsableBuild(DIST_DIR)
        ? DIST_DIR
        : (hasUsableBuild(APP_DIST_DIR) ? APP_DIST_DIR : DIST_DIR);

      if (safeRelPath === 'sw.js' || safeRelPath === 'service-worker.js') {
        const swCandidate = fs.existsSync(path.join(activeDir, safeRelPath))
          ? path.join(activeDir, safeRelPath)
          : path.join(ROOT_DIR, safeRelPath);
        if (fs.existsSync(swCandidate)) {
          const swContent = fs.readFileSync(swCandidate);
          res.writeHead(200, {
            'Content-Type': 'application/javascript; charset=utf-8',
            'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
            'Pragma': 'no-cache',
            'Expires': '0',
          });
          res.end(swContent);
          return;
        }
      }

      if (safeRelPath === 'index.html' && !hasUsableBuild(activeDir)) {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
        });
        res.end(getDiagnosticHtml());
        return;
      }

      let filePath = path.resolve(activeDir, safeRelPath);

      if (!isSubPath(activeDir, filePath)) {
        filePath = path.join(activeDir, 'index.html');
      }

      if (!fs.existsSync(filePath)) {
        const reqExt = path.extname(safeRelPath).toLowerCase();
        const altDist = path.resolve(APP_DIST_DIR, safeRelPath);
        if (isSubPath(APP_DIST_DIR, altDist) && fs.existsSync(altDist) && (reqExt !== '.js' && reqExt !== '.css' || isBuildFresh(APP_DIST_DIR))) {
          filePath = altDist;
        } else {
          // Fallback intelligente anti-schermata-bianca:
          // se il browser (o una vecchia cache) chiede un vecchio nome bundle in assets/*.js o assets/*.css,
          // servi automaticamente il bundle esatto referenziato da index.html in activeDir!
          if (safeRelPath.startsWith('assets') && (reqExt === '.js' || reqExt === '.css')) {
            const fallbackBundle =
              getReferencedBundleInDir(activeDir, reqExt) ||
              (isBuildFresh(APP_DIST_DIR) ? getReferencedBundleInDir(APP_DIST_DIR, reqExt) : null) ||
              getReferencedBundleInDir(DIST_DIR, reqExt);
            if (fallbackBundle && fs.existsSync(fallbackBundle)) {
              filePath = fallbackBundle;
            }
          } else {
            const rootPath = path.resolve(ROOT_DIR, safeRelPath);
            if (
              isSubPath(ROOT_DIR, rootPath) &&
              !isSubPath(path.join(ROOT_DIR, 'data'), rootPath) &&
              safeRelPath !== 'index.html' &&
              fs.existsSync(rootPath) &&
              fs.statSync(rootPath).isFile()
            ) {
              filePath = rootPath;
            }
          }
        }
      }

      fs.stat(filePath, (err, stats) => {
        if (err || !stats.isFile()) {
          const reqExt = path.extname(safeRelPath).toLowerCase();
          if (reqExt === '.js' || reqExt === '.css') {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Asset non trovato: ' + safeRelPath);
            return;
          }
          if (!hasUsableBuild(activeDir)) {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(getDiagnosticHtml());
            return;
          }
          filePath = path.join(activeDir, 'index.html');
        }

        const ext = path.extname(filePath).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';

        fs.readFile(filePath, (readErr, content) => {
          if (readErr) {
            res.writeHead(500, { 'Content-Type': 'text/plain' });
            res.end('Errore interno del server: ' + readErr.message);
            return;
          }

          res.writeHead(200, {
            'Content-Type': contentType,
            'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
            'Pragma': 'no-cache',
            'Expires': '0',
            'X-Content-Type-Options': 'nosniff'
          });
          res.end(content);
        });
      });
    });

    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        console.log(`[INFO] Porta ${PORT} gia' attiva, riutilizzo in corso...`);
        resolve(server);
      } else {
        reject(err);
      }
    });

    server.listen(PORT, '127.0.0.1', () => {
      console.log(`[OK] Server locale attivo su: http://127.0.0.1:${PORT} (v${APP_VERSION})`);
      resolve(server);
    });
  });
}

// 3. Ricerca browser compatibile per la modalita' App Desktop (senza barre)
function findAppRunner() {
  const isWin = process.platform === 'win32';
  if (!isWin) return null;

  const progFiles = process.env['ProgramFiles'] || 'C:\\Program Files';
  const progFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const localAppData = process.env['LocalAppData'] || '';

  // Preferisci Chrome se presente (avvio --app piu' rapido e senza popup First-Run di Edge), altrimenti Edge o Brave
  const candidates = [
    path.join(progFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(progFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(progFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(progFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(localAppData, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(progFiles, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    path.join(localAppData, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')
  ];

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return null;
}

// 4. Apertura finestra applicativa nativa
function openAppWindow() {
  if (!fs.existsSync(DATA_PROFILE_DIR)) {
    fs.mkdirSync(DATA_PROFILE_DIR, { recursive: true });
  }

  cleanStaleBrowserServiceWorkerCache();

  const appRunner = findAppRunner();
  // Il parametro ?v=... bypassa al 100% qualsiasi vecchia entry '/' rimasta in una CacheStorage Service Worker
  const appUrl = `http://127.0.0.1:${PORT}/?v=${APP_VERSION}-${Date.now()}`;

  if (appRunner) {
    console.log(`[OK] Rilevato browser di sistema: ${path.basename(appRunner)}`);
    console.log(`[OK] Avvio di Brew Panda v${APP_VERSION} in modalita' Finestra Desktop...`);

    const args = [
      `--app=${appUrl}`,
      `--user-data-dir=${DATA_PROFILE_DIR}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-features=TranslateUI',
      '--window-size=1440,900',
      '--window-position=50,50'
    ];

    const child = spawn(appRunner, args, {
      detached: true,
      stdio: 'ignore'
    });
    child.unref();
  } else {
    console.log('[INFO] Apertura nel browser predefinito di Windows...');
    const startCmd = process.platform === 'win32' ? 'cmd /c start ""' : 'open';
    spawn(startCmd, [`"${appUrl}"`], { shell: true, detached: true, stdio: 'ignore' }).unref();
  }
}

// 5. Ciclo di vita principale
async function main() {
  try {
    ensureBuild();
    const server = await startServer();
    openAppWindow();

    console.log('\n====================================================================');
    console.log(`     🐼 BREW PANDA v${APP_VERSION} E' IN ESECUZIONE OFFLINE!       `);
    console.log('====================================================================');
    console.log('  * La finestra di Brew Panda e\' aperta.');
    console.log('  * I dati del gestionale sono memorizzati localmente in:');
    console.log('    data/profile/ (con backup automatici in data/backups/)');
    console.log('  * Per spegnere Brew Panda, chiudi la finestra nera oppure');
    console.log('    esegui 3_ARRESTA_BREW_PANDA.bat.');
    console.log('====================================================================\n');

    process.stdin.resume();

    const cleanup = () => {
      console.log('\n[INFO] Chiusura server Brew Panda in corso...');
      if (server && server.close) server.close();
      console.log('[OK] Chiuso correttamente. Puoi scollegare la chiavetta USB.');
      process.exit(0);
    };

    process.on('SIGINT', cleanup);
    process.on('SIGTERM', cleanup);

  } catch (err) {
    console.error('\n[ERRORE]', err);
    console.log('\nPremi un tasto per uscire...');
    process.stdin.resume();
    process.stdin.on('data', () => process.exit(1));
  }
}

main();
