/* eslint-disable */
// Abre en Electron un juego HTML generado por L.U.N.E.S. (por defecto
// demos/snake-3d/snake-3d.html), comprueba que el canvas 3D se dibuja, que la
// animación avanza, que se puede pausar (si el juego trae pausa), que se pierde
// al chocar con la pared y que «Reiniciar» vuelve a jugar con marcador a 0.
//
// Variables: LUNES_GAME_PATH, LUNES_GAME_EVIDENCE_DIR (capturas y prefijo).
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

app.setPath('userData', path.join(os.tmpdir(), `lunes-game-check-${process.pid}`));

const root = path.join(__dirname, '..', '..', '..');
const gamePath = process.env.LUNES_GAME_PATH || path.join(root, 'demos', 'snake-3d', 'snake-3d.html');
const evidenceDir = process.env.LUNES_GAME_EVIDENCE_DIR || path.join(root, 'docs', 'evidence');
const evidencePrefix = process.env.LUNES_GAME_EVIDENCE_PREFIX || 'snake-3d';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` · ${detail}` : ''}`);
};

function analyze(img) {
  const { width, height } = img.getSize();
  const bmp = typeof img.toBitmap === 'function' ? img.toBitmap() : img.getBitmap();
  let nonBlank = 0;
  let samples = 0;
  const step = 8;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4;
      const b = bmp[i];
      const g = bmp[i + 1];
      const r = bmp[i + 2];
      samples += 1;
      if (r + g + b > 90) nonBlank += 1;
    }
  }
  return { width, height, samples, nonBlank, bmp };
}

function diffRatio(a, b) {
  const n = Math.min(a.bmp.length, b.bmp.length);
  let changed = 0;
  let total = 0;
  for (let i = 0; i < n; i += 4 * 4) {
    total += 1;
    const delta =
      Math.abs(a.bmp[i] - b.bmp[i]) + Math.abs(a.bmp[i + 1] - b.bmp[i + 1]) + Math.abs(a.bmp[i + 2] - b.bmp[i + 2]);
    if (delta > 24) changed += 1;
  }
  return total ? changed / total : 0;
}

app.whenReady().then(async () => {
  const errors = [];
  const warnings = [];
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    show: true,
    frame: false,
    backgroundColor: '#05060f',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  const js = (code) => win.webContents.executeJavaScript(code);
  try {
    fs.mkdirSync(evidenceDir, { recursive: true });
    win.webContents.on('console-message', (event, level, message) => {
      // Electron 45+: un objeto con { level, message }; versiones antiguas: (event, level, message)
      const lvl = event && typeof event === 'object' && typeof event.level !== 'undefined' ? event.level : level;
      const msg = event && typeof event === 'object' && typeof event.message === 'string' ? event.message : message;
      if (lvl === 'error' || lvl === 3) errors.push(String(msg));
      else if (lvl === 'warning' || lvl === 2) warnings.push(String(msg));
    });
    win.webContents.on('did-fail-load', (_event, code, description) => errors.push(`did-fail-load ${code} ${description}`));
    await win.loadFile(gamePath);

    // Espera al CDN de Three.js + primeros frames
    const ready = await (async () => {
      const start = Date.now();
      while (Date.now() - start < 25000) {
        const state = await js(`(() => { const c = document.querySelector('canvas'); return { canvas: Boolean(c), w: c?.width ?? 0, h: c?.height ?? 0, title: document.title }; })()`);
        if (state.canvas && state.w > 100 && state.h > 100) return state;
        await delay(250);
      }
      return null;
    })();
    check('el HTML carga y crea el canvas 3D', Boolean(ready) && /snake/i.test(ready.title), JSON.stringify(ready));
    await delay(1800);

    const shotStart = await win.webContents.capturePage();
    fs.writeFileSync(path.join(evidenceDir, `${evidencePrefix}-start.png`), shotStart.toPNG());
    const startInfo = analyze(shotStart);
    check(
      'la pantalla de inicio 3D se dibuja (píxeles no vacíos en la captura)',
      startInfo.nonBlank > 500,
      `${startInfo.nonBlank}/${startInfo.samples} muestras con color (${startInfo.width}×${startInfo.height})`,
    );
    const startUi = await js(`(() => {
      const startBtn = document.getElementById('btn-play') || document.getElementById('btn-start');
      const overlay = document.getElementById('overlay-start');
      return {
        bodyTitle: /snake/i.test(document.body.textContent || ''),
        play: startBtn?.textContent ?? '',
        playId: startBtn?.id ?? '',
        playVisible: Boolean(overlay && !overlay.classList.contains('hidden')),
        hud: (document.getElementById('hud')?.textContent ?? '').replace(/\\s+/g, ' ').trim(),
        score: document.getElementById('score-value')?.textContent ?? '',
      };
    })()`);
    check(
      'la pantalla de inicio muestra título, botón Jugar y HUD',
      startUi.bodyTitle && /jugar/i.test(startUi.play) && startUi.playVisible && startUi.score === '0',
      JSON.stringify(startUi).slice(0, 200),
    );

    // Clic en Jugar
    await js(`document.getElementById(${JSON.stringify(startUi.playId)}).click(); true;`);
    await delay(450);
    const afterPlay = await js(`(() => ({
      startHidden: document.getElementById('overlay-start')?.classList.contains('hidden') ?? true,
      gameoverHidden: document.getElementById('overlay-gameover')?.classList.contains('hidden') ?? true,
      score: document.getElementById('score-value')?.textContent ?? '',
    }))()`);
    check('clic en «Jugar» inicia la partida', afterPlay.startHidden === true && afterPlay.gameoverHidden === true && afterPlay.score === '0', JSON.stringify(afterPlay));

    const shotA = await win.webContents.capturePage();
    const infoA = analyze(shotA);
    await delay(450);
    const shotB = await win.webContents.capturePage();
    const infoB = analyze(shotB);
    fs.writeFileSync(path.join(evidenceDir, `${evidencePrefix}-playing.png`), shotB.toPNG());
    const moved = diffRatio(infoA, infoB);
    check(
      'la escena 3D anima y la serpiente avanza sola',
      infoB.nonBlank > 500 && moved > 0.002,
      `diferencia entre frames=${(moved * 100).toFixed(1)}% · no vacíos=${infoB.nonBlank}`,
    );

    // Pausa (solo si el juego la implementa)
    const hasPause = await js(`Boolean(document.getElementById('overlay-pause') && document.getElementById('btn-resume'))`);
    if (hasPause) {
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'p' });
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'p' });
      await delay(350);
      const paused = await js(`(() => ({ visible: !document.getElementById('overlay-pause')?.classList.contains('hidden'), resume: document.getElementById('btn-resume')?.textContent ?? '' }))()`);
      check('la tecla P pausa el juego y ofrece «Continuar»', paused.visible === true && /continuar/i.test(paused.resume), JSON.stringify(paused));
      await js(`document.getElementById('btn-resume').click(); true;`);
      await delay(250);
      const resumed = await js(`document.getElementById('overlay-pause')?.classList.contains('hidden') ?? false`);
      check('clic en «Continuar» reanuda la partida', resumed === true);
    } else {
      console.log('INFO este juego no tiene pausa: se omite la comprobación de pausa');
    }

    // Espera a chocar contra la pared
    let gameOver = null;
    const overStart = Date.now();
    while (Date.now() - overStart < 12000) {
      gameOver = await js(`(() => {
        const overlay = document.getElementById('overlay-gameover');
        if (!overlay || overlay.classList.contains('hidden')) return null;
        return {
          title: (overlay.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 80),
          reason: (document.getElementById('gameover-reason')?.textContent ?? '').trim(),
          score: (document.getElementById('final-score')?.textContent ?? '').trim(),
          length: (document.getElementById('final-length')?.textContent ?? '').trim(),
          restart: (document.getElementById('btn-restart')?.textContent ?? '').trim(),
        };
      })()`);
      if (gameOver) break;
      await delay(150);
    }
    const shotOver = await win.webContents.capturePage();
    fs.writeFileSync(path.join(evidenceDir, `${evidencePrefix}-gameover.png`), shotOver.toPNG());
    const overInfo = analyze(shotOver);
    check(
      'al chocar con la pared aparece Game Over con puntuación y botón Reiniciar',
      Boolean(gameOver) && /game over/i.test(gameOver.title) && /reiniciar/i.test(gameOver.restart) && overInfo.nonBlank > 500,
      JSON.stringify(gameOver),
    );

    // Reiniciar
    await js(`document.getElementById('btn-restart').click(); true;`);
    await delay(600);
    const restarted = await js(`(() => ({
      gameoverHidden: document.getElementById('overlay-gameover')?.classList.contains('hidden') ?? true,
      startHidden: document.getElementById('overlay-start')?.classList.contains('hidden') ?? true,
      score: document.getElementById('score-value')?.textContent ?? '',
    }))()`);
    check('«Reiniciar» empieza una partida nueva con el marcador a 0', restarted.gameoverHidden === true && restarted.startHidden === true && restarted.score === '0', JSON.stringify(restarted));

    check('sin errores de consola ni de carga', errors.length === 0, errors.length ? errors.join(' | ').slice(0, 200) : `avisos=${warnings.length}`);

    const failed = results.filter((entry) => !entry.ok).length;
    console.log(`game-check: ${results.length - failed}/${results.length} OK`);
    if (failed) process.exitCode = 1;
  } catch (error) {
    console.error('[game-check] error', error);
    process.exitCode = 1;
  } finally {
    win.destroy();
    app.quit();
    setTimeout(() => process.exit(process.exitCode ?? 0), 800);
  }
});
