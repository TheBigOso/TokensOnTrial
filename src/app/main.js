'use strict';
const { app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, session, shell } = require('electron');
const path = require('path'), fs = require('fs'), { pathToFileURL } = require('url');
const { Core } = require('../core');

const UI = path.join(__dirname, 'ui'), ORIGIN = 'app://ui';
let win = null, core = null;
const prefsFile = () => path.join(app.getPath('userData'), 'prefs.json');
const prefs = () => { try { return JSON.parse(fs.readFileSync(prefsFile(), 'utf8')); } catch { return {}; } };

if (process.env.TOT_USER_DATA) app.setPath('userData', process.env.TOT_USER_DATA);
// The app promises to work offline. Chromium would otherwise fetch dictionaries
// and component updates in the background, so no host name is allowed to resolve.
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND');
app.commandLine.appendSwitch('no-proxy-server');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-background-networking');
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true } }]);

const newCore = dir => { core = new Core({ dir: dir || prefs().dir, historyDir: process.env.TOT_HISTORY }); };

// Only the app's own page may call these. File paths never come from the page:
// it sends the ids of trims that the core worked out itself.
const calls = {
  load: () => core.load(),
  project: (key, days) => core.project(String(key), Number(days) || 0),
  preview: ids => core.preview(ids.map(String)),
  apply: (ids, project) => core.apply(ids.map(String), String(project)),
  history: () => core.history.list().map(r => ({ id: r.id, at: r.at, titles: r.titles, tokens: r.tokens, undone: r.undone })),
  undo: id => { const r = core.history.undo(String(id)); return { blocked: r.blocked.map(f => path.basename(f)) }; },
  openCopies: async id => { const r = core.history.list().find(x => x.id === id); if (r) await shell.openPath(path.join(core.history.dir, r.id)); },
  chooseFolder: async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Choose your Claude Code folder', defaultPath: core.dir, properties: ['openDirectory', 'showHiddenFiles'] });
    if (r.canceled) return false;
    fs.writeFileSync(prefsFile(), JSON.stringify({ ...prefs(), dir: r.filePaths[0] }));
    newCore(r.filePaths[0]);
    return true;
  },
};
for (const [name, fn] of Object.entries(calls))
  ipcMain.handle(name, async (e, ...args) => {
    if (!e.senderFrame || e.senderFrame.origin !== ORIGIN) throw new Error('Blocked.');
    try { return { ok: await fn(...args) }; } catch (err) { return { error: err.message || String(err) }; }
  });

function open() {
  win = new BrowserWindow({ width: 980, height: 780, minWidth: 560, minHeight: 480, show: false, backgroundColor: '#ffffff', title: 'Tokens On Trial',
    ...(process.platform === 'linux' ? { icon: path.join(UI, 'icon.png') } : {}),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false } });
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => { win = null; });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.loadURL(ORIGIN + '/index.html');
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on('activate', () => { if (!win && app.isReady()) open(); });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.whenReady().then(() => {
    session.defaultSession.setSpellCheckerEnabled(false);
    if (process.platform !== 'darwin') session.defaultSession.setSpellCheckerLanguages([]);
    protocol.handle('app', req => {
      const u = new URL(req.url), f = path.join(UI, path.normalize(decodeURIComponent(u.pathname)));
      if (u.host !== 'ui' || !f.startsWith(UI + path.sep)) return new Response('Not found', { status: 404 });
      return net.fetch(pathToFileURL(f).toString());
    });
    session.defaultSession.setPermissionRequestHandler((_, __, done) => done(false));
    if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
    newCore();
    open();
  });
}
