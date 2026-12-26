// Opens the game window. Set GAME_CHECK=<file.json> to run an automated check: the page reports through
// window.__report, the result and any pictures are written next to that file, and the app closes.
const { app, BrowserWindow, protocol, net, ipcMain, session, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

// The game that people download knows no checks: nothing outside can make it write files or open other pages.
const TRY = !app.isPackaged, env = TRY ? process.env : {};
// An automated check may look at another build, such as the one for the web.
const ROOT = path.join(__dirname, '..', (env.GAME_CHECK && env.GAME_ROOT) || 'dist');
const CHECK = env.GAME_CHECK || '';
const QUERY = env.GAME_QUERY || '';

// Switches that would let another program look into the game or start something through it do nothing.
if (!TRY && process.argv.slice(1).some((a) => /^[-/]/.test(a))) app.exit(1);
// A check may ask for the small graphics chip instead, to see the game as a small computer shows it.
if (CHECK && env.GAME_WEAK) { app.commandLine.appendSwitch('force_low_power_gpu'); app.commandLine.appendSwitch('use-webgpu-power-preference', 'force-low-power'); } else app.commandLine.appendSwitch('force_high_performance_gpu');
// A check keeps its own settings, names and runs, so that those of the player are never touched.
if (CHECK) app.setPath('userData', path.join(path.dirname(CHECK), '..', 'profile'));
// The name and the film begin by themselves.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (CHECK) {
  // A check window may be covered by other windows; it must still draw at full speed.
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  if (env.GAME_NOVSYNC) {
    app.commandLine.appendSwitch('disable-gpu-vsync');
    app.commandLine.appendSwitch('disable-frame-rate-limit');
  }
}

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

app.whenReady().then(() => {
  protocol.handle('app', (req) => {
    let rel; try { const url = new URL(req.url); if (url.host !== 'game' || req.method !== 'GET') throw 0; rel = decodeURIComponent(url.pathname); } catch { return new Response('Not found', { status: 404 }); }
    const file = path.normalize(path.join(ROOT, rel === '/' ? 'index.html' : rel));
    if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });

  // Of all a page can ask for (camera, microphone, place, files …) the game needs only the mouse and the whole screen.
  const ALLOWED = new Set(['pointerLock', 'fullscreen']);
  session.defaultSession.setPermissionRequestHandler((_page, what, answer) => answer(ALLOWED.has(what)));
  session.defaultSession.setPermissionCheckHandler((_page, what) => ALLOWED.has(what));
  // It never downloads anything either.
  session.defaultSession.on('will-download', (e) => e.preventDefault());

  const win = new BrowserWindow({
    width: 1920,
    height: 1080,
    useContentSize: true,
    enableLargerThanScreen: true,
    fullscreen: !CHECK,
    frame: !CHECK,
    // A check must not take the keyboard or the mouse from the person at the computer.
    show: !CHECK, focusable: !CHECK,
    backgroundColor: '#020304',
    autoHideMenuBar: true,
    title: 'VOIDRUSH',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webviewTag: false,
      devTools: TRY,
      backgroundThrottling: !CHECK,
    },
  });
  win.setMenu(null);
  if (CHECK) { win.setIgnoreMouseEvents(true); win.showInactive(); }
  // Only the maker's own links open, and never inside the game.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^(https:\/\/(www\.)?linkedin\.com\/in\/[\w-]+\/?|mailto:[\w.+-]+@[\w.-]+)$/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  for (const way of ['will-navigate', 'will-frame-navigate', 'will-redirect', 'will-attach-webview']) win.webContents.on(way, (e) => e.preventDefault());
  ipcMain.on('quit', () => app.quit());

  if (CHECK) {
    const logs = [];
    const finish = (result) => {
      fs.writeFileSync(CHECK, JSON.stringify({ result, logs }, null, 1));
      app.exit(0);
    };
    win.webContents.on('console-message', (e) => logs.push(`${e.level}: ${e.message}`.slice(0, 600)));
    ipcMain.on('report', (_e, result) => finish(result));
    ipcMain.handle('shot', async (_e, name) => {
      const image = await win.webContents.capturePage();
      const safe = String(name).replace(/[^\w-]/g, '_');
      fs.writeFileSync(path.join(path.dirname(CHECK), `${safe}.jpg`), image.toJPEG(85));
    });
    ipcMain.handle('keep', (_e, name, bytes) => fs.writeFileSync(path.join(path.dirname(CHECK), String(name).replace(/[^\w.-]/g, '_')), bytes));
    // GAME_WATCH=<ms>: what the window shows from the very start, a picture every so many milliseconds.
    if (env.GAME_WATCH) { const from = Date.now(); let n = 0; (async function look() { try { const image = await win.webContents.capturePage(); if (!image.isEmpty()) fs.writeFileSync(path.join(path.dirname(CHECK), `f${String(n++).padStart(3, '0')}_${Date.now() - from}.jpg`), image.resize({ width: 480 }).toJPEG(80)); } catch { /* The window is closing. */ } setTimeout(look, Number(env.GAME_WATCH)); })(); }
    // GAME_KEYS=<ms>:<key>,…: presses keys, to try the menus.
    if (env.GAME_KEYS) win.webContents.on('did-finish-load', () => win.webContents.executeJavaScript("addEventListener('keydown',e=>console.log('key',e.code,Math.round(performance.now()),document.hasFocus(),document.activeElement?.outerHTML?.slice(0,80)),true);addEventListener('click',e=>console.log('click',Math.round(performance.now())),true);for(const n of ['playing','waiting','stalled','canplay','canplaythrough','loadstart','pause','error','ended'])document.addEventListener(n,e=>console.log(n,e.target.dataset?.src,Math.round(performance.now()),e.target.buffered?.length?e.target.buffered.end(0):-1),true)"));
    for (const k of (env.GAME_KEYS || '').split(',').filter(Boolean)) { const [at, key] = k.split(':'); setTimeout(() => { if (key.startsWith('to')) { win.webContents.executeJavaScript(`document.querySelector('#cinema video').currentTime=${key.slice(2)}`); return; } logs.push(`sent ${key} ${at}`); for (const type of ['keyDown', 'char', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: type === 'char' && key === 'Enter' ? '\r' : key }); }, Number(at)); }
    setTimeout(() => finish({ error: 'timed out' }), Number(env.GAME_TIMEOUT || 60) * 1000);
  }
  // GAME_URL=<address>: checks the game as it is served in the web.
  win.loadURL(`${(CHECK && env.GAME_URL) || 'app://game/'}${QUERY ? '?' + QUERY : ''}`);
});

app.on('window-all-closed', () => app.quit());
