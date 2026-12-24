/*
 * game.js — Subagente 3/6: lógica del juego (sin DOM, sin motor 3D).
 *
 * API pública (sin import/export):
 *   const game = createGame({
 *     gridSize: 20,              // opcional, por defecto 20
 *     onScore: function (score) {},
 *     onGameOver: function (score) {},
 *     onStateChange: function (state) {}
 *   });
 *   game.start()                // inicia la partida con el estado actual
 *   game.reset()                // reinicia a la configuración inicial (sin iniciar)
 *   game.setDirection({ x, z }) // {x:1,z:0} | {x:-1,z:0} | {x:0,z:1} | {x:0,z:-1}
 *   game.update(deltaMs)       // acumulador temporal; avanza la serpiente
 *   game.getState()            // copia segura { snake, food, score, isRunning, isGameOver, speedMs }
 *
 * Reglas:
 *   - Tablero gridSize x gridSize (20x20 por defecto), celdas 0..gridSize-1.
 *   - Serpiente inicial de 3 segmentos: [{x:10,z:10},{x:9,z:10},{x:8,z:10}],
 *     dirección inicial {x:1,z:0}.
 *   - Comida aleatoria que nunca aparece sobre la serpiente.
 *   - No se puede revertir la dirección directamente sobre el cuello.
 *   - Velocidad inicial 200 ms por paso; cada comida reduce 8 ms hasta un mínimo de 70 ms.
 *   - Comer: crece, suma 1 punto, llama onScore(score), genera nueva comida y ajusta velocidad.
 *   - Colisión con pared o con el propio cuerpo: termina la partida
 *     (isRunning=false, isGameOver=true) y llama onGameOver(score).
 */

function createGame(options) {
  var opts = options || {};

  var gridSize = (typeof opts.gridSize === 'number' && opts.gridSize > 0) ? Math.floor(opts.gridSize) : 20;
  var onScore = typeof opts.onScore === 'function' ? opts.onScore : null;
  var onGameOver = typeof opts.onGameOver === 'function' ? opts.onGameOver : null;
  var onStateChange = typeof opts.onStateChange === 'function' ? opts.onStateChange : null;
  var random = typeof opts.random === 'function' ? opts.random : Math.random;

  var BASE_SPEED_MS = 200;
  var SPEED_STEP_MS = 8;
  var MIN_SPEED_MS = 70;
  var INITIAL_SNAKE = [
    { x: 10, z: 10 },
    { x: 9, z: 10 },
    { x: 8, z: 10 }
  ];
  var INITIAL_DIR = { x: 1, z: 0 };
  var MAX_DELTA_MS = 1000;
  var MAX_QUEUED_DIRECTIONS = 2;

  // ── Estado interno ────────────────────────────────────────────────────────
  var snake = [];
  var direction = { x: INITIAL_DIR.x, z: INITIAL_DIR.z };
  var directionQueue = [];
  var food = null;
  var score = 0;
  var speedMs = BASE_SPEED_MS;
  var isRunning = false;
  var isGameOver = false;
  var accumulator = 0;

  // ── Utilidades ───────────────────────────────────────────────────────────
  function isSameCell(a, b) {
    return a.x === b.x && a.z === b.z;
  }

  function isOpposite(a, b) {
    return a.x === -b.x && a.z === -b.z;
  }

  function isUnitDirection(d) {
    if (!d || typeof d !== 'object') return false;
    var x = d.x;
    var z = d.z;
    if (typeof x !== 'number' || typeof z !== 'number') return false;
    return (Math.abs(x) === 1 && z === 0) || (x === 0 && Math.abs(z) === 1);
  }

  function copyCell(cell) {
    return cell ? { x: cell.x, z: cell.z } : null;
  }

  function copySnake() {
    var out = [];
    for (var i = 0; i < snake.length; i++) out.push(copyCell(snake[i]));
    return out;
  }

  function getState() {
    return {
      snake: copySnake(),
      food: copyCell(food),
      score: score,
      isRunning: isRunning,
      isGameOver: isGameOver,
      speedMs: speedMs
    };
  }

  function notifyStateChange() {
    if (onStateChange) onStateChange(getState());
  }

  function notifyScore() {
    if (onScore) onScore(score);
  }

  function notifyGameOver() {
    if (onGameOver) onGameOver(score);
  }

  // ── Comida ───────────────────────────────────────────────────────────────
  function isOccupied(x, z) {
    for (var i = 0; i < snake.length; i++) {
      if (snake[i].x === x && snake[i].z === z) return true;
    }
    return false;
  }

  function placeFood() {
    var free = [];
    for (var z = 0; z < gridSize; z++) {
      for (var x = 0; x < gridSize; x++) {
        if (!isOccupied(x, z)) free.push({ x: x, z: z });
      }
    }
    if (free.length === 0) {
      food = null; // tablero lleno: no hay dónde poner comida
      return;
    }
    var idx = Math.floor(random() * free.length);
    if (idx < 0 || idx >= free.length) idx = 0;
    food = free[idx];
  }

  // ── Velocidad ────────────────────────────────────────────────────────────
  function computeSpeed(scoreValue) {
    var s = BASE_SPEED_MS - scoreValue * SPEED_STEP_MS;
    return s < MIN_SPEED_MS ? MIN_SPEED_MS : s;
  }

  // ── Reinicio ─────────────────────────────────────────────────────────────
  function reset() {
    snake = copySnakeFrom(INITIAL_SNAKE);
    direction = { x: INITIAL_DIR.x, z: INITIAL_DIR.z };
    directionQueue = [];
    score = 0;
    speedMs = BASE_SPEED_MS;
    isRunning = false;
    isGameOver = false;
    accumulator = 0;
    food = null;
    placeFood();
    notifyScore();
    notifyStateChange();
  }

  function copySnakeFrom(list) {
    var out = [];
    for (var i = 0; i < list.length; i++) out.push(copyCell(list[i]));
    return out;
  }

  // ── Inicio ───────────────────────────────────────────────────────────────
  function start() {
    if (isGameOver) {
      // Tras un game over, empezar de nuevo es un reinicio limpio.
      reset();
    }
    if (!food) placeFood();
    isRunning = true;
    isGameOver = false;
    accumulator = 0;
    notifyStateChange();
  }

  // ── Dirección ────────────────────────────────────────────────────────────
  function setDirection(dir) {
    if (!isUnitDirection(dir)) return false;
    if (!isRunning || isGameOver) return false;

    var ref = directionQueue.length > 0
      ? directionQueue[directionQueue.length - 1]
      : direction;

    // No revertir directamente sobre el cuello ni repetir la misma dirección.
    if (isOpposite(dir, ref)) return false;
    if (dir.x === ref.x && dir.z === ref.z) return false;
    if (directionQueue.length >= MAX_QUEUED_DIRECTIONS) return false;

    directionQueue.push({ x: dir.x, z: dir.z });
    return true;
  }

  // ── Fin de partida ───────────────────────────────────────────────────────
  function endGame() {
    isRunning = false;
    isGameOver = true;
    accumulator = 0;
    directionQueue = [];
    notifyGameOver();
    notifyStateChange();
  }

  // ── Paso lógico ─────────────────────────────────────────────────────────
  function step() {
    if (directionQueue.length > 0) {
      var next = directionQueue.shift();
      if (!isOpposite(next, direction)) {
        direction = { x: next.x, z: next.z };
      }
    }

    var head = snake[0];
    var nx = head.x + direction.x;
    var nz = head.z + direction.z;

    // Colisión con paredes
    if (nx < 0 || nx >= gridSize || nz < 0 || nz >= gridSize) {
      endGame();
      return;
    }

    var willEat = !!food && food.x === nx && food.z === nz;

    // Colisión con el propio cuerpo.
    // Si no va a comer, la cola se moverá, así que su celda actual queda libre.
    var bodyLimit = willEat ? snake.length : snake.length - 1;
    for (var i = 0; i < bodyLimit; i++) {
      if (snake[i].x === nx && snake[i].z === nz) {
        endGame();
        return;
      }
    }

    snake.unshift({ x: nx, z: nz });

    if (willEat) {
      score += 1;
      speedMs = computeSpeed(score);
      placeFood();
      notifyScore();
      notifyStateChange();
    } else {
      snake.pop();
      notifyStateChange();
    }
  }

  // ── Actualización temporal ──────────────────────────────────────────────
  function update(deltaMs) {
    if (typeof deltaMs !== 'number' || !isFinite(deltaMs) || deltaMs <= 0) return;
    if (!isRunning || isGameOver) return;

    var dt = deltaMs > MAX_DELTA_MS ? MAX_DELTA_MS : deltaMs;
    accumulator += dt;

    var guard = 0;
    var maxSteps = gridSize * gridSize + 1;
    while (isRunning && accumulator >= speedMs && guard < maxSteps) {
      accumulator -= speedMs;
      step();
      guard++;
    }
    if (!isRunning) accumulator = 0;
  }

  // ── Inicialización ──────────────────────────────────────────────────────
  snake = copySnakeFrom(INITIAL_SNAKE);
  placeFood();

  return {
    start: start,
    reset: reset,
    setDirection: setDirection,
    update: update,
    getState: getState
  };
}
