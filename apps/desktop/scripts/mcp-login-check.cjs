/* eslint-disable */
// Pulsa el botón «Iniciar sesión» de la tarjeta MCP real (SettingsView) contra un
// servidor L.U.N.E.S. temporal con un MCP remoto OAuth fixture.
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

app.setPath('userData', path.join(os.tmpdir(), `lunes-mcp-login-check-${process.pid}`));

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

  let openedURL = '';
  let callbackStatus = 0;
  // Hace de navegador: intercepta window.open y sigue el redirect OAuth.
  win.webContents.setWindowOpenHandler(({ url }) => {
    openedURL = url;
    fetch(url, { redirect: 'follow' })
      .then(async (res) => {
        callbackStatus = res.status;
        await res.text();
      })
      .catch(() => {});
    return { action: 'deny' };
  });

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
    await delay(300);
    let phase = '';
    const connectStart = Date.now();
    while (Date.now() - connectStart < 25000) {
      phase = await js(`document.querySelector('.titlebar-status')?.textContent?.trim() ?? ''`);
      if (/En vivo|Conectado/i.test(phase)) break;
      await delay(300);
    }
    const demo = await js(`Boolean(document.querySelector('.demo-badge'))`);
    check('conecta al servidor temporal sin demo', !demo && /En vivo|Conectado/i.test(phase), `status="${phase}"`);

    await js(`window.__lunesNavigate('settings'); true;`);
    let cardInfo;
    const cardDeadline = Date.now() + 15000;
    while (Date.now() < cardDeadline) {
      cardInfo = await js(`(() => {
        const rows = [...document.querySelectorAll('.mcp-server')];
        const row = rows.find((r) => r.innerText.includes('remoto'));
        return row ? { text: row.innerText.replace(/\\s+/g, ' ').trim(), hasButton: Boolean([...row.querySelectorAll('button')].find((b) => b.innerText.includes('Iniciar sesión'))) } : null;
      })()`);
      if (cardInfo) break;
      await delay(300);
    }
    check('tarjeta MCP remoto con estado needs-auth', Boolean(cardInfo && cardInfo.text.includes('REQUIERE INICIO DE SESIÓN')), cardInfo?.text?.slice(0, 90));
    check('botón "Iniciar sesión" visible', Boolean(cardInfo && cardInfo.hasButton));

    // Pulsa el botón real.
    const clicked = await js(`(() => {
      const rows = [...document.querySelectorAll('.mcp-server')];
      const row = rows.find((r) => r.innerText.includes('remoto'));
      const button = row ? [...row.querySelectorAll('button')].find((b) => b.innerText.includes('Iniciar sesión')) : null;
      if (!button) return false;
      button.click();
      return true;
    })()`);
    check('click en "Iniciar sesión"', clicked === true);

    // Espera a que la UI se actualice a conectado (polling 2.5 s de SettingsView).
    const pollStart = Date.now();
    let connectedText = '';
    while (Date.now() - pollStart < 40000) {
      const text = await js(`(() => { const rows = [...document.querySelectorAll('.mcp-server')]; const row = rows.find((r) => r.innerText.includes('remoto')); return row ? row.innerText.replace(/\\s+/g, ' ').trim() : ''; })()`);
      if (/CONECTADO/i.test(text)) {
        connectedText = text;
        break;
      }
      await delay(500);
    }
    check('window.open recibió la URL de autorización', openedURL.includes('code_challenge='), openedURL.slice(0, 80));
    check('callback OAuth respondió 200', callbackStatus === 200, `status=${callbackStatus}`);
    check('la tarjeta MCP pasa a CONECTADO en vivo', Boolean(connectedText), connectedText.slice(0, 120));
    check('la tarjeta muestra 1 herramienta', connectedText.includes('1 herramienta'), connectedText.slice(0, 160));

    const mcp = await (await fetch(`${serverURL}/api/mcp`)).json();
    const remoto = mcp.find((s) => s.name === 'remoto');
    check('servidor /api/mcp remoto connected con ping', remoto?.status === 'connected' && remoto?.tools?.includes('ping'), JSON.stringify(remoto));
    const tools = await (await fetch(`${serverURL}/api/tools`)).json();
    check('herramienta mcp_remoto_ping registrada', tools.some((t) => t.id === 'mcp_remoto_ping'));

    const image = await win.webContents.capturePage();
    fs.writeFileSync(path.join(root, 'screenshots', 'mcp-login-before.png'), image.toPNG());
    await js(`(() => { const mcp = document.querySelector('.settings-card-mcp'); if (mcp) mcp.scrollIntoView({ block: 'start' }); return true; })()`);
    await delay(600);
    const imageAfter = await win.webContents.capturePage();
    fs.writeFileSync(path.join(root, 'screenshots', 'mcp-login-live.png'), imageAfter.toPNG());

    const failed = results.filter((entry) => !entry.ok).length;
    console.log(`mcp-login-check: ${results.length - failed}/${results.length} OK`);
    if (failed) process.exitCode = 1;
  } catch (error) {
    console.error('[mcp-login-check] error', error);
    process.exitCode = 1;
  } finally {
    app.quit();
    // Garantiza la salida del proceso de prueba aunque quede un SSE abierto.
    setTimeout(() => process.exit(process.exitCode ?? 0), 1200);
  }
});
