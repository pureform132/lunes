/*
 * controls.js — Subagente 4/6: interacción (teclado, botones) y HUD (overlays).
 *
 * API pública (sin import/export):
 *   const controls = initControls({ onDirection, onStart, onRestart });
 *   controls.updateScore(score)
 *   controls.showStart()
 *   controls.hideStart()
 *   controls.showGameOver(score)
 *   controls.hideGameOver()
 *   controls.hideAllOverlays()
 *
 * ── Convención de visibilidad de overlays ──────────────────────────────────
 * Se usa la CLASE CSS `hidden` en el elemento del overlay:
 *     <div id="overlay-start" class="hidden"> … </div>
 * Ocultar  = element.classList.add('hidden')
 * Mostrar   = element.classList.remove('hidden')
 * El CSS del integrador debe definir `.hidden { display: none; }` (o similar).
 * No se toca el atributo `hidden` de los overlays.
 *
 * IDs exactos que se gestionan:
 *   #overlay-start    overlay de inicio
 *   #btn-start        botón «Jugar» del overlay de inicio
 *   #overlay-gameover overlay de game over
 *   #btn-restart      botón «Reiniciar» del overlay de game over
 *   #final-score      puntuación final mostrada en game over
 *   #score-value      puntuación actual mostrada en el HUD
 *
 * Controles:
 *   ArrowUp    / W / w -> { x: 0, z: -1 }
 *   ArrowDown  / S / s -> { x: 0, z:  1 }
 *   ArrowLeft  / A / a -> { x: -1, z: 0 }
 *   ArrowRight / D / d -> { x: 1, z: 0 }
 *   Enter / Espacio -> iniciar si #overlay-start está visible,
 *                        reiniciar si #overlay-gameover está visible.
 * Se llama a preventDefault() en flechas y espacio.
 */
function initControls(options) {
  var opts = options || {};
  var onDirection = typeof opts.onDirection === 'function' ? opts.onDirection : function () {};
  var onStart = typeof opts.onStart === 'function' ? opts.onStart : function () {};
  var onRestart = typeof opts.onRestart === 'function' ? opts.onRestart : function () {};

  var HIDDEN_CLASS = 'hidden';

  var overlayStart = document.getElementById('overlay-start');
  var overlayGameOver = document.getElementById('overlay-gameover');
  var btnStart = document.getElementById('btn-start');
  var btnRestart = document.getElementById('btn-restart');
  var finalScoreEl = document.getElementById('final-score');
  var scoreValueEl = document.getElementById('score-value');

  function isHidden(el) {
    return !el || el.classList.contains(HIDDEN_CLASS);
  }

  function hideEl(el) {
    if (el) el.classList.add(HIDDEN_CLASS);
  }

  function showEl(el) {
    if (el) el.classList.remove(HIDDEN_CLASS);
  }

  /** Flecha / WASD -> dirección en el plano XZ (z negativo = arriba en pantalla). */
  var KEY_DIRECTIONS = {
    ArrowUp: { x: 0, z: -1 },
    ArrowDown: { x: 0, z: 1 },
    ArrowLeft: { x: -1, z: 0 },
    ArrowRight: { x: 1, z: 0 },
    w: { x: 0, z: -1 },
    W: { x: 0, z: -1 },
    s: { x: 0, z: 1 },
    S: { x: 0, z: 1 },
    a: { x: -1, z: 0 },
    A: { x: -1, z: 0 },
    d: { x: 1, z: 0 },
    D: { x: 1, z: 0 }
  };

  function handleKeydown(event) {
    var key = event.key;

    // Flechas y espacio: nunca deben hacer scroll de la página.
    if (key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight' || key === ' ' || key === 'Spacebar') {
      if (typeof event.preventDefault === 'function') event.preventDefault();
    }

    var dir = KEY_DIRECTIONS[key];
    if (dir) {
      onDirection({ x: dir.x, z: dir.z });
      return;
    }

    if (key === 'Enter' || key === ' ' || key === 'Spacebar') {
      if (overlayStart && !isHidden(overlayStart)) {
        if (typeof event.preventDefault === 'function') event.preventDefault();
        onStart();
      } else if (overlayGameOver && !isHidden(overlayGameOver)) {
        if (typeof event.preventDefault === 'function') event.preventDefault();
        onRestart();
      }
    }
  }

  window.addEventListener('keydown', handleKeydown);

  if (btnStart) {
    btnStart.addEventListener('click', function (event) {
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      onStart();
    });
  }

  if (btnRestart) {
    btnRestart.addEventListener('click', function (event) {
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      onRestart();
    });
  }

  function updateScore(score) {
    if (scoreValueEl) scoreValueEl.textContent = String(score == null ? 0 : score);
  }

  function showStart() {
    showEl(overlayStart);
    hideEl(overlayGameOver);
  }

  function hideStart() {
    hideEl(overlayStart);
  }

  function showGameOver(score) {
    if (finalScoreEl) finalScoreEl.textContent = String(score == null ? 0 : score);
    hideEl(overlayStart);
    showEl(overlayGameOver);
  }

  function hideGameOver() {
    hideEl(overlayGameOver);
  }

  function hideAllOverlays() {
    hideEl(overlayStart);
    hideEl(overlayGameOver);
  }

  return {
    updateScore: updateScore,
    showStart: showStart,
    hideStart: hideStart,
    showGameOver: showGameOver,
    hideGameOver: hideGameOver,
    hideAllOverlays: hideAllOverlays
  };
}
