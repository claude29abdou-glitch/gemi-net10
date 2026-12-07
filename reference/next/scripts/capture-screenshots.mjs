import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import db from '../src/lib/db.js';
import { createSessionToken } from '../src/lib/auth.js';

const ARTIFACT_DIR = 'C:\\Users\\kouda\\.gemini\\antigravity\\brain\\a8a2270a-42cf-49c0-929f-4d9ea90f8dc7\\screenshots';
if (!fs.existsSync(ARTIFACT_DIR)) {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
}

// 1. Get admin session token
const adminUser = db.prepare("SELECT * FROM users WHERE username = 'admin'").get();
if (!adminUser) {
  console.error('Admin user not found');
  process.exit(1);
}
const sessionToken = createSessionToken(adminUser);
console.log('Generated session token for admin');

// 2. Launch headless Chrome / Edge
const chromePath = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const tempProfileDir = path.join(process.cwd(), '.chrome-screenshot-profile');
if (!fs.existsSync(tempProfileDir)) {
  fs.mkdirSync(tempProfileDir, { recursive: true });
}

const chromeProcess = spawn(chromePath, [
  '--headless=new',
  '--remote-debugging-port=9222',
  '--disable-gpu',
  '--no-sandbox',
  '--window-size=1440,900',
  `--user-data-dir=${tempProfileDir}`,
  'about:blank'
], { stdio: 'ignore' });

// Give Chrome 2 seconds to start
await new Promise(r => setTimeout(r, 2000));

try {
  // Query CDP endpoint
  const versionRes = await fetch('http://127.0.0.1:9222/json/version');
  const versionData = await versionRes.json();
  const wsUrl = versionData.webSocketDebuggerUrl;
  console.log('Connected to CDP at', wsUrl);

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });

  let messageId = 1;
  const pendingRequests = new Map();

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pendingRequests.has(msg.id)) {
      const { resolve, reject } = pendingRequests.get(msg.id);
      pendingRequests.delete(msg.id);
      if (msg.error) reject(msg.error);
      else resolve(msg.result);
    }
  };

  function sendCDP(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = messageId++;
      pendingRequests.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  // Target: create page
  const newTarget = await sendCDP('Target.createTarget', { url: 'about:blank' });
  const targetId = newTarget.targetId;

  // Attach to target
  const attachRes = await sendCDP('Target.attachToTarget', { targetId, flatten: true });
  const sessionId = attachRes.sessionId;

  function sendPageCDP(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = messageId++;
      pendingRequests.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, sessionId, method, params }));
    });
  }

  await sendPageCDP('Network.enable');
  await sendPageCDP('Page.enable');
  await sendPageCDP('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1.5,
    mobile: false
  });

  // Set auth cookie
  await sendPageCDP('Network.setCookie', {
    name: 'gemi_session',
    value: sessionToken,
    domain: 'localhost',
    path: '/',
    httpOnly: true,
    secure: false,
    sameSite: 'Lax',
    expires: Math.floor(Date.now() / 1000) + 3600 * 24
  });

  const pages = [
    { name: '01_dashboard.png', url: 'http://localhost:3005/' },
    { name: '02_inventaire_magasin.png', url: 'http://localhost:3005/inventory?category=magasin&type=equipment' },
    { name: '03_materiel_distribue.png', url: 'http://localhost:3005/inventory?category=distributed&type=equipment' },
    { name: '04_documents_c12.png', url: 'http://localhost:3005/documents?type=C12' },
    { name: '05_registre_c13.png', url: 'http://localhost:3005/documents?type=journal_c13' },
    { name: '06_settings_structures.png', url: 'http://localhost:3005/settings' },
  ];

  for (const page of pages) {
    console.log(`Capturing ${page.name} from ${page.url}...`);
    await sendPageCDP('Page.navigate', { url: page.url });
    // Wait for network idle / rendering
    await new Promise(r => setTimeout(r, 3000));
    const screenshot = await sendPageCDP('Page.captureScreenshot', { format: 'png' });
    const filePath = path.join(ARTIFACT_DIR, page.name);
    fs.writeFileSync(filePath, Buffer.from(screenshot.data, 'base64'));
    console.log(`Saved screenshot to ${filePath}`);
  }

  ws.close();
} catch (err) {
  console.error('Error during screenshot capture:', err);
} finally {
  chromeProcess.kill();
  try {
    fs.rmSync(tempProfileDir, { recursive: true, force: true });
  } catch {}
}
