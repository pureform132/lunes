/* eslint-disable */
// E2E de la app de escritorio contra un servidor temporal con proveedor lento:
// selector de modelos agrupado por proveedor, effort, Build/Plan, comandos
// slash del servidor, pestañas con ✕, dos conversaciones a la vez y borrar
// conversación desde la barra lateral.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

app.setPath('userData', path.join(os.tmpdir(), `lunes-commands-check-${process.pid}`));

const root = path.join(__dirname, '..');
const serverURL = process.env.LUNES_TEST_SERVER_URL || 'http://127.0.0.1:4096';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` · ${detail}` : ''}`);
};
const api = async (apiPath, init) => {
  const res = await fetch(`${serverURL}${apiPath}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};
const apiJson = (apiPath, method, body) =>
  api(apiPath, { method, body: body === undefined ? undefined : JSON.stringify(body) });

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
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
  const js = (code) => win.webContents.executeJavaScript(code);
  const setValue = (selector, value) =>
    js(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
  const setDraft = (value) => setValue('.composer-input', value);
  const pressKey = (key) =>
    js(`(() => {
      const el = document.querySelector('.composer-input');
      if (!el) return false;
      el.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true }));
      return true;
    })()`);
  const pressDocumentKey = (key) =>
    js(`(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true })); return true; })()`);
  const waitFor = async (fn, timeoutMs, label) => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      try {
        const value = await fn();
        if (value) return value;
      } catch {
        // reintentar
      }
      await delay(120);
    }
    console.log(`(timeout esperando ${label})`);
    return null;
  };
  const composerEnabled = () =>
    js(`Boolean(document.querySelector('.composer-input') && !document.querySelector('.composer-input').disabled)`);
  const runSlash = async (text) => {
    await setDraft(text);
    await delay(160);
    await pressKey('Enter');
  };
  const closeModal = async () => {
    await pressDocumentKey('Escape');
    await waitFor(() => js(`document.querySelector('.modal') === null`), 4000, 'cerrar modal');
    await delay(120);
  };
  const toastText = () => js(`document.querySelector('.toasts')?.innerText ?? ''`);
  const transcriptText = () => js(`document.querySelector('.transcript')?.innerText ?? ''`);

  try {
    await win.loadFile(path.join(root, 'dist', 'index.html'), { query: { theme: 'dark' } });
    await js(
      `(() => { localStorage.setItem('lunes.settings.v1', JSON.stringify({ serverUrl: ${JSON.stringify(serverURL)}, token: '', reducedMotion: false, workdir: '', theme: 'dark' })); return true; })()`,
    );
    await win.reload();
    const readyStart = Date.now();
    while (Date.now() - readyStart < 25000) {
      if (await js('Boolean(window.__lunesNavigate)')) break;
      await delay(150);
    }
    const connectStart = Date.now();
    while (Date.now() - connectStart < 25000) {
      const phase = await js(`document.querySelector('.titlebar-status')?.textContent?.trim() ?? ''`);
      if (/En vivo|Conectado/i.test(phase)) break;
      await delay(200);
    }
    await delay(300);

    // ── 1. Paleta «/» con comandos internos ──────────────────────────────
    await setDraft('/');
    await delay(400);
    const paletteText = await js(`document.querySelector('#composer-command-list')?.innerText ?? ''`);
    check(
      'el popover «/» incluye los comandos internos (/effort, /swarm, /plan, /undo, /models, /help)',
      ['/effort', '/swarm', '/plan', '/undo', '/models', '/help'].every((name) => paletteText.includes(name)),
      `${paletteText.split('\n').length} líneas`,
    );
    await setDraft('');
    await delay(200);

    // ── 2. Primera conversación desde el hero ─────────────────────────────
    await waitFor(() => js(`Boolean(document.querySelector('.chat-hero button'))`), 10000, 'hero');
    await js(`document.querySelector('.chat-hero button').click()`);
    const firstReady = await waitFor(async () => (await composerEnabled()) && (await api('/api/sessions')).length >= 1, 12000, 'sesión inicial');
    check('se crea una conversación desde el hero', Boolean(firstReady));
    const sessions0 = await api('/api/sessions');
    const sessionA = sessions0[0].id;

    // ── 3. Selector de modelos agrupado por proveedor ─────────────────────
    await delay(600);
    const pickerBtn = await js(`document.querySelector('.model-picker-button')?.innerText ?? ''`);
    check('el botón del selector de modelos muestra proveedor y modelo activos', /mock uno/i.test(pickerBtn) && /mock 1/i.test(pickerBtn), pickerBtn.replace(/\s+/g, ' ').trim());
    await js(`document.querySelector('.model-picker-button').click()`);
    await delay(350);
    const groups = await js(`[...document.querySelectorAll('.model-picker-group')].map((g) => (g.querySelector('.model-picker-group-name')?.innerText ?? '').trim())`);
    check(
      'el selector agrupa los modelos por proveedor (Mock Uno y Alternativa)',
      Array.isArray(groups) && groups.length === 2 && groups.some((g) => /mock uno/i.test(g)) && groups.some((g) => /alternativa/i.test(g)),
      JSON.stringify(groups),
    );
    const optionNames = await js(`[...document.querySelectorAll('.model-option')].map((b) => b.innerText.replace(/\\s+/g, ' ').trim())`);
    check('cada grupo muestra sus modelos con contexto', optionNames.length === 2 && optionNames.some((o) => o.includes('Mock 1') && o.includes('ctx')) && optionNames.some((o) => o.includes('Alt 1')), optionNames.join(' || ').slice(0, 140));
    await setValue('.model-picker-search input', 'alt');
    await delay(300);
    const filteredGroups = await js(`[...document.querySelectorAll('.model-picker-group')].map((g) => g.innerText.replace(/\\s+/g, ' ').trim())`);
    check('el buscador del selector filtra por proveedor/modelo', filteredGroups.length === 1 && filteredGroups[0].includes('Alt 1') && /alternativa/i.test(filteredGroups[0]), JSON.stringify(filteredGroups).slice(0, 120));
    await js(`(() => { const btn = [...document.querySelectorAll('.model-option')].find((b) => b.innerText.includes('Alt 1')); if (!btn) return false; btn.click(); return true; })()`);
    const altActive = await waitFor(async () => {
      const info = await api('/api/info');
      return info.provider === 'alt' && info.model.id === 'alt-1';
    }, 12000, 'cambio a Alt 1');
    check('elegir un modelo en el selector lo activa en el servidor', Boolean(altActive));
    await delay(700);
    const pickerBtnAlt = await js(`document.querySelector('.model-picker-button')?.innerText ?? ''`);
    check('el botón del selector refleja el modelo activo (Alternativa · Alt 1)', /alternativa/i.test(pickerBtnAlt) && /Alt 1/.test(pickerBtnAlt), pickerBtnAlt.replace(/\s+/g, ' ').trim());
    await js(`document.querySelector('.model-picker-button').click()`);
    await delay(300);
    await js(`(() => { const btn = [...document.querySelectorAll('.model-option')].find((b) => b.innerText.includes('Mock 1')); if (!btn) return false; btn.click(); return true; })()`);
    const mockActive = await waitFor(async () => {
      const info = await api('/api/info');
      return info.provider === 'mock' && info.model.id === 'mock-1';
    }, 12000, 'vuelta a Mock 1');
    check('se puede volver al modelo original desde el selector', Boolean(mockActive));
    await delay(500);

    // ── 4. Botón / selector de effort ──────────────────────────────────────
    await js(`document.querySelector('.effort-button').click()`);
    await delay(300);
    const effortOptions = await js(`[...document.querySelectorAll('.effort-option')].map((b) => b.innerText.replace(/\\s+/g, ' ').trim())`);
    check(
      'el selector de effort ofrece Por defecto + los 5 niveles',
      effortOptions.length === 6 && effortOptions[0].includes('Por defecto') && effortOptions.some((o) => o.includes('Mínimo')) && effortOptions.some((o) => o.includes('Máximo')),
      `${effortOptions.length} opciones`,
    );
    await js(`(() => { const btn = [...document.querySelectorAll('.effort-option')].find((b) => b.innerText.includes('Alto')); if (!btn) return false; btn.click(); return true; })()`);
    const effortHigh = await waitFor(async () => (await api('/api/effort')).effort === 'high', 10000, 'effort high');
    await delay(450);
    const effortBtn = await js(`document.querySelector('.effort-button')?.innerText ?? ''`);
    check('elegir «Alto» cambia el effort en el servidor y en el botón', Boolean(effortHigh) && /Alto/.test(effortBtn), effortBtn.replace(/\s+/g, ' ').trim());
    await js(`document.querySelector('.effort-button').click()`);
    await delay(250);
    await js(`(() => { const btn = [...document.querySelectorAll('.effort-option')].find((b) => b.innerText.includes('Por defecto')); if (!btn) return false; btn.click(); return true; })()`);
    const effortNull = await waitFor(async () => (await api('/api/effort')).effort === null, 10000, 'effort por defecto');
    check('«Por defecto» quita el effort (reasoning_effort no se envía)', Boolean(effortNull));

    // ── 5. Botón Build / Plan ──────────────────────────────────────────────
    const clickAgent = (label) =>
      js(`(() => {
        const buttons = [...document.querySelectorAll('.segmented[aria-label="Modo del agente (Build / Plan)"] button')];
        const btn = buttons.find((b) => b.innerText.trim().toLowerCase() === ${JSON.stringify(label.toLowerCase())});
        if (!btn) return false;
        btn.click();
        return true;
      })()`);
    await clickAgent('Plan');
    const planOk = await waitFor(async () => (await api(`/api/sessions/${sessionA}`)).agent === 'plan', 8000, 'agente plan');
    await delay(300);
    const planActive = await js(`document.querySelector('.segmented[aria-label="Modo del agente (Build / Plan)"] .is-active')?.innerText?.trim() ?? ''`);
    check('el botón Plan cambia la conversación a modo Plan', Boolean(planOk) && /plan/i.test(planActive), planActive);
    await clickAgent('Build');
    const buildOk = await waitFor(async () => (await api(`/api/sessions/${sessionA}`)).agent === 'build', 8000, 'agente build');
    check('el botón Build vuelve al modo Build', Boolean(buildOk));

    // ── 6. Comandos slash ejecutados por el servidor ───────────────────────
    await runSlash('/effort high');
    const slashEffort = await waitFor(async () => {
      const toast = await toastText();
      const eff = await api('/api/effort');
      return /Esfuerzo: Alto/.test(toast) && eff.effort === 'high';
    }, 10000, 'comando /effort high');
    check('comando /effort high desde el chat cambia el effort y avisa', Boolean(slashEffort));
    await runSlash('/effort default');
    const slashEffortReset = await waitFor(async () => (await api('/api/effort')).effort === null, 8000, '/effort default');
    check('comando /effort default vuelve al esfuerzo por defecto', Boolean(slashEffortReset));

    await runSlash('/plan');
    const slashPlan = await waitFor(async () => (await api(`/api/sessions/${sessionA}`)).agent === 'plan', 8000, '/plan');
    check('comando /plan cambia la conversación a modo Plan', Boolean(slashPlan));
    await runSlash('/build');
    const slashBuild = await waitFor(async () => (await api(`/api/sessions/${sessionA}`)).agent === 'build', 8000, '/build');
    check('comando /build vuelve al modo Build', Boolean(slashBuild));

    await runSlash('/help');
    const helpModal = await waitFor(async () => {
      const text = await js(`document.querySelector('.modal-body')?.innerText ?? ''`);
      const title = await js(`document.querySelector('.modal-header h2')?.innerText ?? ''`);
      return text.includes('/swarm') && text.includes('/effort') && /Ayuda/i.test(title) ? text : null;
    }, 10000, 'modal /help');
    check('comando /help abre un modal con la lista de comandos (incluye /swarm y /effort)', Boolean(helpModal));
    await closeModal();

    await runSlash('/status');
    const statusModal = await waitFor(async () => {
      const text = await js(`document.querySelector('.modal-body')?.innerText ?? ''`);
      return text.includes('Esfuerzo (effort)') && text.includes('Modo: build') ? text : null;
    }, 10000, 'modal /status');
    check('comando /status muestra modelo, effort, modo y permisos', Boolean(statusModal));
    await closeModal();

    await runSlash('/btw ¿qué está pasando?');
    const btwModal = await waitFor(async () => {
      const text = await js(`document.querySelector('.modal-body')?.innerText ?? ''`);
      const title = await js(`document.querySelector('.modal-header h2')?.innerText ?? ''`);
      return /Respuesta aparte de prueba/.test(text) && /btw/i.test(title) ? text : null;
    }, 10000, 'modal /btw');
    check('comando /btw responde aparte con el contexto sin guardar nada en la conversación', Boolean(btwModal) && (await api(`/api/sessions/${sessionA}/messages`)).length === 0);
    await closeModal();

    await runSlash('/compact');
    const compactToast = await waitFor(async () => /compactado/i.test(await toastText()), 10000, 'toast /compact');
    check('comando /compact compacta el contexto', Boolean(compactToast));

    await runSlash('/models');
    const modelsOpened = await waitFor(() => js(`Boolean(document.querySelector('.model-picker-popover'))`), 8000, 'picker tras /models');
    check('comando /models abre el selector de modelos', Boolean(modelsOpened));
    await pressDocumentKey('Escape');
    await delay(250);

    await runSlash('/agents');
    const agentsModal = await waitFor(async () => {
      const title = await js(`document.querySelector('.modal-header h2')?.innerText ?? ''`);
      const text = await js(`document.querySelector('.modal-body')?.innerText ?? ''`);
      return /Agentes/i.test(title) && text.includes('build') && text.includes('plan') ? text : null;
    }, 8000, 'modal /agents');
    check('comando /agents lista los agentes disponibles', Boolean(agentsModal));
    await closeModal();

    await runSlash('/editor');
    const editorModal = await waitFor(async () => {
      const title = await js(`document.querySelector('.modal-header h2')?.innerText ?? ''`);
      return /Editor/i.test(title) ? title : null;
    }, 8000, 'modal /editor');
    check('comando /editor abre el editor del mensaje', Boolean(editorModal));
    await closeModal();

    await runSlash('/rename Primera conversación');
    const renamed = await waitFor(async () => (await api(`/api/sessions/${sessionA}`)).title === 'Primera conversación', 8000, '/rename');
    check('comando /rename renombra la conversación', Boolean(renamed));

    // ── 7. Turno rápido + /undo + /redo ────────────────────────────────────
    const messagesBeforeTurn = (await api(`/api/sessions/${sessionA}/messages`)).length;
    await setDraft('hola rápido');
    await delay(160);
    await pressKey('Enter');
    const quickTurn = await waitFor(async () => {
      const messages = await api(`/api/sessions/${sessionA}/messages`);
      const text = await transcriptText();
      return messages.length === messagesBeforeTurn + 2 && /RESPUESTA\(mock-1\): hola rápido/.test(text);
    }, 15000, 'turno rápido');
    check('un turno normal responde y se ve en el transcript', Boolean(quickTurn));

    await runSlash('/undo');
    const undone = await waitFor(async () => {
      const messages = await api(`/api/sessions/${sessionA}/messages`);
      const text = await transcriptText();
      return messages.length === messagesBeforeTurn && !/RESPUESTA\(mock-1\): hola rápido/.test(text);
    }, 10000, '/undo');
    check('comando /undo deshace el último mensaje del usuario y su respuesta', Boolean(undone));

    await runSlash('/redo');
    const redone = await waitFor(async () => {
      const messages = await api(`/api/sessions/${sessionA}/messages`);
      const text = await transcriptText();
      return messages.length === messagesBeforeTurn + 2 && /RESPUESTA\(mock-1\): hola rápido/.test(text);
    }, 10000, '/redo');
    check('comando /redo restaura los mensajes deshechos', Boolean(redone));

    // ── 8. Pestañas de chat con ✕ ─────────────────────────────────────────
    const tabsBefore = await js(`document.querySelectorAll('.chat-tab').length`);
    await js(`document.querySelector('.session-rail-head button').click()`);
    const secondSession = await waitFor(async () => {
      const sessions = await api('/api/sessions');
      const tabs = await js(`document.querySelectorAll('.chat-tab').length`);
      return sessions.length === 2 && tabs === 2 ? sessions : null;
    }, 12000, 'segunda conversación');
    check('crear una segunda conversación añade una pestaña arriba', Boolean(secondSession) && tabsBefore === 1);
    const closesCount = await js(`document.querySelectorAll('.chat-tab .chat-tab-close').length`);
    check('cada pestaña de conversación tiene su botón ✕', closesCount === 2);
    await js(`(() => { const tab = [...document.querySelectorAll('.chat-tab')].find((t) => t.innerText.includes('Primera conversación')); if (!tab) return false; tab.querySelector('.chat-tab-close').click(); return true; })()`);
    const tabClosed = await waitFor(async () => {
      const tabs = await js(`document.querySelectorAll('.chat-tab').length`);
      const sessions = await api('/api/sessions');
      return tabs === 1 && sessions.length === 2;
    }, 8000, 'cerrar pestaña');
    check('clic en ✕ cierra la pestaña sin borrar la conversación del servidor', Boolean(tabClosed));
    await js(`(() => { const item = [...document.querySelectorAll('.session-item')].find((el) => el.innerText.includes('Primera conversación')); if (!item) return false; item.click(); return true; })()`);
    const reopened = await waitFor(async () => (await js(`document.querySelectorAll('.chat-tab').length`)) === 2 && (await js(`document.querySelector('.chat-title')?.innerText ?? ''`)).includes('Primera conversación'), 8000, 'reabrir conversación');
    check('abrir una conversación desde la barra lateral la vuelve a poner en pestañas', Boolean(reopened));

    // ── 9. Dos conversaciones a la vez ────────────────────────────────────
    await setDraft('tarea LENTA');
    await delay(160);
    await pressKey('Enter');
    const slowRunning = await waitFor(async () => {
      const inbox = await api(`/api/sessions/${sessionA}/inbox`);
      const dot = await js(`document.querySelectorAll('.session-live-dot').length`);
      return inbox.some((item) => item.status === 'running') && dot >= 1;
    }, 8000, 'A trabajando');
    check('la conversación A empieza a trabajar (indicador en la barra lateral)', Boolean(slowRunning));
    const slowStart = Date.now();
    await js(`document.querySelector('.session-rail-head button').click()`);
    const createdWhileBusy = await waitFor(async () => {
      const sessions = await api('/api/sessions');
      const title = await js(`document.querySelector('.chat-title')?.innerText ?? ''`);
      return sessions.length === 3 && /Nueva conversación/.test(title) && (await composerEnabled());
    }, 10000, 'crear conversación con A trabajando');
    check('con A trabajando se puede crear y abrir otra conversación', Boolean(createdWhileBusy), `${Date.now() - slowStart}ms`);
    await setDraft('tarea RAPIDA');
    await delay(160);
    await pressKey('Enter');
    const fastStart = Date.now();
    const fastAnswered = await waitFor(async () => /RESPUESTA-RAPIDA/.test(await transcriptText()), 3500, 'respuesta rápida en paralelo');
    const fastMs = Date.now() - fastStart;
    const slowStillRunning = await waitFor(async () => (await api(`/api/sessions/${sessionA}/inbox`)).some((item) => item.status === 'running'), 500, 'A sigue trabajando');
    check(
      'con A trabajando, B recibe su respuesta sin esperar a A',
      Boolean(fastAnswered) && fastMs < 3500 && Boolean(slowStillRunning) && Date.now() - slowStart < 4000,
      `B=${fastMs}ms · A sigue en marcha=${Boolean(slowStillRunning)}`,
    );
    await js(`(() => { const tab = [...document.querySelectorAll('.chat-tab')].find((t) => t.innerText.includes('Primera conversación')); if (!tab) return false; tab.querySelector('.chat-tab-title').click(); return true; })()`);
    const slowAnswered = await waitFor(async () => /RESPUESTA-LENTA/.test(await transcriptText()), 12000, 'respuesta lenta de A');
    check('al volver a la pestaña de A se ve su respuesta', Boolean(slowAnswered));
    const sessionsNow = await api('/api/sessions');
    const sessionB = sessionsNow.find((s) => s.id !== sessionA && s.title.includes('tarea RAPIDA')) || sessionsNow.find((s) => s.id !== sessionA);
    const messagesA = await api(`/api/sessions/${sessionA}/messages`);
    const messagesB = await api(`/api/sessions/${sessionB.id}/messages`);
    const textOf = (message) => (message.parts || []).filter((p) => p.type === 'text').map((p) => p.text || '').join('\n');
    check(
      'cada conversación guarda su propio turno completo (A=LENTA, B=RAPIDA)',
      messagesA.some((m) => m.role === 'assistant' && textOf(m).includes('RESPUESTA-LENTA')) &&
        messagesB.some((m) => m.role === 'assistant' && textOf(m).includes('RESPUESTA-RAPIDA')),
      `A=${messagesA.length} mensajes · B=${messagesB.length} mensajes`,
    );

    // ── 10. Botón ✕ de la barra lateral borra la conversación ─────────────
    const sessionsBeforeDelete = (await api('/api/sessions')).length;
    await js(`(() => { const row = [...document.querySelectorAll('.session-row')].find((r) => r.innerText.includes('tarea RAPIDA')); if (!row) return false; row.querySelector('.session-close').click(); return true; })()`);
    await delay(400);
    const confirmText = await js(`document.querySelector('.modal-header h2')?.innerText ?? ''`);
    check('el ✕ de una conversación pide confirmación antes de borrarla', /Eliminar/i.test(confirmText), confirmText);
    await js(`(() => { const btn = [...document.querySelectorAll('.modal-footer button')].find((b) => /Eliminar/i.test(b.innerText)); if (!btn) return false; btn.click(); return true; })()`);
    const deleted = await waitFor(async () => {
      const sessions = await api('/api/sessions');
      const rows = await js(`[...document.querySelectorAll('.session-row')].map((r) => r.innerText).join(' | ')`);
      return sessions.length === sessionsBeforeDelete - 1 && !rows.includes('tarea RAPIDA');
    }, 10000, 'borrar conversación');
    check('confirmar el ✕ elimina la conversación de la lista y del servidor', Boolean(deleted));

    // ── 11. /swarm en el escritorio ───────────────────────────────────────
    await js(`document.querySelector('.session-rail-head button').click()`);
    const swarmReady = await waitFor(async () => (await composerEnabled()) && /Nueva conversación/.test(await js(`document.querySelector('.chat-title')?.innerText ?? ''`)), 10000, 'sesión para /swarm');
    const sessionsBeforeSwarm = (await api('/api/sessions')).length;
    check('se crea una conversación nueva para /swarm', Boolean(swarmReady));
    await setDraft('/swarm construye una demo pequeña');
    await delay(160);
    await pressKey('Enter');
    let sawSwarmLive = false;
    let sawSubtaskLive = false;
    const swarmStart = Date.now();
    while (Date.now() - swarmStart < 20000) {
      const snapshot = await js(`({
        panel: document.querySelector('.swarm-panel')?.innerText?.replace(/\\s+/g, ' ') ?? '',
        agents: [...document.querySelectorAll('.swarm-agent')].map((el) => ({
          cls: el.className,
          text: el.innerText.replace(/\\s+/g, ' '),
        })),
        text: document.querySelector('.transcript')?.innerText ?? ''
      })`);
      if (/Enjambre/.test(snapshot.panel)) sawSwarmLive = true;
      if (snapshot.agents.some((agent) => /swarm-agent-done/.test(agent.cls) && /INFORME-SUBAGENTE/.test(agent.text))) sawSubtaskLive = true;
      if (/SÍNTESIS-SWARM/.test(snapshot.text)) break;
      await delay(60);
    }
    const swarmDone = await waitFor(async () => /SÍNTESIS-SWARM/.test(await transcriptText()), 15000, 'síntesis /swarm');
    check(
      'comando /swarm se ejecuta en el escritorio y muestra el enjambre en vivo',
      Boolean(swarmDone) && sawSwarmLive && sawSubtaskLive,
      `síntesis=${Boolean(swarmDone)} · en vivo=${sawSwarmLive} · informe visible=${sawSubtaskLive}`,
    );
    const sessionsAfterSwarm = await api('/api/sessions');
    const swarmChildren = sessionsAfterSwarm.filter((session) => session.parentID);
    check(
      'el enjambre creó 3 subsesiones y respondió en la conversación principal',
      swarmChildren.length === 3 && sessionsAfterSwarm.length === sessionsBeforeSwarm + 3,
      `${sessionsAfterSwarm.length} sesiones · ${swarmChildren.length} subsesiones`,
    );

    fs.mkdirSync(path.join(root, 'screenshots'), { recursive: true });
    const image = await win.webContents.capturePage();
    fs.writeFileSync(path.join(root, 'screenshots', 'commands-check.png'), image.toPNG());

    const failed = results.filter((entry) => !entry.ok).length;
    console.log(`commands-check: ${results.length - failed}/${results.length} OK`);
    if (failed) process.exitCode = 1;
  } catch (error) {
    console.error('[commands-check] error', error);
    process.exitCode = 1;
  } finally {
    app.quit();
    setTimeout(() => process.exit(process.exitCode ?? 0), 1200);
  }
});
