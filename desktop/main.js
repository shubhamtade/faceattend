// FaceAttend desktop shell: starts the bundled FastAPI backend on a free local port and opens the UI.
const { app, BrowserWindow, Menu, dialog, shell, session, globalShortcut } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const net = require('net');
const http = require('http');

const isDev = !app.isPackaged;
let win = null;
let backend = null;
let port = 0;
let restarts = 0;
let quitting = false;

const userData = app.getPath('userData');
const logFile = path.join(userData, 'desktop.log');
function log(...a) {
  const line = `[${new Date().toISOString()}] ${a.join(' ')}\n`;
  try { fs.appendFileSync(logFile, line); } catch (_) {}
  if (isDev) process.stdout.write(line);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
    srv.on('error', reject);
  });
}

function backendCommand() {
  if (isDev) {
    const root = path.join(__dirname, '..', 'backend');
    return { cmd: process.env.PYTHON || 'python', args: [path.join(root, 'run.py')], cwd: root };
  }
  const dir = path.join(process.resourcesPath, 'backend');
  return { cmd: path.join(dir, 'faceattend-backend.exe'), args: [], cwd: dir };
}

function startBackend() {
  const { cmd, args, cwd } = backendCommand();
  const env = { ...process.env, FA_PORT: String(port), FA_HOST: '127.0.0.1' };
  if (isDev) env.FA_FRONTEND_DIST = path.join(__dirname, '..', 'frontend', 'dist');
  log('starting backend', cmd, args.join(' '), 'port', port);
  backend = spawn(cmd, [...args, '--port', String(port)], { cwd, env, windowsHide: true });
  const out = fs.createWriteStream(path.join(userData, 'backend.log'), { flags: 'a' });
  backend.stdout.pipe(out);
  backend.stderr.pipe(out);
  backend.on('exit', (code) => {
    log('backend exited', code);
    backend = null;
    if (quitting) return;
    if (restarts < 3) {
      restarts += 1;
      setTimeout(startBackend, 1000 * restarts);
    } else {
      dialog.showErrorBox('FaceAttend', `The recognition engine stopped unexpectedly.\nLogs: ${userData}`);
    }
  });
}

function getHealth() {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/health', timeout: 2000 }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => { try { resolve(JSON.parse(body)); } catch (_) { resolve(null); } });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}

async function waitForBackend(timeoutMs = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const h = await getHealth();
    if (h) return h;
    await new Promise((r) => setTimeout(r, 500));
  }
  return null;
}

const splashHtml = (msg) => `data:text/html;charset=utf-8,${encodeURIComponent(`
<html><body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;
font-family:Segoe UI,sans-serif;background:#0f172a;color:#e2e8f0">
<div style="text-align:center"><div style="font-size:42px;font-weight:700;color:#818cf8">FaceAttend</div>
<div style="margin-top:12px;opacity:.8">${msg}</div></div></body></html>`)}`;

function toggleKiosk() {
  if (!win) return;
  const k = !win.isKiosk();
  win.setKiosk(k);
  win.setMenuBarVisibility(!k);
}

function buildMenu() {
  const template = [
    { label: 'File', submenu: [
      { label: 'Open data folder', click: () => shell.openPath(userData) },
      { label: 'Open logs', click: () => shell.openPath(logFile) },
      { type: 'separator' }, { role: 'quit' },
    ] },
    { label: 'View', submenu: [
      { label: 'Kiosk mode (Ctrl+Shift+K)', click: toggleKiosk },
      { role: 'reload' }, { role: 'togglefullscreen' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' },
      ...(isDev ? [{ role: 'toggleDevTools' }] : []),
    ] },
    { label: 'Help', submenu: [
      { label: 'API docs', click: () => shell.openExternal(`http://127.0.0.1:${port}/docs`) },
      { label: 'About', click: () => dialog.showMessageBox({ message: `FaceAttend ${app.getVersion()}\nOffline face recognition attendance` }) },
    ] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 1000, minHeight: 680, backgroundColor: '#0f172a', show: true,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadURL(splashHtml('Starting recognition engine…'));
  buildMenu();

  // allow only camera/microphone from our own local origin
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => {
    const ok = wc.getURL().startsWith(`http://127.0.0.1:${port}`);
    cb(ok && ['media', 'fullscreen', 'clipboard-sanitized-write'].includes(permission));
  });
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(`http://127.0.0.1:${port}`)) { e.preventDefault(); shell.openExternal(url); }
  });
  // file downloads (exports/backups): ask where to save
  session.defaultSession.on('will-download', (_e, item) => {
    item.setSaveDialogOptions({ defaultPath: path.join(app.getPath('documents'), item.getFilename()) });
  });

  const health = await waitForBackend();
  if (!health) {
    win.loadURL(splashHtml(`Engine failed to start. See logs in ${userData.replace(/\\/g, '/')}`));
    return;
  }
  if (health.db !== 'ok') {
    dialog.showMessageBox(win, {
      type: 'warning', title: 'MongoDB not running',
      message: 'FaceAttend could not connect to MongoDB at mongodb://127.0.0.1:27017.\n\nInstall MongoDB Community Server and make sure the "MongoDB" Windows service is running, then restart FaceAttend.',
    });
  }
  win.loadURL(`http://127.0.0.1:${port}/`);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(async () => {
    port = await freePort();
    startBackend();
    await createWindow();
    globalShortcut.register('CommandOrControl+Shift+K', toggleKiosk);
  });
}

function stopBackend() {
  quitting = true;
  if (backend) {
    try {
      if (process.platform === 'win32') spawn('taskkill', ['/pid', String(backend.pid), '/T', '/F']);
      else backend.kill();
    } catch (_) {}
  }
}

app.on('before-quit', stopBackend);
app.on('window-all-closed', () => { stopBackend(); app.quit(); });
app.on('will-quit', () => globalShortcut.unregisterAll());
