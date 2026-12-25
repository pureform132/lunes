/**
 * Procedural Japanese garden rendered with half-block pixels (`▀`): each cell
 * carries two vertical pixels and two colors, doubling vertical resolution.
 * A soft wind (gusts) sways the sakura canopy and pushes the falling petals.
 * Dark mode is night with a crescent moon; light mode is a washi morning with
 * a pale sun. Every pixel is deterministic per (x, y, seed).
 */
import type { Canvas } from "./canvas"
import { mix, type Palette } from "./theme"

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** Deterministic hash in [0, 1). */
export function hash2(x: number, y: number, seed = 1): number {
  let h = Math.imul(x + 1013, 374761393) ^ Math.imul(y + 7919, 668265263) ^ Math.imul(seed + 17, 1274126177)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

function hash1(i: number, seed = 1): number {
  return hash2(i, i * 31 + 7, seed)
}

/** Soft gusts: two slow sines so the wind swells and calms. */
export function windAt(timeMs: number): number {
  return Math.sin(timeMs / 2100) * 0.65 + Math.sin(timeMs / 3700 + 1.1) * 0.45
}

interface Blob {
  dx: number
  dy: number
  rx: number
  ry: number
}

const CANOPY: Blob[] = [
  { dx: 0.0, dy: 0.0, rx: 0.55, ry: 0.58 },
  { dx: -0.56, dy: 0.2, rx: 0.42, ry: 0.38 },
  { dx: 0.56, dy: 0.14, rx: 0.42, ry: 0.38 },
  { dx: -0.3, dy: -0.32, rx: 0.4, ry: 0.36 },
  { dx: 0.3, dy: -0.34, rx: 0.38, ry: 0.34 },
  { dx: 0.0, dy: 0.38, rx: 0.46, ry: 0.3 },
  { dx: -0.52, dy: -0.12, rx: 0.3, ry: 0.28 },
  { dx: 0.52, dy: -0.16, rx: 0.3, ry: 0.28 },
]

// ── Pixel helpers ──────────────────────────────────────────────────────────

function putPixel(pixels: Array<string | undefined>, width: number, height: number, x: number, y: number, color: string): void {
  const px = Math.round(x)
  const py = Math.round(y)
  if (px < 0 || py < 0 || px >= width || py >= height) return
  pixels[py * width + px] = color
}

/** Flush a pixel buffer (already positioned in rect coordinates) as half-blocks. */
function blendRect(canvas: Canvas, rect: Rect, pixels: Array<string | undefined>): void {
  for (let cy = 0; cy < rect.h; cy++) {
    const row = rect.y + cy
    if (row < 0 || row >= canvas.height) continue
    for (let cx = 0; cx < rect.w; cx++) {
      const col = rect.x + cx
      if (col < 0 || col >= canvas.width) continue
      const rawTop = pixels[(cy * 2) * rect.w + cx]
      const rawBottom = pixels[(cy * 2 + 1) * rect.w + cx]
      if (rawTop === undefined && rawBottom === undefined) continue
      const fallback = canvas.cellBg(col, row) ?? canvas.defaultBackground()
      const top = rawTop ?? fallback
      const bottom = rawBottom ?? fallback
      if (top === bottom) canvas.set(col, row, "█", { fg: top, bg: top })
      else canvas.set(col, row, "▀", { fg: top, bg: bottom })
    }
  }
}

// ── Moon / sun ─────────────────────────────────────────────────────────────

const MOON_ART = [
  "..####..",
  ".##.....",
  "##......",
  "##......",
  "##......",
  ".##.....",
  "..####..",
]

const SUN_ART = [
  "...##...",
  "..####..",
  ".######.",
  "########",
  ".######.",
  "..####..",
  "...##...",
]

export function drawMoon(canvas: Canvas, pal: Palette, x: number, y: number): void {
  const art = pal.mode === "dark" ? MOON_ART : SUN_ART
  const W = 8
  const H = art.length
  const pixels: Array<string | undefined> = new Array(W * H)
  art.forEach((line, py) => {
    ;[...line].forEach((ch, px) => {
      if (ch === "#") putPixel(pixels, W, H, px, py, pal.moon)
    })
  })
  const cellH = Math.ceil(H / 2)
  blendRect(canvas, { x, y, w: W, h: cellH }, pixels)
  if (pal.mode === "dark") {
    // A couple of faint glints around the crescent.
    for (const [dx, dy] of [[-2, 1], [W + 1, 2], [W + 3, 0]] as Array<[number, number]>) {
      if (canvas.inBounds(x + dx, y + dy)) {
        canvas.set(x + dx, y + dy, "·", { fg: pal.borderBright, bg: canvas.cellBg(x + dx, y + dy) ?? pal.sky })
      }
    }
  }
}

// ── Sky ─────────────────────────────────────────────────────────────────────

export interface SkyOptions {
  seed?: number
  moon?: { x: number; y: number }
}

/** True when the cell and both horizontal neighbours are blank (not a word gap). */
export function isClearGap(canvas: Canvas, col: number, row: number): boolean {
  return (
    canvas.get(col, row)?.ch === " " &&
    canvas.get(col - 1, row)?.ch === " " &&
    canvas.get(col + 1, row)?.ch === " "
  )
}

/** Vertical sky gradient + twinkling stars. */
export function drawSky(canvas: Canvas, pal: Palette, timeMs: number, options: SkyOptions = {}): void {
  const seed = options.seed ?? 5
  const { width, height } = canvas
  const night = pal.mode === "dark"
  for (let row = 0; row < height; row++) {
    const t = row / Math.max(1, height - 1)
    const rowColor = mix(pal.sky, pal.skyDeep, Math.min(1, t * 1.15))
    canvas.fill(0, row, width, 1, { bg: rowColor })
  }

  const starCount = night ? Math.floor((width * height) / 240) : Math.floor((width * height) / 640)
  for (let i = 0; i < starCount; i++) {
    const col = Math.floor(hash1(i * 3 + 1, seed) * width)
    const row = Math.floor(hash1(i * 3 + 2, seed) * height * 0.72)
    const flicker = Math.sin(timeMs / (800 + (i % 7) * 210) + i) > -0.25
    if (!flicker) continue
    if (canvas.get(col, row)?.ch !== " ") continue
    const glyph = i % 6 === 0 ? "✦" : i % 3 === 0 ? "·" : "⋅"
    canvas.set(col, row, glyph, {
      fg: night ? pal.borderBright : pal.border,
      bg: canvas.cellBg(col, row),
    })
  }
}

// ── Sakura tree ────────────────────────────────────────────────────────────

/**
 * Draw the sakura tree inside `rect` with half-block pixels (2 px per row).
 * The canopy sways with the wind and blossoms sparkle on top.
 */
export function drawSakuraTree(canvas: Canvas, pal: Palette, rect: Rect, timeMs: number, seed = 11): void {
  const { x, y, w, h } = rect
  if (w < 8 || h < 4) return
  const W = w
  const H = h * 2
  const pixels: Array<string | undefined> = new Array(W * H)
  const cx = Math.floor(W / 2)
  const base = H - 1
  const trunkH = Math.max(2, Math.floor(H * 0.5))
  const wind = windAt(timeMs)
  const swayAmp = Math.max(1, W * 0.05)

  const swayAt = (py: number): number => {
    const depth = Math.max(0, (base - py) / Math.max(1, H * 0.62))
    const phase = timeMs / 900 + py * 0.16
    return Math.round((Math.sin(phase) * 0.75 + wind * 0.85) * swayAmp * depth)
  }

  // Trunk with roots.
  for (let py = base; py > base - trunkH; py--) {
    const t = (base - py) / trunkH
    const bend = Math.sin(t * 2.3 + 0.4) * W * 0.05
    const tx = cx + bend + swayAt(py) * 0.35
    const halfW = Math.max(0.5, (1 - t) * W * 0.038 + 0.8)
    for (let px = Math.floor(tx - halfW); px <= Math.ceil(tx + halfW); px++) {
      const shade = px < tx ? pal.wood : px > tx ? pal.woodDark : mix(pal.wood, pal.text, 0.2)
      const bark = hash2(px, py, seed) > 0.8 ? pal.woodDark : shade
      putPixel(pixels, W, H, px, py, bark)
    }
    if (t < 0.14) {
      for (const dx of [-halfW - 1, halfW + 1]) putPixel(pixels, W, H, tx + dx, py, pal.woodDark)
      if (t < 0.06) {
        putPixel(pixels, W, H, tx - halfW - 2.5, py, pal.moss)
        putPixel(pixels, W, H, tx + halfW + 2.5, py, pal.moss)
      }
    }
  }

  // Branches from the trunk top to the canopy.
  const trunkTopX = cx + Math.sin(2.7) * W * 0.05 + swayAt(base - trunkH) * 0.35
  const trunkTopY = base - trunkH
  const branches: Array<[number, number]> = [
    [-0.3, -0.1],
    [0.28, -0.16],
    [0.02, -0.32],
    [-0.5, 0.1],
    [0.48, 0.12],
  ]
  for (const [bx, by] of branches) {
    const targetX = cx + bx * W + swayAt(Math.round(H * 0.32))
    const targetY = Math.round(H * 0.32 + by * H)
    const steps = Math.max(2, Math.round(Math.hypot(targetX - trunkTopX, targetY - trunkTopY)))
    for (let i = 0; i <= steps; i++) {
      const s = i / steps
      const px = trunkTopX + (targetX - trunkTopX) * s
      const py = trunkTopY + (targetY - trunkTopY) * s
      putPixel(pixels, W, H, px, py, pal.woodDark)
      putPixel(pixels, W, H, px + 0.7, py + 0.4, pal.wood)
    }
  }

  // Canopy blobs, shifting with the wind like a soft blizzard.
  const rx = W * 0.5
  const ry = H * 0.33
  const cy = Math.floor(H * 0.32)
  for (let py = 0; py < Math.floor(H * 0.74); py++) {
    const shift = swayAt(py)
    for (let px = 0; px < W; px++) {
      const nx = (px - cx) / Math.max(1, rx)
      const ny = (py - cy) / Math.max(1, ry)
      let best = 0
      for (const blob of CANOPY) {
        const d = Math.hypot((nx - blob.dx) / blob.rx, (ny - blob.dy) / blob.ry)
        best = Math.max(best, 1 - d)
      }
      if (best <= 0) continue
      const noise = hash2(px, py, seed)
      if (best < 0.28 && noise > best / 0.28) continue
      const light = 0.52 - nx * 0.2 - ny * 0.26 + (noise - 0.5) * 0.24
      let color: string
      if (ny > 0.48) color = pal.sakuraShadow
      else if (ny > 0.28) color = pal.sakuraDeep
      else if (light > 0.6) color = pal.sakuraLight
      else if (light > 0.42) color = pal.sakura
      else if (light > 0.24) color = pal.sakuraMid
      else color = pal.sakuraDeep
      putPixel(pixels, W, H, px + shift, py, color)
    }
  }

  blendRect(canvas, rect, pixels)

  // Sparse bright blossoms over the canopy (glyph cells, only inside the top 62%).
  const maxRow = y + Math.floor(h * 0.62)
  for (let row = y; row < maxRow; row++) {
    for (let col = x; col < x + w; col++) {
      if (hash2(col, row, seed + 7) > 0.935 && canvas.get(col, row)?.ch === "█") {
        canvas.set(col, row, "❀", { fg: pal.sakuraLight, bg: canvas.cellBg(col, row) })
      }
    }
  }
}

// ── Mini bonsai in a pot (pixel art) ───────────────────────────────────────

const BONSAI_ART = [
  "........sSSsSSs........",
  "......sSSSSSSSSSs......",
  "....sSSdSSSSSSdSSSs....",
  "...sSSSSSSdSSSSSSSSs...",
  "..sSSdSSSSSSSSdSSSSSs..",
  "..SSSSSSdSSSSSSSSSSSS..",
  "...SSSSSSSSSSdSSSSSS...",
  "....sSSSSSSSSSSSSs.....",
  ".........WWwW...........",
  ".........WWwW...........",
  "........WWwWWW..........",
  ".......WWwWWWWW.........",
  "......mWWWWWWWWm........",
  ".....tPPPPPPPPPPt.......",
  ".....PpPPPPPPPPpP.......",
  "......pppppppppp........",
]

/** Draw the mini pixel-art bonsai; returns the size in terminal cells. */
export function drawBonsai(canvas: Canvas, pal: Palette, x: number, y: number): { w: number; h: number } {
  const W = BONSAI_ART[0]!.length
  const H = BONSAI_ART.length
  const pixels: Array<string | undefined> = new Array(W * H)
  const colors: Record<string, string> = {
    S: pal.sakura,
    s: pal.sakuraLight,
    d: pal.sakuraDeep,
    W: pal.wood,
    w: pal.woodDark,
    m: pal.moss,
    M: pal.mossDeep,
    P: pal.panelHigh,
    p: pal.border,
    t: pal.sakuraDeep,
  }
  BONSAI_ART.forEach((line, py) => {
    ;[...line].forEach((ch, px) => {
      const color = colors[ch]
      if (color) putPixel(pixels, W, H, px, py, color)
    })
  })
  const cellH = Math.ceil(H / 2)
  blendRect(canvas, { x, y, w: W, h: cellH }, pixels)
  return { w: W, h: cellH }
}

export const BONSAI_SIZE = { w: BONSAI_ART[0]!.length, h: Math.ceil(BONSAI_ART.length / 2) }

// ── Petals ─────────────────────────────────────────────────────────────────

interface Petal {
  x: number
  y: number
  vy: number
  drift: number
  phase: number
  glyph: string
  colorIndex: number
  twinkle: number
}

const PETAL_GLYPHS = ["✿", "❀", "•", "·", "•", "❀"]

export class PetalField {
  private petals: Petal[] = []
  private lastTime = 0
  private width = 0
  private height = 0
  private readonly seed: number

  constructor(seed = 23) {
    this.seed = seed
  }

  private spawn(index: number, initial: boolean): Petal {
    const x = hash1(index * 7 + 1, this.seed) * Math.max(1, this.width)
    return {
      x,
      y: initial ? hash1(index * 13 + 3, this.seed) * Math.max(1, this.height) : -1 - hash1(index, this.seed) * 2,
      vy: 0.6 + hash1(index * 3 + 5, this.seed) * 1.8,
      drift: (hash1(index * 5 + 9, this.seed) - 0.5) * 0.5,
      phase: hash1(index * 11 + 2, this.seed) * Math.PI * 2,
      glyph: PETAL_GLYPHS[index % PETAL_GLYPHS.length]!,
      colorIndex: index % 4,
      twinkle: hash1(index * 17 + 4, this.seed) * Math.PI * 2,
    }
  }

  /** Advance the simulation to `timeMs` and draw petals over the canvas. */
  render(
    canvas: Canvas,
    pal: Palette,
    timeMs: number,
    options: { density?: number; animate?: boolean; allowed?: (x: number, y: number) => boolean } = {},
  ): void {
    const density = options.density ?? 34
    if (canvas.width !== this.width || canvas.height !== this.height) {
      this.width = canvas.width
      this.height = canvas.height
      this.petals = Array.from({ length: density }, (_, index) => this.spawn(index, true))
      this.lastTime = timeMs
    }
    if (this.petals.length !== density) {
      this.petals = Array.from({ length: density }, (_, index) => this.petals[index] ?? this.spawn(index, true))
    }
    const dt = Math.min(1000, Math.max(0, timeMs - this.lastTime)) / 1000
    this.lastTime = timeMs
    const colors = [pal.sakura, pal.sakuraLight, pal.sakuraMid, pal.sakuraDeep]
    const wind = windAt(timeMs)

    for (let index = 0; index < this.petals.length; index++) {
      const petal = this.petals[index]!
      if (options.animate !== false && dt > 0) {
        petal.y += petal.vy * dt * 2.3
        petal.x += (petal.drift + wind * 1.3 + Math.sin(timeMs / 800 + petal.phase) * 0.6) * dt
        if (petal.y > this.height + 1) {
          this.petals[index] = this.spawn(index + Math.floor(timeMs / 1000), false)
          continue
        }
        if (petal.x < -1) petal.x += this.width + 2
        if (petal.x > this.width + 1) petal.x -= this.width + 2
      }
      const col = Math.round(petal.x)
      const row = Math.round(petal.y)
      if (!canvas.inBounds(col, row)) continue
      // Never cover text: petals only land on blank cells inside allowed areas.
      if (canvas.get(col, row)?.ch !== " ") continue
      if (options.allowed && !options.allowed(col, row)) continue
      const twinkle = 0.72 + 0.28 * Math.sin(timeMs / 500 + petal.twinkle)
      const color = colors[petal.colorIndex % colors.length]!
      canvas.set(col, row, PETAL_GLYPHS[petal.colorIndex % PETAL_GLYPHS.length] ?? "•", {
        fg: color,
        bg: canvas.cellBg(col, row) ?? pal.sky,
        dim: twinkle < 0.8,
      })
    }
  }
}
