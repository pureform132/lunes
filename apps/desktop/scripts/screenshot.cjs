/* eslint-disable */
// Arranca la app compilada en modo demo y captura cada vista en screenshots/.
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const root = path.join(__dirname, '..');
const theme = process.env.LUNES_SHOT_THEME === 'dark' ? 'dark' : 'light';
const outDir = theme === 'dark' ? path.join(root, 'screenshots', 'dark') : path.join(root, 'screenshots');
const views = ['chat', 'sessions', 'kanban', 'memory', 'skills', 'models', 'permissions', 'settings'];
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForReady(win, timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const ready = await win.webContents.executeJavaScript('Boolean(window.__lunesNavigate)');
    if (ready) return;
    await delay(200);
  }
  throw new Error('La interfaz no terminó de montar');
}

async function waitForCondition(win, expression, timeoutMs = 6000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      if (await win.webContents.executeJavaScript(expression)) return true;
    } catch {
      // la vista puede estar montándose
    }
    await delay(120);
  }
  return false;
}

app.whenReady().then(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  ipcMain.handle('lunes:window:isMaximized', () => false);
  ipcMain.handle('lunes:window:minimize', () => {});
  ipcMain.handle('lunes:window:maximize', () => {});
  ipcMain.handle('lunes:window:close', () => {});
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    show: true,
    frame: false,
    backgroundColor: theme === 'dark' ? '#120d14' : '#f3ebdc',
    webPreferences: {
      preload: path.join(root, 'dist-electron', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  try {
    await win.loadFile(path.join(root, 'dist', 'index.html'), { query: { demo: '1', theme } });
    await waitForReady(win);
    await delay(600);

    const navigate = async (view) => {
      await win.webContents.executeJavaScript(
        `window.__lunesNavigate(${JSON.stringify(view)}); true;`,
      );
    };
    const capture = async (name) => {
      const image = await win.webContents.capturePage();
      fs.writeFileSync(path.join(outDir, `${name}.png`), image.toPNG());
      console.log(`[screenshot] ${name}.png`);
    };

    for (const view of views) {
      await navigate(view);
      await delay(900);
      await waitForCondition(win, `!document.querySelector('.chat-loading, .skeleton')`);
      await delay(350);
      await capture(view);
      if (view === 'settings') {
        await win.webContents.executeJavaScript(
          `(() => { const el = document.querySelector('.view'); if (el) el.scrollTop = el.scrollHeight; return true; })()`,
        );
        await delay(700);
        await capture('settings-bottom');
      }
    }

    // Detalle lateral del Kanban
    await navigate('kanban');
    await delay(1000);
    await win.webContents.executeJavaScript(
      `document.querySelector('.kanban-card')?.click(); true;`,
    );
    await delay(700);
    await capture('kanban-detail');

    // Menú desplegable de comandos y skills (empieza por «/»)
    await navigate('chat');
    await delay(900);
    await win.webContents.executeJavaScript(`(() => {
      const el = document.querySelector('.composer-input');
      if (!el) return false;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
      setter.call(el, '/');
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.focus();
      return true;
    })()`);
    await delay(500);
    await capture('chat-commands');

    // Chat con streaming simulado del modo demo (remontar la vista para partir limpio)
    await navigate('sessions');
    await delay(200);
    await navigate('chat');
    await delay(1100);
    await win.webContents.executeJavaScript(`(() => {
      const el = document.querySelector('.composer-input');
      if (!el) return false;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
      setter.call(el, 'Resume el estado del workspace en tres puntos.');
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await delay(200);
    await win.webContents.executeJavaScript(
      `document.querySelector('.composer-actions .btn')?.click(); true;`,
    );
    await delay(1100);
    await capture('chat-streaming');
  } catch (error) {
    console.error('[screenshot] error', error);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
});
