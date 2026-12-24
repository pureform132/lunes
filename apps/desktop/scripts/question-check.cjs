/* eslint-disable */
// Espera un evento question.request del servidor, responde desde el modal real y verifica el POST.
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

app.setPath('userData', path.join(os.tmpdir(), `lunes-question-check-${process.pid}`));

const root = path.join(__dirname, '..');
const serverURL = process.env.LUNES_TEST_SERVER_URL;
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
  const { registerHttpIpc, registerSseIpc, registerWindowIpc } = require(path.join(root, 'dist-electron', 'ipc.js'));
  registerWindowIpc(() => win);
  registerHttpIpc();
  registerSseIpc();
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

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
    const demo = await js(`Boolean(document.querySelector('.demo-badge'))`);
    check('conecta sin demo', !demo && /En vivo|Conectado/i.test(phase), `status="${phase}"`);

    // Avisa al orquestador para que lance la pregunta del agente.
    console.log('READY');

    let modalText = '';
    const waitStart = Date.now();
    while (Date.now() - waitStart < 20000) {
      modalText = await js(`document.querySelector('.modal')?.innerText ?? ''`);
      if (modalText.includes('L.U.N.E.S. pregunta')) break;
      await delay(250);
    }
    check('modal de pregunta visible', modalText.includes('L.U.N.E.S. pregunta'), modalText.replace(/\s+/g, ' ').slice(0, 90));
    check('muestra la pregunta y opciones', modalText.includes('¿Qué rama usamos?') && modalText.includes('main') && modalText.includes('dev'), modalText.replace(/\s+/g, ' ').slice(0, 120));

    // Selecciona la opción "dev" y pulsa Responder.
    const clickedOption = await js(`(() => {
      const buttons = [...document.querySelectorAll('.question-options button')];
      const target = buttons.find((b) => b.innerText.trim() === 'dev');
      if (!target) return false;
      target.click();
      return true;
    })()`);
    check('clic en la opción "dev"', clickedOption === true);
    await delay(300);
    const clickedAnswer = await js(`(() => {
      const buttons = [...document.querySelectorAll('.modal-footer button')];
      const target = buttons.find((b) => b.innerText.includes('Responder'));
      if (!target || target.disabled) return false;
      target.click();
      return true;
    })()`);
    check('clic en Responder', clickedAnswer === true);

    const closeStart = Date.now();
    let closed = false;
    while (Date.now() - closeStart < 10000) {
      const visible = await js(`Boolean(document.querySelector('.modal'))`);
      if (!visible) {
        closed = true;
        break;
      }
      await delay(200);
    }
    check('el modal se cierra tras responder', closed);

    const image = await win.webContents.capturePage();
    fs.writeFileSync(path.join(root, 'screenshots', 'question-answered.png'), image.toPNG());

    const failed = results.filter((entry) => !entry.ok).length;
    console.log(`question-check: ${results.length - failed}/${results.length} OK`);
    if (failed) process.exitCode = 1;
  } catch (error) {
    console.error('[question-check] error', error);
    process.exitCode = 1;
  } finally {
    app.quit();
    // Garantiza la salida del proceso de prueba aunque quede un SSE abierto.
    setTimeout(() => process.exit(process.exitCode ?? 0), 1200);
  }
});
