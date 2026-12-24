const fs = require("fs");
const html = fs.readFileSync("mario.html", "utf8");
let code = html.match(/<script>([\s\S]*)<\/script>/)[1];
// Instrumentación: exponer estado
code = code.replace(/\}\)\(\);\s*$/, "window.__dbg = function(){ return { mode: state.mode, level: state.level, lives: state.lives, coins: state.coins, score: state.score, time: state.time, px: player ? player.x : -1, py: player ? player.y : -1, big: player ? player.big : false, fire: player ? player.fire : false, enemies: enemies.filter(e=>!e.dead).length, items: items.length }; }; })();");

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
const elements = {
  game: canvasStub, touch: { style: {} },
  tL: { addEventListener: noop }, tR: { addEventListener: noop },
  tA: { addEventListener: noop }, tB: { addEventListener: noop }
};
global.document = { getElementById: (id) => elements[id] };
global.window = {
  addEventListener: (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); },
  innerWidth: 1200, innerHeight: 800
};
let rafCb = null;
global.requestAnimationFrame = (cb) => { rafCb = cb; };
global.AudioContext = undefined;
global.webkitAudioContext = undefined;
global.setInterval = () => 0;
global.clearInterval = noop;

eval(code);

function key(type, codeName) {
  (handlers[type] || []).forEach(fn => fn({ code: codeName, preventDefault: noop, repeat: false }));
}
let t = 0;
function tick(n) {
  for (let i = 0; i < n; i++) {
    t += 16.6667;
    const cb = rafCb; rafCb = null; cb(t);
  }
}
const dbg = () => window.__dbg();
const log = (label) => {
  const d = dbg();
  console.log(label.padEnd(26), JSON.stringify(d));
};
tick(5); log("title");
key("keydown", "Enter"); key("keyup", "Enter");
tick(5); log("intro?");
tick(95); log("playing");

// Bot "god mode" no: jugamos normal, pero reintentamos y contamos niveles alcanzados
key("keydown", "ArrowRight");
key("keydown", "KeyX");
let seenLevels = new Set(), events = [];
let prevLevel = 0, prevMode = "playing";
let jumps = 0;
for (let i = 0; i < 40000; i++) {
  // saltar cuando algo cerca
  if (i % 10 === 0) { key("keydown", "Space"); jumps++; }
  if (i % 10 === 4) { key("keyup", "Space"); }
  tick(1);
  const d = dbg();
  if (d.mode !== prevMode) { events.push(`${i}:${prevMode}->${d.mode} (lvl ${d.level}, lives ${d.lives}, x=${Math.round(d.px)}, score ${d.score})`); prevMode = d.mode; }
  if (d.level !== prevLevel) { seenLevels.add(d.level); prevLevel = d.level; }
  if (d.mode === "gameover" || d.mode === "win") { events.push("END at " + i); break; }
}
console.log("niveles vistos:", [...seenLevels].join(","));
console.log("eventos:\n" + events.slice(0, 40).join("\n"));
log("final");
