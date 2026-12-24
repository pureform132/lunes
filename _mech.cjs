const fs = require("fs");
const html = fs.readFileSync("mario.html", "utf8");
let code = html.match(/<script>([\s\S]*)<\/script>/)[1];
code = code.replace(/\}\)\(\);\s*$/,
  `window.__t = {
    state: () => state,
    player: () => player,
    enemies: () => enemies,
    items: () => items,
    level: () => level,
    fireballs: () => fireballs,
    setPlayer: (x, y) => { player.x = x; player.y = y; player.vx = 0; player.vy = 0; },
    setBig: (b) => { player.big = b; player.h = b ? 44 : 28; },
    setFire: (b) => { player.fire = b; },
    tileAt: (tx, ty) => level.rows[ty][tx],
    killEnemies: (x0, x1) => { enemies.forEach(e => { if (e.x >= x0 && e.x <= x1) e.dead = true; }); },
    findEnemy: (type) => enemies.find(e => e.type === type && !e.dead),
    clearCoins: () => { for (let y = 0; y < level.h; y++) for (let x = 0; x < level.w; x++) if (level.rows[y][x] === "C") level.rows[y][x] = " "; }
  }; })();`);

const handlers = {};
const noop = () => {};
const ctxStub = new Proxy({}, {
  get(t, k) {
    if (k === "createLinearGradient") return () => ({ addColorStop: noop });
    if (k === "measureText") return () => ({ width: 10 });
    return t[k] !== undefined ? t[k] : noop;
  },
  set(t, k, v) { t[k] = v; return true; }
});
const canvasStub = { width: 800, height: 480, style: {}, getContext: () => ctxStub };
const elements = { game: canvasStub, touch: { style: {} }, tL: { addEventListener: noop }, tR: { addEventListener: noop }, tA: { addEventListener: noop }, tB: { addEventListener: noop } };
global.document = { getElementById: (id) => elements[id] };
global.window = { addEventListener: (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); }, innerWidth: 1200, innerHeight: 800 };
let rafCb = null;
global.requestAnimationFrame = (cb) => { rafCb = cb; };
global.AudioContext = undefined; global.webkitAudioContext = undefined;
global.setInterval = () => 0; global.clearInterval = noop;
eval(code);

function key(type, codeName) { (handlers[type] || []).forEach(fn => fn({ code: codeName, preventDefault: noop, repeat: false })); }
let t = 0;
function tick(n) { for (let i = 0; i < n; i++) { t += 16.6667; const cb = rafCb; rafCb = null; cb(t); } }
function press(code) { key("keydown", code); }
function release(code) { key("keyup", code); }

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log("PASS  " + name); }
  else { fail++; console.log("FAIL  " + name + (extra ? "  -> " + extra : "")); }
}

// --- iniciar ---
tick(3);
press("Enter"); release("Enter");
tick(100);
check("modo playing tras la intro", window.__t.state().mode === "playing", window.__t.state().mode);

// --- 1. Salto ---
const y0 = window.__t.player().y;
press("Space"); tick(1);
check("salta al pulsar salto", window.__t.player().vy < -10, window.__t.player().vy);
tick(20); release("Space"); tick(60);
check("vuelve al suelo", window.__t.player().onGround === true, window.__t.player().y);

// --- 2. Bloque ? ---
// Buscamos un bloque ? y colocamos al jugador debajo
const lvl = window.__t.level();
let qx = -1, qy = -1;
for (let y = 0; y < lvl.h && qx < 0; y++) for (let x = 0; x < lvl.w; x++) if (lvl.rows[y][x] === "?") { qx = x; qy = y; break; }
check("hay bloque ? en el nivel", qx >= 0, qx + "," + qy);
window.__t.clearCoins();
window.__t.killEnemies(0, 2000);
const coinsBefore = window.__t.state().coins;
window.__t.setPlayer(qx * 32 + 5, (qy + 1) * 32 + 1); // justo debajo del bloque
press("Space"); tick(1); release("Space"); tick(30);
check("bloque ? se convierte en U", window.__t.tileAt(qx, qy) === "U", window.__t.tileAt(qx, qy));
check("moneda sumada al golpear ?", window.__t.state().coins === coinsBefore + 1, window.__t.state().coins);
tick(60);

// --- 3. Bloque M -> seta -> grande ---
const m2 = findTile("M");
function findTile(ch) {
  const L = window.__t.level();
  for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) if (L.rows[y][x] === ch) return { x, y };
  return null;
}
check("hay bloque M en el nivel", !!m2, JSON.stringify(m2));
window.__t.setPlayer(m2.x * 32 + 5, (m2.y + 1) * 32 + 1);
press("Space"); tick(1); release("Space"); tick(30);
check("bloque M se convierte en U", window.__t.tileAt(m2.x, m2.y) === "U");
check("aparece seta", window.__t.items().length > 0 && window.__t.items()[0].type === "mushroom", JSON.stringify(window.__t.items().map(i => i.type)));
// esperar que emerja y cogerla
let got = false;
for (let i = 0; i < 200 && !got; i++) {
  const it = window.__t.items()[0];
  if (it) { window.__t.setPlayer(it.x, it.y); tick(1); got = window.__t.player().big; }
  else { tick(1); got = window.__t.player().big; }
}
check("seta -> jugador grande", window.__t.player().big === true, JSON.stringify({ big: window.__t.player().big, items: window.__t.items().length }));

// --- 4. Estar grande rompe ladrillo ---
const brick = findTile("B");
check("hay ladrillo B", !!brick, JSON.stringify(brick));
window.__t.setPlayer(brick.x * 32 + 5, (brick.y + 1) * 32 + 1);
press("Space"); tick(1); release("Space"); tick(30);
check("grande rompe ladrillo", window.__t.tileAt(brick.x, brick.y) === " ", window.__t.tileAt(brick.x, brick.y));
tick(60);

// --- 5. Pisotear goomba ---
const g = window.__t.findEnemy("goomba");
check("hay goomba", !!g);
const score0 = window.__t.state().score;
if (g) {
  // colocar al jugador justo encima, cayendo
  window.__t.setPlayer(g.x + 2, g.y - 40);
  window.__t.player().vy = 6;
  tick(1);
  const p = window.__t.player();
  // avanzar hasta que pise
  for (let i = 0; i < 30 && !g.dead; i++) { window.__t.setPlayer(g.x + 2, g.y - 26); window.__t.player().vy = 6; tick(1); }
  check("goomba muere al pisarlo", g.dead === true, JSON.stringify({ gx: g.x, gy: g.y, dead: g.dead }));
  check("puntos al pisar", window.__t.state().score > score0, window.__t.state().score + " vs " + score0);
  check("rebote al pisar", window.__t.player().vy < 0, window.__t.player().vy);
}

// --- 6. Koopa -> caparazón ---
const k = window.__t.findEnemy("koopa");
check("hay koopa", !!k);
if (k) {
  for (let i = 0; i < 40 && !k.shell; i++) { window.__t.setPlayer(k.x + 2, k.y - 30); window.__t.player().vy = 6; tick(1); }
  check("koopa -> caparazón al pisarlo", k.shell === true, JSON.stringify({ shell: k.shell }));
  // patear
  const kx = k.x;
  window.__t.setPlayer(kx - 24, k.y);
  tick(2);
  check("caparazón se patea", Math.abs(k.vx) > 1, k.vx);
}
tick(30);

// --- 7. Muerte y respawn ---
const livesBefore = window.__t.state().lives;
window.__t.setPlayer(100, 32 * 13); // dentro del suelo no, mejor al vacío
window.__t.setPlayer(100, 32 * 16 + 200);
tick(2);
check("caer al vacío mata", window.__t.state().mode === "dying", window.__t.state().mode);
tick(200);
check("pierde una vida y reaparece", window.__t.state().lives === livesBefore - 1 && window.__t.state().mode === "intro", JSON.stringify({ lives: window.__t.state().lives, mode: window.__t.state().mode }));
tick(100);
check("vuelve a playing", window.__t.state().mode === "playing", window.__t.state().mode);

// --- 8. Bandera -> siguiente nivel ---
window.__t.killEnemies(0, 9999);
const L = window.__t.level();
let fx = -1, fy = -1;
for (let y = 0; y < L.h && fx < 0; y++) for (let x = 0; x < L.w; x++) if (L.rows[y][x] === "F") { fx = x; fy = y; break; }
check("hay bandera", fx >= 0, fx + "," + fy);
window.__t.setPlayer(fx * 32, fy * 32);
tick(1);
check("tocar bandera -> clear", window.__t.state().mode === "clear", window.__t.state().mode);
tick(160);
check("pasa al nivel 2", window.__t.state().level === 1, window.__t.state().level);
tick(100);
check("nivel 2 en playing", window.__t.state().mode === "playing", window.__t.state().mode);

// --- 9. Nivel 2 -> nivel 3 ---
window.__t.killEnemies(0, 9999);
const L2 = window.__t.level();
let fx2 = -1, fy2 = -1;
for (let y = 0; y < L2.h && fx2 < 0; y++) for (let x = 0; x < L2.w; x++) if (L2.rows[y][x] === "F") { fx2 = x; fy2 = y; break; }
window.__t.setPlayer(fx2 * 32, fy2 * 32);
tick(1);
tick(160);
check("pasa al nivel 3", window.__t.state().level === 2, window.__t.state().level);
tick(100);

// --- 10. Nivel 3 -> victoria ---
window.__t.killEnemies(0, 9999);
const L3 = window.__t.level();
let fx3 = -1, fy3 = -1;
for (let y = 0; y < L3.h && fx3 < 0; y++) for (let x = 0; x < L3.w; x++) if (L3.rows[y][x] === "F") { fx3 = x; fy3 = y; break; }
window.__t.setPlayer(fx3 * 32, fy3 * 32);
tick(1);
tick(160);
check("victoria tras nivel 3", window.__t.state().mode === "win", window.__t.state().mode);

console.log("\nRESULTADO: " + pass + " ok, " + fail + " fallos");
process.exit(fail ? 1 : 0);
