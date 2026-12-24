/* eslint-disable */
// Prueba el adjuntado de imágenes: clic en "Adjuntar imagen" (diálogo stubbeado),
// chip visible, envío del prompt y llegada del archivo al servidor.
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

app.setPath('userData', path.join(os.tmpdir(), `lunes-attach-check-${process.pid}`));

const root = path.join(__dirname, '..');
const serverURL = process.env.LUNES_TEST_SERVER_URL;
const imagePath = process.env.LUNES_TEST_IMAGE;
const sessionID = process.env.LUNES_TEST_SESSION;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` · ${detail}` : ''}`);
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
  const { registerDialogIpc, registerHttpIpc, registerSseIpc, registerWindowIpc } = require(path.join(root, 'dist-electron', 'ipc.js'));
  registerWindowIpc(() => win);
  registerDialogIpc(() => win);
  registerHttpIpc();
  registerSseIpc();
  // Sustituye el diálogo nativo por una selección fija de archivos.
  ipcMain.removeHandler('lunes:dialog:pickImages');
  ipcMain.handle('lunes:dialog:pickImages', () => [imagePath]);

  const js = (code) => win.webContents.executeJavaScript(code);
  try {
    await win.loadFile(path.join(root, 'dist', 'index.html'), { query: { theme: 'dark' } });
    await js(`(() => { localStorage.setItem('lunes.settings.v1', JSON.stringify({ serverUrl: ${JSON.stringify(serverURL)}, token: '', reducedMotion: false, workdir: '', theme: 'dark' })); return true; })()`);
    await win.reload();
    const started = Date.now();
    while (Date.now() - started < 25000) {
      if (await js('Boolean(window.__lunesNavigate)')) break;
      await delay(250);
    }
    let phase = '';
    const connectStart = Date.now();
    while (Date.now() - connectStart < 25000) {
      phase = await js(`document.querySelector('.titlebar-status')?.textContent?.trim() ?? ''`);
      if (/En vivo|Conectado/i.test(phase)) break;
      await delay(300);
    }
    // Espera a que la sesión esté activa (composer habilitado).
    let enabled = false;
    for (let i = 0; i < 40 && !enabled; i++) {
      enabled = await js(`(() => { const el = document.querySelector('.composer-input'); return Boolean(el && !el.disabled); })()`);
      if (!enabled) await delay(300);
    }
    check('conecta sin demo y sesión activa', /En vivo|Conectado/i.test(phase) && enabled, `status="${phase}" inputEnabled=${enabled}`);

    const attachExists = await js(`Boolean(document.querySelector('button[aria-label="Adjuntar imagen"]'))`);
    check('botón "Adjuntar imagen" visible', attachExists);
    await js(`document.querySelector('button[aria-label="Adjuntar imagen"]').click(); true;`);

    let chipText = '';
    const chipStart = Date.now();
    while (Date.now() - chipStart < 5000) {
      chipText = await js(`document.querySelector('.composer-attachments')?.innerText ?? ''`);
      if (chipText.includes(path.basename(imagePath))) break;
      await delay(150);
    }
    check('chip de imagen adjunta visible', chipText.includes(path.basename(imagePath)), chipText.replace(/\s+/g, ' ').trim());

    // Escribe el prompt y envía.
    await js(`(() => {
      const el = document.querySelector('.composer-input');
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
      setter.call(el, 'mira esta imagen');
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await delay(200);
    await js(`document.querySelector('.composer-actions .btn').click(); true;`);

    let persisted = null;
    const sendStart = Date.now();
    while (Date.now() - sendStart < 30000) {
      const messages = await (await fetch(`${serverURL}/api/sessions/${sessionID}/messages`)).json();
      const userMessage = messages.find((m) => m.role === 'user' && m.parts?.some((p) => p.type === 'file'));
      if (userMessage) {
        persisted = userMessage;
        break;
      }
      await delay(500);
    }
    const filePart = persisted?.parts?.find((p) => p.type === 'file');
    check('mensaje persistido con parte file', Boolean(filePart), filePart ? JSON.stringify(filePart.path) : '');
    check('la ruta del archivo coincide', filePart && path.resolve(filePart.path) === path.resolve(imagePath), filePart?.path);

    // Espera la respuesta del proveedor.
    let answered = false;
    const waitStart = Date.now();
    while (Date.now() - waitStart < 20000) {
      const messages = await (await fetch(`${serverURL}/api/sessions/${sessionID}/messages`)).json();
      if (messages.some((m) => m.role === 'assistant' && m.parts?.some((p) => p.type === 'text' && p.text.includes('imagen recibida')))) {
        answered = true;
        break;
      }
      await delay(400);
    }
    check('el agente responde tras enviar la imagen', answered);
    await delay(600);
    const image = await win.webContents.capturePage();
    fs.writeFileSync(path.join(root, 'screenshots', 'attach-live.png'), image.toPNG());

    const failed = results.filter((entry) => !entry.ok).length;
    console.log(`attach-check: ${results.length - failed}/${results.length} OK`);
    if (failed) process.exitCode = 1;
  } catch (error) {
    console.error('[attach-check] error', error);
    process.exitCode = 1;
  } finally {
    app.quit();
    // Garantiza la salida del proceso de prueba aunque quede un SSE abierto.
    setTimeout(() => process.exit(process.exitCode ?? 0), 1200);
  }
});
