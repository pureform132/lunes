import { useEffect, useRef } from 'react';
import '../styles/garden.css';

/*
 * Fondo pixel-art de jardín japonés: cielo por bandas, luna creciente (noche) o
 * sol pálido (día), estrellas tenues, cerezo en flor con tronco y ramas, musgo
 * y pétalos cayendo. Se dibuja sobre una rejilla lógica de 4 px por bloque y se
 * escala sin suavizado (image-rendering: pixelated), a ~30 fps, con ImageData.
 */

type RGB = [number, number, number];

interface Pixel {
  x: number;
  y: number;
  color: RGB;
  sway: number;
  phase: number;
}

interface Sparkle {
  x: number;
  y: number;
  phase: number;
  speed: number;
}

interface Star {
  x: number;
  y: number;
  phase: number;
  speed: number;
}

interface Petal {
  x: number;
  y: number;
  vx: number;
  vy: number;
  amp: number;
  freq: number;
  phase: number;
  size: number;
  color: RGB;
  alpha: number;
  age: number;
  life: number;
}

interface Palette {
  dark: boolean;
  sky: RGB;
  skyDeep: RGB;
  moon: RGB;
  moonGlow: RGB;
  star: RGB;
  wood: RGB;
  woodDark: RGB;
  woodLight: RGB;
  sakuraSoft: RGB;
  sakura: RGB;
  sakuraDeep: RGB;
  sakuraShadow: RGB;
  petals: RGB[];
  moss: RGB;
  mossDeep: RGB;
  mossDark: RGB;
  gold: RGB;
  paper: RGB;
}

interface TreeScene {
  trunk: Pixel[];
  crown: Pixel[];
  sparkles: Sparkle[];
  baseX: number;
  groundH: number;
}

const BLOCK = 4;
const TARGET_FPS = 30;
const FRAME_MS = 1000 / TARGET_FPS;
const PETAL_COUNT = 24;
const STAR_COUNT = 11;

function parseColor(raw: string): RGB | null {
  const value = raw.trim();
  if (!value) return null;
  if (value.startsWith('#')) {
    const hex = value.slice(1);
    if (hex.length === 3) {
      return [
        parseInt(hex[0] + hex[0], 16),
        parseInt(hex[1] + hex[1], 16),
        parseInt(hex[2] + hex[2], 16),
      ];
    }
    if (hex.length >= 6) {
      return [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16),
      ];
    }
    return null;
  }
  const match = value.match(/rgba?\(([^)]+)\)/i);
  if (match) {
    const parts = match[1].split(/[,\s/]+/).map((part) => parseFloat(part));
    if (parts.length >= 3) {
      return [Math.round(parts[0]), Math.round(parts[1]), Math.round(parts[2])];
    }
  }
  return null;
}

function mix(a: RGB, b: RGB, t: number): RGB {
  const k = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ];
}

function hash2(x: number, y: number, seed = 0): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) % 10000) / 10000;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function readToken(styles: CSSStyleDeclaration, name: string, fallback: string): RGB {
  return (
    parseColor(styles.getPropertyValue(name)) ?? parseColor(fallback) ?? [255, 158, 196]
  );
}

function buildPalette(): Palette {
  const root = document.documentElement;
  const styles = getComputedStyle(root);
  const dark = root.dataset.theme === 'dark';

  const sky = readToken(styles, '--garden-sky', dark ? '#1e1424' : '#f7efe1');
  const skyDeep = readToken(styles, '--garden-sky-deep', dark ? '#0c080f' : '#e6d6bc');
  const sakura = readToken(styles, '--sakura', dark ? '#ff9ec4' : '#d6487f');
  const sakuraSoft = readToken(styles, '--sakura-soft', dark ? '#ffc4dc' : '#e98cb0');
  const sakuraDeep = readToken(styles, '--sakura-deep', dark ? '#d4558a' : '#7e2248');
  const wood = readToken(styles, '--wood', dark ? '#8a5a3a' : '#7a4a2a');
  const woodDark = readToken(styles, '--wood-dark', dark ? '#5a3a24' : '#4e2e18');
  const moss = readToken(styles, '--moss', dark ? '#a3c47c' : '#4f7a45');
  const mossDeep = readToken(styles, '--moss-deep', dark ? '#5d8a4f' : '#355a30');
  const mossDark = readToken(styles, '--moss-dark', dark ? '#2f4a2c' : '#24401f');
  const gold = readToken(styles, '--gold', dark ? '#e8c27a' : '#a8751b');
  const ink = readToken(styles, '--ink', dark ? '#f3e9df' : '#2a1c20');
  const paper = readToken(styles, '--paper', dark ? '#120d14' : '#f3ebdc');
  const paper2 = readToken(styles, '--paper-2', dark ? '#221828' : '#fbf6ec');

  const moon = dark ? mix(ink, gold, 0.32) : mix(gold, paper2, 0.52);
  const moonGlow = dark ? mix(moon, sky, 0.72) : mix(gold, sky, 0.68);
  const star = dark ? mix(ink, gold, 0.35) : mix(gold, sky, 0.35);

  const sakuraShadow = mix(sakuraDeep, skyDeep, dark ? 0.48 : 0.32);
  const woodLight = mix(wood, paper, dark ? 0.22 : 0.34);

  const petals: RGB[] = dark
    ? [sakuraSoft, sakura, mix(sakura, [255, 255, 255], 0.35), sakuraDeep]
    : [sakura, sakuraDeep, mix(sakura, paper, 0.28), sakuraSoft];

  return {
    dark,
    sky,
    skyDeep,
    moon,
    moonGlow,
    star,
    wood,
    woodDark,
    woodLight,
    sakuraSoft,
    sakura,
    sakuraDeep,
    sakuraShadow,
    petals,
    moss,
    mossDeep,
    mossDark,
    gold,
    paper,
  };
}

function setPixel(
  data: Uint8ClampedArray,
  cols: number,
  rows: number,
  x: number,
  y: number,
  color: RGB,
): void {
  if (x < 0 || y < 0 || x >= cols || y >= rows) return;
  const index = (y * cols + x) * 4;
  data[index] = color[0];
  data[index + 1] = color[1];
  data[index + 2] = color[2];
  data[index + 3] = 255;
}

function blendPixel(
  data: Uint8ClampedArray,
  cols: number,
  rows: number,
  x: number,
  y: number,
  color: RGB,
  alpha: number,
): void {
  if (x < 0 || y < 0 || x >= cols || y >= rows || alpha <= 0) return;
  const a = Math.min(1, alpha);
  const index = (y * cols + x) * 4;
  data[index] = Math.round(data[index] + (color[0] - data[index]) * a);
  data[index + 1] = Math.round(data[index + 1] + (color[1] - data[index + 1]) * a);
  data[index + 2] = Math.round(data[index + 2] + (color[2] - data[index + 2]) * a);
  data[index + 3] = 255;
}

function drawSky(data: Uint8ClampedArray, cols: number, rows: number, palette: Palette): void {
  const bands = 8;
  for (let y = 0; y < rows; y += 1) {
    const pos = (y / rows) * bands;
    const band = Math.min(bands - 1, Math.floor(pos));
    const frac = pos - band;
    const base = mix(palette.sky, palette.skyDeep, band / (bands - 1));
    const next = mix(palette.sky, palette.skyDeep, Math.min(bands - 1, band + 1) / (bands - 1));
    for (let x = 0; x < cols; x += 1) {
      const dither = frac > 0.86 && ((x + y) & 1) === 0;
      setPixel(data, cols, rows, x, y, dither ? next : base);
    }
  }
}

function drawMoon(data: Uint8ClampedArray, cols: number, rows: number, palette: Palette): void {
  // A la derecha de la zona de contenido y a la izquierda de la copa del cerezo.
  const cx = Math.round(cols * 0.69);
  const cy = Math.round(rows * 0.105);
  const r = Math.max(6, Math.round(Math.min(cols, rows) * 0.034));
  const halo = palette.dark ? 6 : 5;

  for (let y = cy - r - halo; y <= cy + r + halo; y += 1) {
    for (let x = cx - r - halo; x <= cx + r + halo; x += 1) {
      const distance = Math.hypot(x - cx, y - cy);
      if (distance <= r + halo && distance > r) {
        const fade = 1 - (distance - r) / halo;
        if ((x + y) % 2 === 0 && hash2(x, y, 31) < fade * 0.75) {
          blendPixel(data, cols, rows, x, y, palette.moonGlow, fade * (palette.dark ? 0.34 : 0.42));
        }
      }
    }
  }

  if (palette.dark) {
    // Luna creciente: disco menos otro disco desplazado arriba a la derecha.
    for (let y = cy - r; y <= cy + r; y += 1) {
      for (let x = cx - r; x <= cx + r; x += 1) {
        const outer = Math.hypot(x - cx, y - cy);
        const cut = Math.hypot(x - (cx + r * 0.46), y - (cy - r * 0.28));
        if (outer <= r + 0.2 && cut > r * 0.86) {
          setPixel(data, cols, rows, x, y, palette.moon);
        }
      }
    }
    return;
  }

  // Sol pálido de día.
  for (let y = cy - r; y <= cy + r; y += 1) {
    for (let x = cx - r; x <= cx + r; x += 1) {
      const distance = Math.hypot(x - cx, y - cy);
      if (distance <= r) {
        const color = distance > r - 1.5 ? mix(palette.moon, palette.moonGlow, 0.45) : palette.moon;
        setPixel(data, cols, rows, x, y, color);
      }
    }
  }
}

function makeStars(cols: number, rows: number): Star[] {
  const rand = mulberry32(0x77aa);
  const stars: Star[] = [];
  for (let index = 0; index < STAR_COUNT; index += 1) {
    stars.push({
      x: Math.floor(rand() * (cols - 2)) + 1,
      y: Math.floor(rand() * Math.max(1, rows * 0.6)) + 1,
      phase: rand() * Math.PI * 2,
      speed: 0.6 + rand() * 1.6,
    });
  }
  return stars;
}

function drawStars(
  data: Uint8ClampedArray,
  cols: number,
  rows: number,
  stars: Star[],
  palette: Palette,
  time: number,
): void {
  for (const star of stars) {
    const twinkle = 0.5 + 0.5 * Math.sin(time * star.speed + star.phase);
    const alpha = palette.dark ? 0.25 + twinkle * 0.75 : 0.14 + twinkle * 0.26;
    blendPixel(data, cols, rows, star.x, star.y, palette.star, alpha);
    if (palette.dark && twinkle > 0.82) {
      blendPixel(data, cols, rows, star.x + 1, star.y, palette.star, 0.36);
      blendPixel(data, cols, rows, star.x - 1, star.y, palette.star, 0.36);
      blendPixel(data, cols, rows, star.x, star.y + 1, palette.star, 0.36);
      blendPixel(data, cols, rows, star.x, star.y - 1, palette.star, 0.36);
    }
  }
}

function drawGround(
  data: Uint8ClampedArray,
  cols: number,
  rows: number,
  palette: Palette,
  baseX: number,
  groundH: number,
): void {
  const top = rows - groundH;
  for (let y = top; y < rows; y += 1) {
    const depth = (y - top) / Math.max(1, groundH);
    for (let x = 0; x < cols; x += 1) {
      const noise = hash2(x, y, 23);
      let color: RGB = palette.mossDeep;
      if (noise > 0.6) color = palette.mossDark;
      else if (noise < 0.14) color = palette.moss;
      if (depth > 0.72) color = palette.mossDark;
      setPixel(data, cols, rows, x, y, color);
    }
  }

  // Montículo de musgo y hierba alrededor de la base del cerezo.
  const moundW = 34;
  for (let dx = -moundW; dx <= moundW; dx += 1) {
    const x = baseX + dx;
    if (x < 0 || x >= cols) continue;
    const factor = 1 - Math.abs(dx) / moundW;
    const bump = Math.round(factor * factor * 4);
    for (let k = 0; k <= bump; k += 1) {
      const y = top - k;
      const noise = hash2(x, y, 41);
      const color =
        k === bump && noise > 0.45
          ? palette.moss
          : noise < 0.35
            ? palette.moss
            : noise < 0.78
              ? palette.mossDeep
              : palette.mossDark;
      setPixel(data, cols, rows, x, y, color);
    }
  }

  // Briznas sueltas de hierba.
  for (let x = 3; x < cols - 3; x += 1) {
    const blade = hash2(x, 7, 59);
    if (blade > 0.72) {
      const height = blade > 0.9 ? 2 : 1;
      for (let k = 1; k <= height; k += 1) {
        setPixel(data, cols, rows, x, top - 1 - k + 1, k === height ? palette.moss : palette.mossDeep);
      }
    }
  }
}

function buildTree(cols: number, rows: number, palette: Palette): TreeScene {
  const trunk: Pixel[] = [];
  const crown: Pixel[] = [];
  const sparkles: Sparkle[] = [];
  const groundH = Math.max(3, Math.round(rows * 0.02));
  const baseY = rows - groundH - 1;
  const scale = Math.max(0.74, Math.min(1.1, rows / 205));
  const baseX = Math.round(cols * 0.78);
  const trunkH = Math.round(rows * 0.36);
  const topY = baseY - trunkH;

  // Tronco con ligera inclinación, ensanchado en las raíces y vetas de corteza.
  for (let y = baseY; y >= topY; y -= 1) {
    const t = (baseY - y) / trunkH;
    const lean = -Math.sin(t * 2.1) * 4 * scale - t * 5 * scale;
    const cx = baseX + lean;
    const rootFlare = t < 0.14 ? Math.pow((0.14 - t) / 0.14, 2) * 3.6 * scale : 0;
    const halfW = (Math.max(1.2, 4.2 * (1 - t) + 1.2) + rootFlare) * scale;
    const from = Math.floor(cx - halfW);
    const to = Math.ceil(cx + halfW);
    for (let x = from; x <= to; x += 1) {
      if (x < 0 || x >= cols) continue;
      const edge = (x - cx) / Math.max(1, halfW);
      const grain = hash2(x, y, 7);
      let color = palette.wood;
      if (edge < -0.35) color = palette.woodLight;
      else if (edge > 0.3) color = palette.woodDark;
      if (grain > 0.8) color = palette.woodDark;
      else if (grain < 0.12) color = palette.woodLight;
      trunk.push({ x, y, color, sway: t * 0.55, phase: 0 });
    }
  }

  // Ramas que salen del tronco y se abren hacia la copa.
  const branches = [
    { t: 0.5, dir: 1, length: 26, rise: 12, thick: true },
    { t: 0.6, dir: -1, length: 30, rise: 10, thick: true },
    { t: 0.76, dir: -1, length: 23, rise: 13, thick: true },
    { t: 0.82, dir: 1, length: 24, rise: 14, thick: false },
    { t: 0.95, dir: -1, length: 13, rise: 12, thick: false },
  ];
  for (const branch of branches) {
    const startY = baseY - Math.round(trunkH * branch.t);
    const startLean = -Math.sin(branch.t * 2.1) * 4 * scale - branch.t * 5 * scale;
    const startX = baseX + startLean;
    const steps = Math.max(4, Math.round(branch.length * scale));
    for (let i = 0; i <= steps; i += 1) {
      const progress = i / steps;
      const bx = Math.round(startX + branch.dir * i);
      const by = Math.round(startY - (i * branch.rise) / branch.length - Math.sin(progress * Math.PI) * 2);
      const thick = branch.thick && progress < 0.6 ? 1 : 0;
      for (let offset = 0; offset <= thick; offset += 1) {
        const x = bx;
        const y = by + offset;
        if (x < 0 || x >= cols || y < 0 || y >= rows) continue;
        trunk.push({
          x,
          y,
          color: hash2(x, y, 11) > 0.48 ? palette.wood : palette.woodDark,
          sway: 0.55 + progress * 0.6,
          phase: branch.dir,
        });
      }
      if (i > steps * 0.42 && i % 5 === 0) {
        for (let k = 1; k <= 3; k += 1) {
          const tx = bx + branch.dir * Math.round(k * 0.4);
          const ty = by - k;
          if (tx >= 0 && tx < cols && ty >= 0 && ty < rows) {
            trunk.push({
              x: tx,
              y: ty,
              color: palette.woodDark,
              sway: 0.65 + progress * 0.6,
              phase: branch.dir,
            });
          }
        }
      }
    }
  }

  // Copa: racimos de flores con 4 tonos de rosa y dithering ordenado por ruido.
  const topX = baseX - 8.45 * scale;
  const clusters = [
    { dx: -16, dy: 4, r: 15, shade: 0.08, phase: 1.1 },
    { dx: 17, dy: 3, r: 15, shade: 0.1, phase: 2.3 },
    { dx: -38, dy: 16, r: 12, shade: 0.16, phase: 3.2 },
    { dx: 38, dy: 15, r: 12, shade: 0.16, phase: 4.1 },
    { dx: -16, dy: 22, r: 12, shade: 0.2, phase: 5.0 },
    { dx: 17, dy: 24, r: 11, shade: 0.2, phase: 5.8 },
    { dx: 0, dy: 12, r: 13, shade: 0.12, phase: 0.6 },
    { dx: 1, dy: -8, r: 15, shade: 0, phase: 0 },
  ];

  for (const cluster of clusters) {
    const cx = Math.round(topX + cluster.dx * scale);
    const cy = Math.round(topY + cluster.dy * scale);
    const r = Math.max(7, Math.round(cluster.r * scale));
    for (let y = cy - r - 2; y <= cy + r + 2; y += 1) {
      for (let x = cx - r - 2; x <= cx + r + 2; x += 1) {
        if (x < 1 || x >= cols - 1 || y < 1 || y >= rows - 1) continue;
        const dx = (x - cx) / r;
        const dy = (y - cy) / r;
        const distance = Math.hypot(dx, dy);
        const angle = Math.atan2(dy, dx);
        const edge = 1 + 0.14 * Math.sin(angle * 5 + cluster.phase) + 0.08 * Math.sin(angle * 9 + cluster.phase * 2);
        if (distance > edge) continue;
        const noise = hash2(x, y, Math.round(cluster.phase * 100) + 3);
        if (distance > 0.7 && noise < 0.24) continue;
        const tone =
          ((y - (cy - r)) / (2 * r)) * 0.62 +
          ((x - (cx - r)) / (2 * r)) * 0.38 +
          cluster.shade * 0.4;
        const dithered = tone + (noise - 0.5) * 0.34;
        let color: RGB;
        if (dithered < 0.24) color = palette.sakuraSoft;
        else if (dithered < 0.5) color = palette.sakura;
        else if (dithered < 0.78) color = palette.sakuraDeep;
        else color = palette.sakuraShadow;
        crown.push({
          x,
          y,
          color,
          sway: 0.5 + Math.max(0, Math.min(1, (baseY - y) / (rows * 0.42))) * 1.9,
          phase: cluster.phase,
        });
      }
    }
  }

  const sparkleRand = mulberry32(0x91ac);
  for (let index = 0; index < 18 && crown.length > 0; index += 1) {
    const pixel = crown[Math.floor(sparkleRand() * crown.length)];
    sparkles.push({
      x: pixel.x,
      y: pixel.y,
      phase: sparkleRand() * Math.PI * 2,
      speed: 0.9 + sparkleRand() * 1.8,
    });
  }

  return { trunk, crown, sparkles, baseX, groundH };
}

function drawTree(
  data: Uint8ClampedArray,
  cols: number,
  rows: number,
  tree: TreeScene,
  palette: Palette,
  time: number,
): void {
  for (const pixel of tree.trunk) {
    const offset = Math.round(Math.sin(time * 0.8 + pixel.y * 0.05 + pixel.phase * 0.4) * pixel.sway);
    setPixel(data, cols, rows, pixel.x + offset, pixel.y, pixel.color);
  }
  for (const pixel of tree.crown) {
    const offset = Math.round(
      Math.sin(time * 0.9 + pixel.y * 0.075 + pixel.phase * 0.35) * pixel.sway,
    );
    setPixel(data, cols, rows, pixel.x + offset, pixel.y, pixel.color);
  }

  // Flores que parpadean de vez en cuando en la copa.
  const bright = mix(palette.sakuraSoft, [255, 255, 255], palette.dark ? 0.42 : 0.3);
  for (const sparkle of tree.sparkles) {
    const pulse = Math.pow(Math.max(0, Math.sin(time * sparkle.speed + sparkle.phase)), 5);
    if (pulse < 0.06) continue;
    const offset = Math.round(
      Math.sin(time * 0.9 + sparkle.y * 0.075 + sparkle.phase * 0.35) * 1.6,
    );
    blendPixel(data, cols, rows, sparkle.x + offset, sparkle.y, bright, pulse * 0.85);
    if (pulse > 0.55) {
      const side = (pulse - 0.55) * 1.4;
      blendPixel(data, cols, rows, sparkle.x + offset + 1, sparkle.y, bright, side);
      blendPixel(data, cols, rows, sparkle.x + offset - 1, sparkle.y, bright, side);
      blendPixel(data, cols, rows, sparkle.x + offset, sparkle.y + 1, bright, side);
      blendPixel(data, cols, rows, sparkle.x + offset, sparkle.y - 1, bright, side);
    }
  }
}

function spawnPetal(
  cols: number,
  rows: number,
  palette: Palette,
  rand: () => number,
  initial: boolean,
): Petal {
  return {
    x: rand() * cols,
    y: initial ? rand() * rows : -rand() * 8 - 2,
    vx: (rand() - 0.35) * 6,
    vy: 7 + rand() * 11,
    amp: 1.5 + rand() * 3.5,
    freq: 0.5 + rand() * 1.1,
    phase: rand() * Math.PI * 2,
    size: rand() < 0.35 ? 2 : 1,
    color: palette.petals[Math.floor(rand() * palette.petals.length)],
    alpha: 0.55 + rand() * 0.45,
    age: initial ? rand() * 6 : 0,
    life: 10 + rand() * 12,
  };
}

function makePetals(
  cols: number,
  rows: number,
  palette: Palette,
  rand: () => number,
): Petal[] {
  const petals: Petal[] = [];
  for (let index = 0; index < PETAL_COUNT; index += 1) {
    petals.push(spawnPetal(cols, rows, palette, rand, true));
  }
  return petals;
}

function updatePetals(
  petals: Petal[],
  cols: number,
  rows: number,
  palette: Palette,
  dt: number,
  rand: () => number,
): void {
  for (let index = 0; index < petals.length; index += 1) {
    const petal = petals[index];
    petal.age += dt;
    petal.y += petal.vy * dt;
    petal.x += (petal.vx + Math.sin(petal.age * petal.freq + petal.phase) * petal.amp * 1.2) * dt;
    if (petal.x < -2) petal.x += cols + 4;
    if (petal.x > cols + 2) petal.x -= cols + 4;
    if (petal.y > rows + 3 || petal.age > petal.life) {
      petals[index] = spawnPetal(cols, rows, palette, rand, false);
      petals[index].age = 0;
    }
  }
}

function drawPetals(
  data: Uint8ClampedArray,
  cols: number,
  rows: number,
  petals: Petal[],
): void {
  for (const petal of petals) {
    const x = Math.round(petal.x);
    const y = Math.round(petal.y);
    const fadeIn = Math.min(1, petal.age / 0.9);
    const fadeOut = Math.min(1, Math.max(0, (rows + 2 - petal.y) / Math.max(1, rows * 0.1)));
    const shimmer = 0.78 + 0.22 * Math.sin(petal.age * 2.2 + petal.phase);
    const alpha = petal.alpha * fadeIn * fadeOut * shimmer;
    if (alpha <= 0.02) continue;
    blendPixel(data, cols, rows, x, y, petal.color, alpha);
    if (petal.size > 1) {
      blendPixel(data, cols, rows, x + 1, y, petal.color, alpha * 0.72);
      blendPixel(data, cols, rows, x, y + 1, petal.color, alpha * 0.45);
    }
  }
}

export function SakuraBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cols = 0;
    let rows = 0;
    let image: ImageData | null = null;
    let palette = buildPalette();
    let tree: TreeScene | null = null;
    let stars: Star[] = [];
    let petals: Petal[] = [];
    let raf = 0;
    let lastTime = 0;
    let lastDraw = 0;
    let time = 0;
    let disposed = false;
    const random = mulberry32(0x1a2b3c);
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

    const isReduced = (): boolean =>
      document.documentElement.dataset.motion === 'reduced' || motionQuery.matches;

    const setup = (): void => {
      const nextCols = Math.max(96, Math.ceil(window.innerWidth / BLOCK));
      const nextRows = Math.max(64, Math.ceil(window.innerHeight / BLOCK));
      if (nextCols === cols && nextRows === rows) return;
      cols = nextCols;
      rows = nextRows;
      canvas.width = cols;
      canvas.height = rows;
      image = ctx.createImageData(cols, rows);
      ctx.imageSmoothingEnabled = false;
      palette = buildPalette();
      tree = buildTree(cols, rows, palette);
      stars = makeStars(cols, rows);
      petals = makePetals(cols, rows, palette, random);
    };

    const renderFrame = (t: number): void => {
      if (!image || !tree) return;
      const data = image.data;
      drawSky(data, cols, rows, palette);
      drawStars(data, cols, rows, stars, palette, t);
      drawMoon(data, cols, rows, palette);
      drawGround(data, cols, rows, palette, tree.baseX, tree.groundH);
      drawTree(data, cols, rows, tree, palette, t);
      drawPetals(data, cols, rows, petals);
      ctx.putImageData(image, 0, 0);
    };

    const stop = (): void => {
      if (raf) {
        window.cancelAnimationFrame(raf);
        raf = 0;
      }
    };

    const tick = (now: number): void => {
      raf = 0;
      if (disposed) return;
      if (isReduced()) {
        renderFrame(1.7);
        return;
      }
      const elapsed = lastTime ? Math.min(0.1, (now - lastTime) / 1000) : 0;
      lastTime = now;
      if (now - lastDraw >= FRAME_MS - 1) {
        time += elapsed;
        updatePetals(petals, cols, rows, palette, elapsed, random);
        renderFrame(time);
        lastDraw = now;
      }
      raf = window.requestAnimationFrame(tick);
    };

    const start = (): void => {
      stop();
      lastTime = 0;
      lastDraw = 0;
      if (isReduced()) {
        renderFrame(1.7);
      } else {
        raf = window.requestAnimationFrame(tick);
      }
    };

    const rebuild = (): void => {
      palette = buildPalette();
      if (tree) {
        tree = buildTree(cols, rows, palette);
        petals = makePetals(cols, rows, palette, random);
      }
      if (isReduced()) renderFrame(1.7);
    };

    setup();
    start();

    const onResize = (): void => {
      setup();
      if (isReduced()) renderFrame(1.7);
    };
    const onMotionChange = (): void => start();

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.attributeName === 'data-theme') rebuild();
        if (mutation.attributeName === 'data-motion') start();
      }
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-motion'],
    });

    window.addEventListener('resize', onResize);
    motionQuery.addEventListener('change', onMotionChange);

    return () => {
      disposed = true;
      stop();
      observer.disconnect();
      window.removeEventListener('resize', onResize);
      motionQuery.removeEventListener('change', onMotionChange);
    };
  }, []);

  return <canvas ref={canvasRef} className="garden-canvas" aria-hidden="true" />;
}
