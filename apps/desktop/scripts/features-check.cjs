/* eslint-disable */
// Comprueba en la app de escritorio (contra el servidor real, solo lectura):
//   - Ajustes → Claves API (lista de proveedores y estados, sin guardar nada)
//   - Permisos → selector de los 3 modos (sin cambiar el modo)
//   - Chat → popover de "@" con TODAS las skills del servidor
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const os = require('node:os');

app.setPath('userData', path.join(os.tmpdir(), `lunes-features-check-${process.pid}`));

const root = path.join(__dirname, '..');
const serverURL = process.env.LUNES_SERVER_URL || 'http://127.0.0.1:4096';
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
      await delay(250);
    }
    const connectStart = Date.now();
    while (Date.now() - connectStart < 25000) {
      const phase = await js(`document.querySelector('.titlebar-status')?.textContent?.trim() ?? ''`);
      if (/En vivo|Conectado/i.test(phase)) break;
      await delay(300);
    }

    // Ajustes → Claves API
    await js(`window.__lunesNavigate('settings')`);
    await delay(1500);
    const settings = await js(`document.querySelector('.settings-view')?.innerText ?? ''`);
    check(
      'Ajustes muestra la tarjeta «Claves API» con SubQ, NVIDIA y Google',
      settings.includes('Claves API') && settings.includes('SubQ') && settings.includes('NVIDIA') && settings.includes('Google') && settings.includes('configurada'),
      `longitud=${settings.length}`,
    );
    check(
      'Claves API indica variable de entorno y secrets.json',
      settings.includes('SUBQ1_API_KEY') && settings.includes('secrets.json'),
    );
    check('Claves API tiene campos enmascarados y botones Guardar', (await js(`document.querySelectorAll('.api-key-row input[type="password"]').length`)) >= 3 && (await js(`document.querySelectorAll('.api-key-row button').length`)) >= 3);

    // Permisos → 3 modos
    await js(`window.__lunesNavigate('permissions')`);
    await delay(1500);
    const permissions = await js(`document.querySelector('.permissions-view')?.innerText ?? ''`);
    check(
      'Permisos muestra los 3 modos y marca el activo',
      permissions.includes('Modo de permisos') &&
        permissions.includes('Preguntar siempre') &&
        permissions.includes('Intermedio (solo los peligrosos)') &&
        permissions.includes('Completos'),
      permissions.split('\n').slice(0, 4).join(' | ').slice(0, 140),
    );
    const activeModes = await js(`[...document.querySelectorAll('.permission-mode.is-active')].map((el) => el.innerText.replace(/\\s+/g, ' ').trim())`);
    let expectedModeLabel = '';
    try {
      const modeInfo = await (await fetch(`${serverURL}/api/permissions/mode`)).json();
      expectedModeLabel = (modeInfo.modes || []).find((entry) => entry.id === modeInfo.mode)?.label || modeInfo.mode || '';
    } catch {
      expectedModeLabel = '';
    }
    check(
      'el modo activo de la configuración está marcado en el selector',
      Array.isArray(activeModes) && activeModes.length === 1 && (!expectedModeLabel || activeModes[0].includes(expectedModeLabel)),
      JSON.stringify(activeModes).slice(0, 120),
    );

    // Chat → popover de @ con todas las skills
    await js(`window.__lunesNavigate('chat')`);
    await delay(1500);
    await js(`(() => {
      const el = document.querySelector('.composer-input');
      if (!el) return false;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
      setter.call(el, '@');
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await delay(600);
    const mentionText = await js(`document.querySelector('#composer-mention-list')?.innerText ?? ''`);
    const mentionItems = await js(`document.querySelectorAll('#composer-mention-list .command-item').length`);
    check('escribir «@» abre el selector de skills con todas las skills', mentionItems > 10 && /skills \(@/i.test(mentionText), `${mentionItems} skills`);
    await js(`(() => {
      const el = document.querySelector('.composer-input');
      if (!el) return false;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
      setter.call(el, '@swift');
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await delay(500);
    const filteredText = await js(`document.querySelector('#composer-mention-list')?.innerText ?? ''`);
    check('filtrar «@swift» encuentra write-swift', filteredText.includes('write-swift'), filteredText.replace(/\s+/g, ' ').slice(0, 100));
    await js(`(() => {
      const el = document.querySelector('.composer-input');
      if (!el) return false;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
      setter.call(el, '');
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await delay(300);
    const mentionGone = await js(`document.querySelector('#composer-mention-list') === null`);
    check('al borrar el texto el selector de @ se cierra', mentionGone);

    // Controles nuevos: selector de modelos, effort, Build/Plan y pestañas con ✕
    const toolbar = await js(`document.querySelector('.chat-toolbar-group')?.innerText ?? ''`);
    check(
      'la barra del chat tiene Build/Plan, selector de modelos y selector de effort',
      /Build/i.test(toolbar) && /Plan/i.test(toolbar) && (await js(`Boolean(document.querySelector('.model-picker-button'))`)) && (await js(`Boolean(document.querySelector('.effort-button'))`)) && /Esfuerzo/i.test(toolbar),
      toolbar.replace(/\s+/g, ' ').slice(0, 140),
    );
    await js(`document.querySelector('.model-picker-button').click()`);
    await delay(400);
    const providerGroups = await js(`[...document.querySelectorAll('.model-picker-group-name')].map((el) => el.innerText.replace(/\\s+/g, ' ').trim())`);
    check(
      'el selector de modelos del escritorio agrupa por proveedor (NVIDIA, SubQ, SubQ 2, Google)',
      Array.isArray(providerGroups) &&
        providerGroups.some((g) => /nvidia/i.test(g)) &&
        providerGroups.some((g) => /subq/i.test(g)) &&
        providerGroups.some((g) => /subq 2/i.test(g)) &&
        providerGroups.some((g) => /google/i.test(g)),
      JSON.stringify(providerGroups),
    );
    await js(`(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; })()`);
    await delay(200);
    await js(`document.querySelector('.effort-button').click()`);
    await delay(300);
    const effortOptions = await js(`document.querySelectorAll('.effort-option').length`);
    check('el selector de effort del escritorio ofrece por defecto + 5 niveles', effortOptions === 6, `${effortOptions} opciones`);
    const workdirInfo = await js(
      `({ btn: Boolean(document.querySelector('.workdir-btn')), name: document.querySelector('.workdir-name')?.innerText ?? '', title: document.querySelector('.workdir-btn')?.getAttribute('title') ?? '' })`,
    );
    check(
      'la barra superior muestra el directorio de trabajo (selector persistido)',
      workdirInfo.btn && workdirInfo.name.length > 0,
      JSON.stringify(workdirInfo),
    );
    await js(`(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; })()`);
    await delay(200);
    const tabInfo = await js(`({ tabs: document.querySelectorAll('.chat-tab').length, closes: document.querySelectorAll('.chat-tab .chat-tab-close').length })`);
    check('la barra de chats de arriba muestra pestañas con botón ✕', tabInfo.tabs > 0 && tabInfo.closes === tabInfo.tabs, JSON.stringify(tabInfo));

    const failed = results.filter((entry) => !entry.ok).length;
    console.log(`features-check: ${results.length - failed}/${results.length} OK`);
    if (failed) process.exitCode = 1;
  } catch (error) {
    console.error('[features-check] error', error);
    process.exitCode = 1;
  } finally {
    app.quit();
    setTimeout(() => process.exit(process.exitCode ?? 0), 1200);
  }
});
