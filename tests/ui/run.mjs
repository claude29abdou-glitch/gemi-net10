// Tests d'interface de GEMI (étape 7) : démarre GEMI sur une base neuve et un port libre, puis rejoue les scénarios
// de specs/ dans un vrai navigateur (Edge sous Windows, Chromium ailleurs). Rien ne touche à la base réelle.
//
//   cd tests\ui && npm install && npm test
//
// Variables utiles :
//   GEMI_UI_APP        chemin de GEMI.dll ou GEMI.exe (défaut : sortie Debug de src/GEMI.Web)
//   GEMI_UI_BROWSER    msedge, chrome ou chromium (défaut : msedge sous Windows, chromium sinon)
//   GEMI_UI_EXECUTABLE chemin d'un Chrome/Chromium déjà installé (prioritaire sur GEMI_UI_BROWSER)
//   GEMI_TEST_SQLSERVER  chaîne de connexion SQL Server : active le scénario de bascule sur SQL Server
//   GEMI_UI_KEEP=1     garde le dossier temporaire (base, journal du serveur, captures d'écran)
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, createWriteStream, existsSync, readdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');

const freePort = () => new Promise((resolve, reject) => {
  const server = createServer();
  server.unref();
  server.on('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

const app = process.env.GEMI_UI_APP
  || path.join(root, 'src', 'GEMI.Web', 'bin', 'Debug', 'net10.0', 'GEMI.dll');
if (!existsSync(app)) {
  console.error(`GEMI introuvable : ${app}\nCompilez d'abord (dotnet build src/GEMI.Web) ou indiquez GEMI_UI_APP.`);
  process.exit(1);
}

const work = mkdtempSync(path.join(tmpdir(), 'gemi-ui-'));
const port = await freePort();
const url = `http://127.0.0.1:${port}`;
const log = path.join(work, 'serveur.log');
const logStream = createWriteStream(log);

const [command, args] = app.endsWith('.dll') ? ['dotnet', [app]] : [app, []];
const server = spawn(command, args, {
  cwd: path.dirname(app),
  env: {
    ...process.env,
    ConnectionStrings__Sqlite: `Data Source=${path.join(work, 'gemi.db')}`,
    // Development : blazor.server.js est servi depuis les sources (inutile avec un GEMI publié).
    ASPNETCORE_ENVIRONMENT: app.endsWith('.dll') ? 'Development' : 'Production',
    ASPNETCORE_URLS: url,
    Urls: url,
    AutoOpenBrowser: 'false',
    BackupDirectory: path.join(work, 'backups'),
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
server.stdout.pipe(logStream);
server.stderr.pipe(logStream);

let exitCode = 1;
try {
  const started = Date.now();
  for (;;) {
    if (server.exitCode !== null) throw new Error(`GEMI s'est arrêté au démarrage (voir ${log}).`);
    try {
      if ((await (await fetch(`${url}/api/gemi-host`)).text()) === 'GEMI-MVC') break;
    } catch { /* pas encore prêt */ }
    if (Date.now() - started > 90_000) throw new Error(`GEMI ne répond pas sur ${url} (voir ${log}).`);
    await new Promise((r) => setTimeout(r, 500));
  }
  console.log(`GEMI démarré sur ${url} (dossier ${work})`);

  // Un seul serveur et une seule base pour tous les scénarios, joués dans l'ordre (01, 02…).
  const specs = readdirSync(path.join(here, 'specs')).filter((f) => f.endsWith('.test.mjs')).sort()
    .map((f) => path.join(here, 'specs', f));
  exitCode = await new Promise((resolve) => {
    const tests = spawn(process.execPath, ['--test', '--test-concurrency=1', ...specs], {
      stdio: 'inherit',
      env: { ...process.env, GEMI_UI_URL: url, GEMI_UI_LOG: log, GEMI_UI_WORK: work },
    });
    tests.on('exit', (code) => resolve(code ?? 1));
  });
} catch (error) {
  console.error(error.message);
} finally {
  server.kill();
  await new Promise((r) => setTimeout(r, 1500));
  logStream.end();
  if (process.env.GEMI_UI_KEEP === '1' || exitCode !== 0) {
    console.log(`Dossier conservé : ${work}`);
  } else {
    rmSync(work, { recursive: true, force: true });
  }
}
process.exit(exitCode);
