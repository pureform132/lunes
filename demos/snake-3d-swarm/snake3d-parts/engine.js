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
