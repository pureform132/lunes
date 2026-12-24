/* eslint-disable */
// Prueba en vivo: app sin modo demo contra el servidor L.U.N.E.S. real.
// Verifica conexión, popover de comandos, /help y un turno real con NVIDIA.
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

// Aísla el perfil de Electron para que localStorage no se cruce entre pruebas.
app.setPath('userData', path.join(os.tmpdir(), `lunes-live-check-${process.pid}`));

const root = path.join(__dirname, '..');
const serverURL = process.env.LUNES_SERVER_URL || 'http://127.0.0.1:4096';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` · ${detail}` : ''}`);
};
const waitForJs = async (win, code, predicate, timeoutMs = 10000) => {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = await win.webContents.executeJavaScript(code);
    if (predicate(value)) return value;
    await delay(150);
  }
  return null;
};

app.whenReady().then(async () => {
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
  const { registerHttpIpc, registerSseIpc, registerWindowIpc } = require(
    path.join(root, 'dist-electron', 'ipc.js'),
  );
  registerWindowIpc(() => win);
  registerHttpIpc();
  registerSseIpc();
  try {
    await win.loadFile(path.join(root, 'dist', 'index.html'), { query: { theme: 'dark' } });
    await win.webContents.executeJavaScript(
      `(() => { localStorage.setItem('lunes.settings.v1', JSON.stringify({ serverUrl: ${JSON.stringify(serverURL)}, token: '', reducedMotion: false, workdir: '', theme: 'dark' })); return true; })()`,
    );
    await win.reload();
    const readyStart = Date.now();
    while (Date.now() - readyStart < 25000) {
      if (await win.webContents.executeJavaScript('Boolean(window.__lunesNavigate)')) break;
      await delay(250);
    }
    let phase = '';
    const connectStart = Date.now();
    while (Date.now() - connectStart < 25000) {
      phase = await win.webContents.executeJavaScript(
        `document.querySelector('.titlebar-status')?.textContent?.trim() ?? ''`,
      );
      if (/En vivo|Conectado/i.test(phase)) break;
      await delay(300);
    }
    await delay(300);
    const demoBadge = await win.webContents.executeJavaScript(`Boolean(document.querySelector('.demo-badge'))`);
    check('conecta sin modo demo', !demoBadge && /En vivo|Conectado/i.test(phase), `status="${phase}" demo=${demoBadge}`);

    const setDraft = (value) =>
      win.webContents.executeJavaScript(`(() => {
        const el = document.querySelector('.composer-input');
        if (!el) return false;
        const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
        setter.call(el, ${JSON.stringify(value)});
        el.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);

    // Popover de comandos y skills al escribir "/"
    await setDraft('/');
    await delay(400);
    const paletteText = await win.webContents.executeJavaScript(
      `document.querySelector('#composer-command-list')?.innerText ?? ''`,
    );
    check(
      'popover de comandos al escribir /',
      paletteText.includes('/help') && paletteText.includes('/compact'),
      paletteText.replace(/\s+/g, ' ').slice(0, 120),
    );

    // /help se ejecuta localmente y muestra un toast
    await setDraft('/help');
    await delay(300);
    await win.webContents.executeJavaScript(
      `document.querySelector('.composer-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true;`,
    );
    await delay(150);
    await win.webContents.executeJavaScript(
      `document.querySelector('.composer-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); true;`,
    );
    await delay(500);
    const helpText = await waitForJs(
      win,
      `document.querySelector('.modal-body')?.innerText ?? ''`,
      (text) => text.includes('/effort') && text.includes('/swarm'),
      10000,
    );
    check('/help muestra los comandos disponibles', Boolean(helpText), String(helpText ?? '').replace(/\s+/g, ' ').slice(0, 140));
    await win.webContents.executeJavaScript(`(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; })()`);
    await delay(400);

    // Turno real con el modelo NVIDIA (nonce único para evitar falsos positivos)
    const nonce = `VIVO-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
    const beforeCount = await win.webContents.executeJavaScript(`document.querySelectorAll('.msg-agent').length`);
    await setDraft(`Responde exactamente: ${nonce}`);
    await delay(200);
    await win.webContents.executeJavaScript(`document.querySelector('.composer-actions .btn')?.click(); true;`);

    let answered = false;
    let lastAgent = '';
    const waitStart = Date.now();
    while (Date.now() - waitStart < 240000) {
      const snapshot = await win.webContents.executeJavaScript(
        `(() => { const nodes = [...document.querySelectorAll('.msg-agent')]; return { count: nodes.length, last: nodes.length ? nodes[nodes.length - 1].innerText : '' }; })()`,
      );
      lastAgent = snapshot.last;
      if (snapshot.count > beforeCount && snapshot.last.includes(nonce)) {
        answered = true;
        break;
      }
      await delay(1000);
    }
    check('el agente responde en vivo', answered, `${Math.round((Date.now() - waitStart) / 1000)}s · nonce=${nonce} · último="${lastAgent.replace(/\s+/g, ' ').slice(0, 80)}"`);
    await delay(800);

    fs.mkdirSync(path.join(root, 'screenshots'), { recursive: true });
    const image = await win.webContents.capturePage();
    fs.writeFileSync(path.join(root, 'screenshots', 'live-chat.png'), image.toPNG());

    const failed = results.filter((entry) => !entry.ok).length;
    console.log(`live-check: ${results.length - failed}/${results.length} OK`);
    if (failed) process.exitCode = 1;
  } catch (error) {
    console.error('[live-check] error', error);
    process.exitCode = 1;
  } finally {
    app.quit();
    // Garantiza la salida del proceso de prueba aunque quede un SSE abierto.
    setTimeout(() => process.exit(process.exitCode ?? 0), 1200);
  }
});
