
import * as THREE from 'three';

/* ==========================================================================
   L.U.N.E.S. · Snake 3D · Motor 3D (subagente 2/6 · Ingeniero de gráficos 3D)
   Expone: createEngine(canvas) -> { scene, camera, renderer, sync, render, resize, dispose }
   Requiere: `THREE` ya importado en el módulo contenedor.
   No usa import/export. No toca HTML, CSS ni lógica del juego.
   ========================================================================== */
function createEngine(canvas) {
  /* ----------------------------- Constantes ----------------------------- */
  const BOARD_SIZE = 20;                 // casillas por lado
  const HALF = (BOARD_SIZE - 1) / 2;     // 9.5 -> centro exacto del tablero
  const BG_COLOR = 0x05060f;
  const CELL_Y = 0.47;                   // altura del centro de los cubos de la serpiente
  const FOOD_Y = 0.55;
  const CAM_MIN_DIST = 13.5;
  const CAM_MAX_DIST = 17.5;

  function cellToX(cx) { return (Number(cx) || 0) - HALF; }
  function cellToZ(cz) { return (Number(cz) || 0) - HALF; }

  /* ------------------------------- Escena ------------------------------- */
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(BG_COLOR);
  scene.fog = new THREE.Fog(BG_COLOR, 30, 68);

  /* ------------------------------- Cámara ------------------------------- */
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 220);
  camera.position.set(0, 16, 15);
  camera.lookAt(0, 0.3, 0);

  /* ------------------------------ Renderer ------------------------------ */
  const renderer = new THREE.WebGLRenderer({
    canvas: canvas,
    antialias: true,
    powerPreference: 'high-performance'
  });
  renderer.setPixelRatio(Math.min((typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  if ('outputColorSpace' in renderer && THREE.SRGBColorSpace) {
    renderer.outputColorSpace = THREE.SRGBColorSpace;
  }
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;

  /* ---------------------------- Iluminación ----------------------------- */
  const hemiLight = new THREE.HemisphereLight(0x8fb4ff, 0x0a0c1c, 0.9);
  scene.add(hemiLight);

  const ambientLight = new THREE.AmbientLight(0x1e2a55, 0.7);
  scene.add(ambientLight);

  const dirLight = new THREE.DirectionalLight(0xffffff, 2.6);
  dirLight.position.set(10, 22, 9);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(2048, 2048);
  dirLight.shadow.camera.near = 1;
  dirLight.shadow.camera.far = 64;
  dirLight.shadow.camera.left = -16;
  dirLight.shadow.camera.right = 16;
  dirLight.shadow.camera.top = 16;
  dirLight.shadow.camera.bottom = -16;
  dirLight.shadow.bias = -0.0005;
  dirLight.shadow.normalBias = 0.02;
  dirLight.target.position.set(0, 0, 0);
  scene.add(dirLight);
  scene.add(dirLight.target);

  /* ------------------------------ Tablero ------------------------------ */
  const boardGroup = new THREE.Group();
  scene.add(boardGroup);

  // Base sólida del tablero
  const boardGeo = new THREE.BoxGeometry(BOARD_SIZE + 0.6, 0.7, BOARD_SIZE + 0.6);
  const boardMat = new THREE.MeshStandardMaterial({
    color: 0x0b1024,
    roughness: 0.85,
    metalness: 0.3
  });
  const boardMesh = new THREE.Mesh(boardGeo, boardMat);
  boardMesh.position.y = -0.36;
  boardMesh.receiveShadow = true;
  boardGroup.add(boardMesh);

  // Superficie superior (receptora de sombras)
  const surfaceGeo = new THREE.PlaneGeometry(BOARD_SIZE, BOARD_SIZE);
  const surfaceMat = new THREE.MeshStandardMaterial({
    color: 0x0d1530,
    roughness: 0.72,
    metalness: 0.18
  });
  const surfaceMesh = new THREE.Mesh(surfaceGeo, surfaceMat);
  surfaceMesh.rotation.x = -Math.PI / 2;
  surfaceMesh.position.y = 0.002;
  surfaceMesh.receiveShadow = true;
  boardGroup.add(surfaceMesh);

  // Rejilla sutil de 20x20 casillas
  const grid = new THREE.GridHelper(BOARD_SIZE, BOARD_SIZE, 0x2f5fd0, 0x1b2b5e);
  grid.position.y = 0.02;
  if (grid.material) {
    grid.material.transparent = true;
    grid.material.opacity = 0.42;
    grid.material.depthWrite = false;
  }
  boardGroup.add(grid);

  // Marco luminoso del borde
  const borderMat = new THREE.MeshStandardMaterial({
    color: 0x1e3a8a,
    emissive: 0x27c8ff,
    emissiveIntensity: 1.0,
    roughness: 0.4,
    metalness: 0.4
  });
  const borderGeoX = new THREE.BoxGeometry(BOARD_SIZE + 0.6, 0.14, 0.14);
  const borderGeoZ = new THREE.BoxGeometry(0.14, 0.14, BOARD_SIZE + 0.6);
  const borderOffset = BOARD_SIZE / 2 + 0.3;
  const borderA = new THREE.Mesh(borderGeoX, borderMat);
  borderA.position.set(0, 0.02, borderOffset);
  const borderB = new THREE.Mesh(borderGeoX, borderMat);
  borderB.position.set(0, 0.02, -borderOffset);
  const borderC = new THREE.Mesh(borderGeoZ, borderMat);
  borderC.position.set(borderOffset, 0.02, 0);
  const borderD = new THREE.Mesh(borderGeoZ, borderMat);
  borderD.position.set(-borderOffset, 0.02, 0);
  boardGroup.add(borderA, borderB, borderC, borderD);

  /* ---------------------------- Serpiente ------------------------------- */
  const snakeGroup = new THREE.Group();
  scene.add(snakeGroup);

  const headGeo = new THREE.BoxGeometry(0.9, 0.9, 0.9);
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xb8ff5a,
    emissive: 0x7dff2a,
    emissiveIntensity: 0.9,
    roughness: 0.25,
    metalness: 0.3
  });

  const bodyGeo = new THREE.BoxGeometry(0.78, 0.78, 0.78);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x39ff88,
    emissive: 0x0bd45f,
    emissiveIntensity: 0.6,
    roughness: 0.32,
    metalness: 0.25
  });

  const eyeGeo = new THREE.SphereGeometry(0.12, 12, 10);
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0x05060f,
    roughness: 0.2,
    metalness: 0.1
  });

  const headMesh = new THREE.Mesh(headGeo, headMat);
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  headMesh.position.set(0, CELL_Y, 0);

  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(-0.22, 0.16, 0.42);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
  eyeR.position.set(0.22, 0.16, 0.42);
  headMesh.add(eyeL, eyeR);
  snakeGroup.add(headMesh);

  // Pool de segmentos del cuerpo: se crean bajo demanda y se reutilizan
  const bodyPool = [];
  function acquireBodyMesh() {
    const m = new THREE.Mesh(bodyGeo, bodyMat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.position.y = CELL_Y;
    snakeGroup.add(m);
    bodyPool.push(m);
    return m;
  }

  /* ------------------------------- Comida ------------------------------- */
  const foodGeo = new THREE.SphereGeometry(0.38, 24, 18);
  const foodMat = new THREE.MeshStandardMaterial({
    color: 0xff5a1f,
    emissive: 0xff4d00,
    emissiveIntensity: 1.6,
    roughness: 0.25,
    metalness: 0.1
  });
  const foodMesh = new THREE.Mesh(foodGeo, foodMat);
  foodMesh.castShadow = true;
  foodMesh.position.set(0, FOOD_Y, 0);

  const foodLight = new THREE.PointLight(0xff6a1a, 6, 7, 2);
  foodLight.position.set(0, 0.25, 0);
  foodMesh.add(foodLight);
  scene.add(foodMesh);

  /* ------------------------- Estado interno de animación ----------------- */
  const headWorld = new THREE.Vector3(0, CELL_Y, 0);
  const camTarget = new THREE.Vector3(0, 0, 0);
  const camPos = camera.position.clone();
  const desiredTarget = new THREE.Vector3(0, 0, 0);
  const desiredPos = new THREE.Vector3(0, 16, 15);

  let elapsed = 0;
  let lastTime = (typeof performance !== 'undefined' ? performance.now() : Date.now());

  /* ---------------------- sync(state): serpiente + comida ---------------- */
  function sync(state) {
    if (!state) return;

    const snake = Array.isArray(state.snake) ? state.snake : [];

    // Asegurar hueco en el pool para todos los segmentos
    const neededBodies = Math.max(0, snake.length - 1);
    while (bodyPool.length < neededBodies) acquireBodyMesh();

    // Cabeza
    if (snake.length > 0 && snake[0]) {
      const hx = cellToX(snake[0].x);
      const hz = cellToZ(snake[0].z);
      headMesh.visible = true;
      headMesh.position.set(hx, CELL_Y, hz);
      headWorld.set(hx, CELL_Y, hz);

      // Orientar la cabeza hacia el cuello (si existe)
      if (snake.length > 1 && snake[1]) {
        const nx = cellToX(snake[1].x);
        const nz = cellToZ(snake[1].z);
        const dx = hx - nx;
        const dz = hz - nz;
        if (dx !== 0 || dz !== 0) {
          headMesh.rotation.y = Math.atan2(dx, dz);
        }
      }
    } else {
      headMesh.visible = false;
      headWorld.set(0, CELL_Y, 0);
    }

    // Cuerpo (segmentos 1..n), reutilizando mallas del pool
    for (let i = 0; i < bodyPool.length; i++) {
      const seg = snake[i + 1];
      const mesh = bodyPool[i];
      if (seg) {
        mesh.visible = true;
        mesh.position.set(cellToX(seg.x), CELL_Y, cellToZ(seg.z));
        // Ligero estrechamiento hacia la cola para dar forma
        const s = Math.max(0.82, 1 - i * 0.006);
        mesh.scale.setScalar(s);
      } else {
        mesh.visible = false;
      }
    }

    // Comida
    if (state.food && typeof state.food.x === 'number' && typeof state.food.z === 'number') {
      foodMesh.visible = true;
      foodMesh.position.x = cellToX(state.food.x);
      foodMesh.position.z = cellToZ(state.food.z);
    } else {
      foodMesh.visible = false;
    }
  }

  /* ------------------------ Seguimiento de cámara ----------------------- */
  function updateCamera(dt) {
    const bodyCount = bodyPool.length;
    const dist = Math.min(CAM_MAX_DIST, CAM_MIN_DIST + bodyCount * 0.08);
    const height = Math.min(16.5, 13 + bodyCount * 0.05);

    // El objetivo persigue a la cabeza suavemente, pero atenuado para no perder el tablero
    desiredTarget.set(headWorld.x * 0.55, 0, headWorld.z * 0.55);
    desiredPos.set(desiredTarget.x, height, desiredTarget.z + dist);

    const targetAlpha = 1 - Math.exp(-dt * 5);
    const posAlpha = 1 - Math.exp(-dt * 3.5);
    camTarget.lerp(desiredTarget, targetAlpha);
    camPos.lerp(desiredPos, posAlpha);

    camera.position.copy(camPos);
    camera.lookAt(camTarget.x, 0.3, camTarget.z);
  }

  /* ---------------------------- render(): dibujo ------------------------- */
  function render() {
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    let dt = (now - lastTime) / 1000;
    lastTime = now;
    if (!isFinite(dt) || dt < 0) dt = 0;
    dt = Math.min(dt, 0.1);
    elapsed += dt;

    updateCamera(dt);

    // Animación de la comida: flota, gira y pulsa
    if (foodMesh.visible) {
      foodMesh.position.y = FOOD_Y + Math.sin(elapsed * 3) * 0.08;
      foodMesh.rotation.y += dt * 1.6;
      const pulse = 1 + Math.sin(elapsed * 6) * 0.06;
      foodMesh.scale.setScalar(pulse);
    }

    renderer.render(scene, camera);
  }

  /* --------------------------- resize(): tamaño -------------------------- */
  function resize() {
    let w = canvas.clientWidth || (canvas.parentElement && canvas.parentElement.clientWidth) || 0;
    let h = canvas.clientHeight || (canvas.parentElement && canvas.parentElement.clientHeight) || 0;
    if (!w) w = (typeof window !== 'undefined' ? window.innerWidth : 800);
    if (!h) h = (typeof window !== 'undefined' ? window.innerHeight : 600);
    const width = Math.max(1, Math.floor(w));
    const height = Math.max(1, Math.floor(h));

    renderer.setPixelRatio(Math.min((typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1, 2));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  /* -------------------- dispose(): liberar recursos GPU ------------------ */
  function dispose() {
    const seenGeos = new Set();
    const seenMats = new Set();

    scene.traverse(function (obj) {
      if (!obj) return;
      if (obj.geometry && !seenGeos.has(obj.geometry)) {
        seenGeos.add(obj.geometry);
        obj.geometry.dispose();
      }
      const mats = Array.isArray(obj.material) ? obj.material : (obj.material ? [obj.material] : []);
      for (let i = 0; i < mats.length; i++) {
        if (mats[i] && !seenMats.has(mats[i])) {
          seenMats.add(mats[i]);
          mats[i].dispose();
        }
      }
    });

    bodyPool.length = 0;
    if (renderer) {
      if (typeof renderer.renderLists !== 'undefined' && renderer.renderLists && renderer.renderLists.dispose) {
        renderer.renderLists.dispose();
      }
      renderer.dispose();
    }
    scene.clear();
  }

  // Ajuste inicial
  resize();

  return {
    scene: scene,
    camera: camera,
    renderer: renderer,
    sync: sync,
    render: render,
    resize: resize,
    dispose: dispose
  };
}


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


/* ==========================================================================
   Integración y arranque (subagente 5/6 · Ingeniero de integración y release)
   ========================================================================== */
(function bootstrap() {
  const canvas = document.getElementById('game-canvas');
  if (!canvas) {
    console.error('No se encontró el canvas #game-canvas');
    return;
  }

  let ui = null;

  const engine = createEngine(canvas);
  const game = createGame({
    gridSize: 20,
    onScore: function (score) {
      if (ui) ui.updateScore(score);
    },
    onGameOver: function (score) {
      if (ui) ui.showGameOver(score);
    }
  });

  ui = initControls({
    onDirection: function (dir) {
      game.setDirection(dir);
    },
    onStart: function () {
      ui.hideAllOverlays();
      game.reset();
      game.start();
    },
    onRestart: function () {
      ui.hideAllOverlays();
      game.reset();
      game.start();
    }
  });

  // Estado inicial: pantalla de inicio visible y puntuación a cero
  ui.showStart();
  ui.updateScore(0);

  window.addEventListener('resize', function () {
    engine.resize();
  });

  const MAX_DELTA = 100;
  let lastTime = null;

  function loop(now) {
    if (lastTime === null) lastTime = now;
    const rawDelta = now - lastTime;
    lastTime = now;
    // Acotado: evita saltos gigantes al volver de una pestaña en segundo plano
    const deltaMs = Math.max(0, Math.min(rawDelta, MAX_DELTA));

    game.update(deltaMs);
    engine.sync(game.getState());
    engine.render();

    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);
})();

  