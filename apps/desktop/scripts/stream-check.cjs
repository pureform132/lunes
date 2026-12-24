/* eslint-disable */
// Verifica en vivo que la UI de escritorio muestra texto, razonamiento y tools
// mientras el turno está en curso (antes de session.done).
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const os = require('node:os');

app.setPath('userData', path.join(os.tmpdir(), `lunes-stream-check-${process.pid}`));
const root = path.join(__dirname, '..');
const serverURL = process.env.LUNES_TEST_SERVER_URL || 'http://127.0.0.1:4096';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` · ${detail}` : ''}`);
};

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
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
  const js = (code) => win.webContents.executeJavaScript(code);
  try {
    await win.loadFile(path.join(root, 'dist', 'index.html'), { query: { theme: 'dark' } });
    await js(`(() => { localStorage.setItem('lunes.settings.v1', JSON.stringify({ serverUrl: ${JSON.stringify(serverURL)}, token: '', reducedMotion: false, workdir: '', theme: 'dark' })); return true; })()`);
    await win.reload();
    const readyStart = Date.now();
    while (Date.now() - readyStart < 25000) {
      if (await js('Boolean(window.__lunesNavigate)')) break;
      await delay(100);
    }
    const connectStart = Date.now();
    while (Date.now() - connectStart < 25000) {
      const phase = await js(`document.querySelector('.titlebar-status')?.textContent?.trim() ?? ''`);
      if (/En vivo|Conectado/i.test(phase)) break;
      await delay(150);
    }
    await delay(400);
    const clicked = await js(`(() => { const btn = document.querySelector('.chat-hero button'); if (!btn) return null; btn.click(); return btn.innerText; })()`);
    check('hay botón «Nueva conversación» en el hero', Boolean(clicked), JSON.stringify(clicked));
    const enableStart = Date.now();
    while (Date.now() - enableStart < 10000) {
      const enabled = await js(`Boolean(document.querySelector('.composer-input') && !document.querySelector('.composer-input').disabled)`);
      if (enabled) break;
      await delay(100);
    }
    await js(`(() => { const el = document.querySelector('.composer-input'); const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set; setter.call(el, 'Crea vivo.txt'); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await delay(200);
    const sent = await js(`(() => { const btn = [...document.querySelectorAll('.composer-actions button')].find((b) => /Enviar/i.test(b.innerText)); if (!btn || btn.disabled) return false; btn.click(); return true; })()`);
    check('se envía el prompt', sent);

    const observations = {
      cursor: false,
      liveText: false,
      liveTool: false,
      liveToolCompleted: false,
      liveReasoning: false,
      finalText: false,
      liveTextBeforeDone: false,
      liveToolBeforeDone: false,
      sawDone: false,
      toolText: '',
    };
    const started = Date.now();
    while (Date.now() - started < 25000) {
      const snap = await js(`(() => {
        const agent = [...document.querySelectorAll('.msg-agent')];
        const live = agent[agent.length - 1];
        const text = live ? live.innerText.replace(/\\s+/g, ' ') : '';
        return {
          cursor: Boolean(document.querySelector('.stream-cursor')),
          liveText: text,
          tool: document.querySelectorAll('.tool-card').length,
          toolText: [...document.querySelectorAll('.tool-card')].map((n) => n.innerText.replace(/\\s+/g, ' ')).join(' || '),
          reasoning: text.includes('Razonamiento') || text.includes('Pensando'),
          final: [...document.querySelectorAll('.msg-agent')].some((n) => n.innerText.includes('Listo: archivo creado.')),
        };
      })()`);
      if (snap.cursor) observations.cursor = true;
      if (snap.cursor && /Voy a/.test(snap.liveText)) {
        observations.liveText = true;
        observations.liveTextBeforeDone = true;
      }
      if (snap.cursor && /crear el archivo\./.test(snap.liveText)) observations.liveText = true;
      if (snap.reasoning) observations.liveReasoning = true;
      if (snap.tool > 0) {
        observations.liveTool = true;
        observations.toolText = snap.toolText.slice(0, 220);
        if (snap.cursor) observations.liveToolBeforeDone = true;
        if (snap.cursor && /write/i.test(snap.toolText) && /Completado|completado|Listo/.test(snap.toolText)) {
          observations.liveToolCompleted = true;
        }
      }
      if (snap.final) {
        observations.finalText = true;
        observations.sawDone = !snap.cursor;
        if (!snap.cursor) break;
      }
      await delay(100);
    }
    const detail = JSON.stringify(observations);
    check('se ve el razonamiento en vivo', observations.liveReasoning, detail);
    check('se ve el texto del asistente en vivo antes de terminar', observations.liveTextBeforeDone, detail);
    check('se ve la tool ejecutada en vivo antes de terminar', observations.liveToolBeforeDone && observations.liveToolCompleted, detail);
    check('la respuesta final aparece al completar', observations.finalText && observations.sawDone, detail);
    check('el cursor de stream desaparece al completar', !observations.cursor || observations.sawDone, detail);
    const failed = results.filter((entry) => !entry.ok).length;
    console.log(`stream-check: ${results.length - failed}/${results.length} OK`);
    if (failed) process.exitCode = 1;
  } catch (error) {
    console.error('[stream-check] error', error);
    process.exitCode = 1;
  } finally {
    setTimeout(() => app.exit(process.exitCode ?? 0), 500);
  }
});
