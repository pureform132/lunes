const fs = require("fs");
const html = fs.readFileSync("mario.html", "utf8");
let code = html.match(/<script>([\s\S]*)<\/script>/)[1];
code = code.replace(/\}\)\(\);\s*$/, "window.__dbg = function(){ return { mode: state.mode, px: player ? player.x : -1, py: player ? player.y : -1, vx: player ? player.vx : 0, vy: player ? player.vy : 0, g: player ? player.onGround : false, big: player ? player.big : false }; }; window.__tile = function(x,y){ return level.rows[y][x]; }; })();");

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
tick(5);
key("keydown", "Enter"); key("keyup", "Enter");
tick(100);
key("keydown", "ArrowRight"); key("keydown", "KeyX");
let prev = null;
for (let i = 0; i < 200; i++) {
  if (i % 10 === 0) key("keydown", "Space");
  if (i % 10 === 4) key("keyup", "Space");
  tick(1);
  const d = window.__dbg();
  if (i > 130 && i < 185) {
    console.log(i, "x=" + d.px.toFixed(1), "y=" + d.py.toFixed(1), "vx=" + d.vx.toFixed(2), "vy=" + d.vy.toFixed(2), "g=" + d.g, "mode=" + d.mode,
      "tile=" + (d.py >= 0 ? window.__tile(Math.floor(d.px / 32), Math.floor((d.py + 14) / 32)) : "?"));
  }
}
