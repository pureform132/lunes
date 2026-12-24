/* eslint-disable */
// Verifica navegación por teclado y reduced motion en la app compilada (modo demo).
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const os = require('node:os');
app.setPath('userData', path.join(os.tmpdir(), `lunes-a11y-check-${process.pid}`));

const root = path.join(__dirname, '..');
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` · ${detail}` : ''}`);
};

app.whenReady().then(async () => {
  ipcMain.handle('lunes:window:isMaximized', () => false);
  ipcMain.handle('lunes:window:minimize', () => {});
  ipcMain.handle('lunes:window:maximize', () => {});
  ipcMain.handle('lunes:window:close', () => {});
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    show: false,
    frame: false,
    webPreferences: {
      preload: path.join(root, 'dist-electron', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  try {
    await win.loadFile(path.join(root, 'dist', 'index.html'), { query: { demo: '1', theme: 'light' } });
    const started = Date.now();
    while (Date.now() - started < 20000) {
      if (await win.webContents.executeJavaScript('Boolean(window.__lunesNavigate)')) break;
      await delay(200);
    }
    await delay(500);

    // Navegación por teclado: Ctrl+3 debe llevar a Kanban.
    await win.webContents.executeJavaScript(
      `window.dispatchEvent(new KeyboardEvent('keydown', { key: '3', ctrlKey: true, bubbles: true })); true;`,
    );
    await delay(300);
    const title = await win.webContents.executeJavaScript(
      `document.querySelector('.titlebar-view')?.textContent ?? ''`,
    );
    check('Ctrl+3 navega a Kanban', title === 'Kanban', `titlebar="${title}"`);

    // Foco visible: los controles declarativos conservan outline.
    const focusRule = await win.webContents.executeJavaScript(
      `[...document.styleSheets].flatMap((s) => { try { return [...s.cssRules] } catch { return [] } }).some((r) => String(r.selectorText || '').includes(':focus-visible'))`,
    );
    check('regla :focus-visible presente', focusRule === true);

    // Reduced motion: persistir el ajuste y recargar.
    await win.webContents.executeJavaScript(
      `(() => { const key = 'lunes.settings.v1'; const current = JSON.parse(localStorage.getItem(key) || '{}'); localStorage.setItem(key, JSON.stringify({ ...current, reducedMotion: true })); return true; })()`,
    );
    await win.reload();
    await delay(1500);
    const motion = await win.webContents.executeJavaScript(
      `document.documentElement.dataset.motion ?? document.querySelector('.app-shell')?.dataset.motion ?? ''`,
    );
    check('reduced motion aplicado', motion === 'reduced', `data-motion="${motion}"`);

    const failed = results.filter((entry) => !entry.ok).length;
    console.log(`a11y-check: ${results.length - failed}/${results.length} OK`);
    if (failed) process.exitCode = 1;
  } catch (error) {
    console.error('[a11y-check] error', error);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
});
